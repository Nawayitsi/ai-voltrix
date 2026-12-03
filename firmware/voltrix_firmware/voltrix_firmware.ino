#include <Arduino.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <ArduinoJson.h>
#include <PZEM004Tv30.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiManager.h>
#include <Wire.h>
#include <time.h>

#ifndef PZEM_RX_PIN
#define PZEM_RX_PIN 16
#endif

#ifndef PZEM_TX_PIN
#define PZEM_TX_PIN 17
#endif

namespace {
constexpr char DEVICE_UID[] = "voltrix-esp32s3-001";
constexpr char FIRMWARE_VERSION[] = "1.1.0-mqtt";
constexpr char DEFAULT_MQTT_HOST[] = "20.20.20.11";
constexpr char DEFAULT_MQTT_PORT[] = "1883";
constexpr char DEFAULT_MQTT_USER[] = "voltrix-esp32s3-001";
constexpr char DEFAULT_MQTT_TOPIC[] = "voltrix/telemetry/voltrix-esp32s3-001";
constexpr char SETUP_AP_PASSWORD[] = "voltrixsetup";
constexpr uint8_t RESET_BUTTON_PIN = 0;
constexpr uint8_t OLED_SDA_PIN = 8;
constexpr uint8_t OLED_SCL_PIN = 9;
constexpr uint8_t OLED_ADDRESS = 0x3C;
constexpr unsigned long TELEMETRY_INTERVAL_MS = 5000;
constexpr unsigned long MQTT_RETRY_MS = 5000;

Preferences preferences;
WiFiClient networkClient;
PubSubClient mqttClient(networkClient);
HardwareSerial pzemSerial(1);
PZEM004Tv30 pzem(pzemSerial, PZEM_RX_PIN, PZEM_TX_PIN);
Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool displayReady = false;

char mqttHost[96] = "20.20.20.11";
char mqttPort[8] = "1883";
char mqttUsername[64] = "voltrix-esp32s3-001";
char mqttPassword[128] = "";
char mqttTopic[128] = "voltrix/telemetry/voltrix-esp32s3-001";
bool savePortalParameters = false;
unsigned long lastPublishAt = 0;
unsigned long lastMqttAttemptAt = 0;
uint32_t lastSequence = 0;

void showStatus(const char *message) {
  if (!displayReady) return;
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("VOLTRIX");
  display.drawLine(0, 12, 128, 12, SSD1306_WHITE);
  display.setCursor(0, 24);
  display.println(message);
  display.display();
}

void showMeasurements(bool valid, float voltage, float current, float power,
                      float energy, float frequency, float powerFactor) {
  if (!displayReady) return;
  if (!valid) {
    showStatus("PZEM NOT DETECTED");
    return;
  }
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.println("VOLTRIX ENERGY MONITOR");
  display.drawLine(0, 11, 128, 11, SSD1306_WHITE);
  display.setCursor(0, 15);
  display.printf("V : %.1f V\n", voltage);
  display.printf("I : %.3f A\n", current);
  display.printf("P : %.1f W\n", power);
  display.printf("E : %.3f kWh\n", energy);
  display.printf("F : %.1f Hz\n", frequency);
  display.printf("PF: %.2f\n", powerFactor);
  display.display();
}

void copyString(char *target, size_t targetSize, const String &value) {
  strlcpy(target, value.c_str(), targetSize);
}

void loadConfiguration() {
  preferences.begin("voltrix", false);
  copyString(mqttHost, sizeof(mqttHost), preferences.getString("mqtt_host", DEFAULT_MQTT_HOST));
  copyString(mqttPort, sizeof(mqttPort), preferences.getString("mqtt_port", DEFAULT_MQTT_PORT));
  copyString(mqttUsername, sizeof(mqttUsername), preferences.getString("mqtt_user", DEFAULT_MQTT_USER));
  copyString(mqttPassword, sizeof(mqttPassword), preferences.getString("mqtt_pass", ""));
  copyString(mqttTopic, sizeof(mqttTopic), preferences.getString("mqtt_topic", DEFAULT_MQTT_TOPIC));
}

void saveConfiguration() {
  preferences.putString("mqtt_host", mqttHost);
  preferences.putString("mqtt_port", mqttPort);
  preferences.putString("mqtt_user", mqttUsername);
  preferences.putString("mqtt_pass", mqttPassword);
  preferences.putString("mqtt_topic", mqttTopic);
}

bool mqttConfigurationValid() {
  const long port = strtol(mqttPort, nullptr, 10);
  return strlen(mqttHost) > 0 && port > 0 && port <= 65535 &&
         strlen(mqttUsername) > 0 && strlen(mqttPassword) > 0 &&
         strlen(mqttTopic) > 0;
}

String setupAccessPointName() {
  const uint64_t chipId = ESP.getEfuseMac();
  char name[32];
  snprintf(name, sizeof(name), "VOLTRIX-SETUP-%06llX", chipId & 0xFFFFFFULL);
  return String(name);
}

void resetConfigurationWhenRequested() {
  pinMode(RESET_BUTTON_PIN, INPUT_PULLUP);
  if (digitalRead(RESET_BUTTON_PIN) != LOW) return;

  const unsigned long startedAt = millis();
  while (digitalRead(RESET_BUTTON_PIN) == LOW && millis() - startedAt < 3000) {
    delay(20);
  }
  if (millis() - startedAt < 3000) return;

  Serial.println("Reset konfigurasi Wi-Fi dan MQTT...");
  WiFiManager manager;
  manager.resetSettings();
  preferences.clear();
  strlcpy(mqttHost, DEFAULT_MQTT_HOST, sizeof(mqttHost));
  strlcpy(mqttPort, DEFAULT_MQTT_PORT, sizeof(mqttPort));
  strlcpy(mqttUsername, DEFAULT_MQTT_USER, sizeof(mqttUsername));
  mqttPassword[0] = '\0';
  strlcpy(mqttTopic, DEFAULT_MQTT_TOPIC, sizeof(mqttTopic));
  delay(500);
}

void configureNetwork() {
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(DEVICE_UID);

  WiFiManager manager;
  WiFiManagerParameter mqttHostParameter("mqtt_host", "MQTT host", mqttHost, sizeof(mqttHost));
  WiFiManagerParameter mqttPortParameter("mqtt_port", "MQTT port", mqttPort, sizeof(mqttPort));
  WiFiManagerParameter mqttUserParameter("mqtt_user", "MQTT username", mqttUsername, sizeof(mqttUsername));
  WiFiManagerParameter mqttPasswordParameter(
      "mqtt_password", "MQTT password", mqttPassword, sizeof(mqttPassword),
      "type='password' autocomplete='off'");
  WiFiManagerParameter mqttTopicParameter("mqtt_topic", "MQTT topic", mqttTopic, sizeof(mqttTopic));

  manager.addParameter(&mqttHostParameter);
  manager.addParameter(&mqttPortParameter);
  manager.addParameter(&mqttUserParameter);
  manager.addParameter(&mqttPasswordParameter);
  manager.addParameter(&mqttTopicParameter);
  manager.setSaveParamsCallback([]() { savePortalParameters = true; });
  manager.setConfigPortalTimeout(300);
  manager.setConnectTimeout(30);
  manager.setWiFiAutoReconnect(true);

  const String apName = setupAccessPointName();
  showStatus("Wi-Fi setup...");
  bool connected = manager.autoConnect(apName.c_str(), SETUP_AP_PASSWORD);
  copyString(mqttHost, sizeof(mqttHost), mqttHostParameter.getValue());
  copyString(mqttPort, sizeof(mqttPort), mqttPortParameter.getValue());
  copyString(mqttUsername, sizeof(mqttUsername), mqttUserParameter.getValue());
  copyString(mqttPassword, sizeof(mqttPassword), mqttPasswordParameter.getValue());
  copyString(mqttTopic, sizeof(mqttTopic), mqttTopicParameter.getValue());
  if (connected && !mqttConfigurationValid()) {
    connected = manager.startConfigPortal(apName.c_str(), SETUP_AP_PASSWORD);
  }
  if (!connected) {
    Serial.println("Portal setup timeout; perangkat akan restart.");
    delay(1000);
    ESP.restart();
  }

  copyString(mqttHost, sizeof(mqttHost), mqttHostParameter.getValue());
  copyString(mqttPort, sizeof(mqttPort), mqttPortParameter.getValue());
  copyString(mqttUsername, sizeof(mqttUsername), mqttUserParameter.getValue());
  copyString(mqttPassword, sizeof(mqttPassword), mqttPasswordParameter.getValue());
  copyString(mqttTopic, sizeof(mqttTopic), mqttTopicParameter.getValue());

  if (savePortalParameters || mqttConfigurationValid()) saveConfiguration();
  if (!mqttConfigurationValid()) {
    Serial.println("Konfigurasi MQTT belum lengkap; buka portal setup lagi.");
    delay(1000);
    ESP.restart();
  }

  Serial.printf("Wi-Fi tersambung: %s, IP: %s\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
  showStatus("Wi-Fi connected");
}

bool synchronizeClock() {
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  Serial.print("Sinkronisasi waktu");
  for (uint8_t attempt = 0; attempt < 30; ++attempt) {
    if (time(nullptr) > 1700000000) {
      Serial.println(" OK");
      return true;
    }
    Serial.print('.');
    delay(500);
  }
  Serial.println(" gagal; akan dicoba lagi sebelum publish.");
  return false;
}

bool connectMqtt() {
  if (mqttClient.connected()) return true;
  if (millis() - lastMqttAttemptAt < MQTT_RETRY_MS) return false;
  lastMqttAttemptAt = millis();

  const uint16_t port = static_cast<uint16_t>(strtoul(mqttPort, nullptr, 10));
  mqttClient.setServer(mqttHost, port);
  Serial.printf("Menghubungkan MQTT %s:%u... ", mqttHost, port);
  if (mqttClient.connect(DEVICE_UID, mqttUsername, mqttPassword)) {
    Serial.println("OK");
    showStatus("MQTT connected");
    return true;
  }
  Serial.printf("gagal (kode %d)\n", mqttClient.state());
  return false;
}

String isoTimestamp(time_t timestamp) {
  struct tm timeInfo;
  gmtime_r(&timestamp, &timeInfo);
  char buffer[25];
  strftime(buffer, sizeof(buffer), "%Y-%m-%dT%H:%M:%SZ", &timeInfo);
  return String(buffer);
}

void addNullMeasurements(JsonDocument &document) {
  document["voltage_v"] = nullptr;
  document["current_a"] = nullptr;
  document["power_w"] = nullptr;
  document["energy_kwh"] = nullptr;
  document["frequency_hz"] = nullptr;
  document["power_factor"] = nullptr;
}

void publishTelemetry() {
  const time_t now = time(nullptr);
  if (now <= 1700000000) {
    synchronizeClock();
    return;
  }

  uint32_t sequence = static_cast<uint32_t>(now);
  if (sequence <= lastSequence) sequence = lastSequence + 1;
  lastSequence = sequence;

  const float voltage = pzem.voltage();
  const float current = pzem.current();
  const float power = pzem.power();
  const float energy = pzem.energy();
  const float frequency = pzem.frequency();
  const float powerFactor = pzem.pf();
  const bool valid = isfinite(voltage) && isfinite(current) && isfinite(power) &&
                     isfinite(energy) && isfinite(frequency) && isfinite(powerFactor);
  showMeasurements(valid, voltage, current, power, energy, frequency, powerFactor);

  JsonDocument document;
  document["device_uid"] = DEVICE_UID;
  document["measured_at"] = isoTimestamp(now);
  document["sequence"] = sequence;
  document["source"] = "sensor";
  document["phase"] = "L1";
  document["quality"] = valid ? "valid" : "timeout";

  if (valid) {
    document["voltage_v"] = voltage;
    document["current_a"] = current;
    document["power_w"] = power;
    document["energy_kwh"] = energy;
    document["frequency_hz"] = frequency;
    document["power_factor"] = powerFactor;
  } else {
    addNullMeasurements(document);
  }

  char payload[640];
  const size_t payloadLength = serializeJson(document, payload, sizeof(payload));
  if (payloadLength == 0 || payloadLength >= sizeof(payload)) {
    Serial.println("Payload telemetry terlalu besar.");
    return;
  }

  if (mqttClient.publish(mqttTopic, reinterpret_cast<const uint8_t *>(payload), payloadLength, false)) {
    Serial.printf("Telemetry terkirim: sequence=%lu quality=%s\n",
                  static_cast<unsigned long>(sequence), valid ? "valid" : "timeout");
  } else {
    Serial.println("Publish MQTT gagal; paket berikutnya akan dicoba lagi.");
  }
}
}  // namespace

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.printf("\nVOLTRIX %s (%s)\n", FIRMWARE_VERSION, DEVICE_UID);

  Wire.begin(OLED_SDA_PIN, OLED_SCL_PIN);
  displayReady = display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDRESS);
  if (displayReady) showStatus("Starting system...");
  else Serial.println("OLED initialization failed; continuing without display.");

  loadConfiguration();
  resetConfigurationWhenRequested();
  configureNetwork();
  synchronizeClock();

  mqttClient.setBufferSize(768);
  mqttClient.setKeepAlive(30);
  mqttClient.setSocketTimeout(10);
  lastMqttAttemptAt = millis() - MQTT_RETRY_MS;
  lastPublishAt = millis() - TELEMETRY_INTERVAL_MS;
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    WiFi.reconnect();
    delay(250);
    return;
  }

  if (!connectMqtt()) {
    delay(50);
    return;
  }

  mqttClient.loop();
  if (millis() - lastPublishAt >= TELEMETRY_INTERVAL_MS) {
    lastPublishAt = millis();
    publishTelemetry();
  }
  delay(10);
}
