import mqtt from "mqtt";
import { ingestSchema } from "./contracts.js";

export const DEFAULT_MQTT_TOPIC = "voltrix/telemetry/+";
export const MQTT_TOPIC_PREFIX = "voltrix/telemetry/";

export function parseMqttTelemetry(topic, message) {
  if (!topic.startsWith(MQTT_TOPIC_PREFIX)) throw new Error("mqtt_topic_not_allowed");
  const topicDeviceUid = topic.slice(MQTT_TOPIC_PREFIX.length);
  if (!topicDeviceUid || topicDeviceUid.includes("/")) throw new Error("mqtt_topic_invalid");

  let payload;
  try { payload = JSON.parse(message.toString("utf8")); }
  catch { throw new Error("mqtt_payload_not_json"); }

  const parsed = ingestSchema.safeParse(payload);
  if (!parsed.success) throw new Error("mqtt_payload_invalid");
  if (parsed.data.source !== "sensor") throw new Error("mqtt_source_must_be_sensor");
  if (parsed.data.device_uid !== topicDeviceUid) throw new Error("mqtt_device_topic_mismatch");
  return parsed.data;
}

export function startMqttBridge({ query, storeTelemetry, logger = console }) {
  const enabled = process.env.MQTT_ENABLED === "true";
  const state = { enabled, connected: false, last_message_at: null, last_error: null };
  if (!enabled) return { client: null, state };

  const url = process.env.MQTT_URL || "mqtt://mqtt:1883";
  const username = process.env.MQTT_BACKEND_USERNAME;
  const password = process.env.MQTT_BACKEND_PASSWORD;
  if (!username || !password) throw new Error("MQTT backend credentials are required");

  const topic = process.env.MQTT_TOPIC || DEFAULT_MQTT_TOPIC;
  const client = mqtt.connect(url, {
    username,
    password,
    clientId: `voltrix-backend-${process.pid}`,
    clean: true,
    reconnectPeriod: 5_000,
    connectTimeout: 10_000,
    keepalive: 30,
  });

  client.on("connect", () => {
    state.connected = true;
    state.last_error = null;
    client.subscribe(topic, { qos: 1 }, (error) => {
      if (error) {
        state.last_error = error.message;
        logger.error(JSON.stringify({ level: "error", event: "mqtt_subscribe_failed", message: error.message }));
        return;
      }
      logger.log(JSON.stringify({ level: "info", event: "mqtt_connected", topic }));
    });
  });
  client.on("reconnect", () => { state.connected = false; });
  client.on("close", () => { state.connected = false; });
  client.on("error", (error) => {
    state.last_error = error.message;
    logger.error(JSON.stringify({ level: "error", event: "mqtt_error", message: error.message }));
  });
  client.on("message", (receivedTopic, message) => {
    void (async () => {
      try {
        const payload = parseMqttTelemetry(receivedTopic, message);
        const device = (await query("SELECT * FROM devices WHERE device_uid=$1", [payload.device_uid])).rows[0];
        if (!device) throw new Error("mqtt_device_not_registered");
        const row = await storeTelemetry(payload, device);
        state.last_message_at = new Date().toISOString();
        logger.log(JSON.stringify({ level: "info", event: row ? "mqtt_telemetry_stored" : "mqtt_duplicate_ignored", device_uid: payload.device_uid, sequence: payload.sequence }));
      } catch (error) {
        state.last_error = error.message;
        logger.error(JSON.stringify({ level: "warn", event: "mqtt_message_rejected", topic: receivedTopic, message: error.message }));
      }
    })();
  });

  return { client, state };
}
