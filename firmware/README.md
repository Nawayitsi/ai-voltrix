# Firmware VOLTRIX ESP32 DevKit V1

Firmware ini membaca PZEM-004T v3 melalui UART dan mengirim telemetry ke MQTT setiap 5 detik. Wi-Fi dan kredensial MQTT disimpan di NVS ESP, bukan ditanam di source code.

## Perangkat dan pin

- Board default: DOIT ESP32 DevKit V1.
- PZEM TX → GPIO 16 ESP (RX).
- PZEM RX → GPIO 17 ESP (TX).
- GND PZEM/adapter → GND ESP.
- Serial monitor: 115200 baud.

Pin dapat diubah melalui `PZEM_RX_PIN` dan `PZEM_TX_PIN` di `platformio.ini`. Jangan menyambungkan sisi tegangan tinggi PZEM ketika hanya menguji upload firmware. Pemasangan listrik PLN harus dikerjakan orang yang kompeten, dalam enclosure tertutup.

## Upload firmware

1. Buka `voltrix_firmware/voltrix_firmware.ino` di Arduino IDE.
2. Pilih board **DOIT ESP32 DEVKIT V1**.
3. Pastikan library WiFiManager, PubSubClient, ArduinoJson, PZEM004Tv30, Adafruit GFX, dan Adafruit SSD1306 terpasang.
4. Hubungkan port USB bertanda **USB** atau **UART** menggunakan kabel data.
5. Jalankan **Upload**, lalu buka Serial Monitor 115200 baud.
6. Jika upload tidak mulai, tahan tombol **BOOT**, tekan **RESET** sebentar, lepaskan **BOOT**, lalu ulangi Upload.

Project yang sama juga dapat dibangun melalui PlatformIO dengan konfigurasi yang sudah dikunci versinya:

CLI alternatif:

```sh
cd firmware
pio run
pio run --target upload
pio device monitor --baud 115200
```

## Setup Wi-Fi dari HP

Saat belum punya konfigurasi, ESP membuat access point bernama `VOLTRIX-SETUP-XXXXXX`.

1. Sambungkan HP ke access point itu dengan password `voltrixsetup`.
2. Portal biasanya terbuka otomatis. Jika tidak, buka `http://192.168.4.1`.
3. Pilih Wi-Fi 2.4 GHz dan masukkan password Wi-Fi.
4. Isi MQTT sesuai file `mqtt-device-credentials.txt`:
   - host: `20.20.20.11` (alamat lokal VM Duekku)
   - port: `1883`
   - username: `voltrix-esp32s3-001`
   - password: nilai rahasia pada file kredensial
   - topic: `voltrix/telemetry/voltrix-esp32s3-001`
5. Simpan. ESP akan tersambung ke Wi-Fi dan mulai publish.

Wi-Fi ESP32 hanya 2.4 GHz. Hotspot HP boleh dipakai untuk setup awal. Jika router mengaktifkan isolasi client/captive login, gunakan jaringan lain.

Broker saat ini sengaja dipakai melalui jaringan lokal. Domain web berada di balik Cloudflare dan tidak meneruskan MQTT port 1883. Jika perangkat dipindahkan ke jaringan lain, siapkan MQTT TLS/port-forward terlebih dahulu; jangan sekadar membuka 1883 tanpa enkripsi ke internet.

Untuk mengulang setup, tahan tombol **BOOT** selama minimal 3 detik ketika ESP baru dinyalakan. Firmware akan menghapus Wi-Fi dan MQTT dari NVS lalu membuka portal lagi.

## Jika ESP tidak terbaca laptop

1. Ganti ke kabel USB yang pasti mendukung data; banyak kabel hanya bisa mengisi daya.
2. Coba port USB lain tanpa hub/dongle.
3. Coba kedua konektor board jika board memiliki port `USB` dan `UART`.
4. Masuk ke download mode: tahan **BOOT**, tekan-lepas **RESET**, lalu lepaskan **BOOT**.
5. Di macOS cek apakah muncul `/dev/cu.usbmodem*`, `/dev/cu.SLAB_USBtoUART*`, atau `/dev/cu.wchusbserial*`.
6. Jika board memakai chip CP210x atau CH34x, pasang driver resmi sesuai chip USB-to-serial pada board.
7. Tutup Serial Monitor/aplikasi lain yang sedang memakai port sebelum upload.

Jika tidak ada perangkat baru sama sekali di System Information → USB setelah kabel dan port diganti, penyebabnya hampir pasti kabel, konektor, suplai daya, atau board—bukan konfigurasi MQTT.

## Kontrak telemetry

Firmware publish JSON QoS 0 ke topic perangkat. Broker membatasi akun perangkat agar hanya dapat menulis ke topic tersebut; backend berlangganan dengan QoS 1. Payload menggunakan `source: sensor`. Jika PZEM timeout, semua nilai ukur dikirim sebagai `null` dengan `quality: timeout`, bukan angka nol palsu.

Identifier MQTT `voltrix-esp32s3-001` dipertahankan sebagai ID perangkat lama agar database, ACL broker, dan kredensial deployment tidak terputus; identifier tersebut tidak lagi menunjukkan model board.
