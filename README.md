# VOLTRIX IoT Energy Monitoring MVP

Web monitoring listrik satu fase untuk ESP32 DevKit V1 + PZEM-004T. Telemetry perangkat dikirim melalui MQTT dan divalidasi sebelum disimpan ke PostgreSQL.

> **Status:** MVP. Pembacaan PZEM nyata sudah tersimpan. Training ML aktif setelah tiap perangkat mencapai 14 hari penuh data valid.

## Alur sistem

```mermaid
flowchart LR
  A["PZEM-004T<br/>ukur listrik"] --> B["ESP32 DevKit V1<br/>firmware VOLTRIX"]
  B -->|"JSON tiap 5 detik"| C["Mosquitto<br/>topic per perangkat"]
  C -->|"subscribe"| D["Express API<br/>validasi dan simpan"]
  D --> E[(PostgreSQL)]
  D -->|"SSE telemetry"| F["Dashboard React"]
  E -->|"API histori dan ringkasan"| F
```

1. PZEM membaca tegangan, arus, daya, energi, frekuensi, dan faktor daya. ESP32 mengambil data melalui UART dan menampilkan status pada OLED.
2. ESP32 mengirim payload `source: sensor` ke `voltrix/telemetry/<device_uid>`. Akun dan ACL broker membatasi perangkat ke topic miliknya.
3. Backend memastikan UID pada topic cocok dengan payload, memvalidasi nilai, dan memeriksa perangkat yang terdaftar. Data disimpan di tabel `readings`; pasangan perangkat dan `sequence` mencegah duplikat.
4. Backend mengirim pembacaan baru melalui Server-Sent Events (SSE). Dashboard juga mengambil ringkasan dan histori melalui API. Saat sensor timeout, nilai ukur dikirim sebagai `null` dan UI menampilkan `—`.
5. Status perangkat dihitung dari pembacaan terakhir: **online** sampai 15 detik, **delayed** setelah 15 detik, dan **offline** setelah 60 detik. Estimasi biaya memakai tarif manual dari admin.

Endpoint HTTP `/api/v1/ingest/telemetry` juga tersedia dengan bearer token perangkat. Simulator memakai kontrak payload yang sama dan diberi label demo; mode itu nonaktif pada konfigurasi perangkat nyata.

## Fitur MVP

- Login Admin dan Viewer, dengan pembatasan akses di backend.
- Overview, Live Monitoring, histori grafik 1 jam/24 jam/7 hari/30 hari, dan ekspor CSV lengkap sesuai rentang. Grafik histori diringkas di server agar tetap ringan, sedangkan CSV berisi pembacaan sensor mentah.
- Daftar perangkat, pengguna, alert, threshold, dan pengaturan tarif. Pembuatan perangkat dan pengguna hanya untuk Admin.
- Migrasi database dan data awal saat backend pertama kali menyala. Data demo hanya dibuat jika `SEED_DEMO_DATA=true`.
- AI Insights menampilkan perkiraan dan pemeriksaan anomali setelah model lulus validasi pada data sensor nyata.

Evaluasi threshold dan notifikasi otomatis belum berjalan. Lihat [rencana implementasi](./IMPLEMENTATION_PLAN.md) untuk pekerjaan berikutnya.

## Stack

- React 19, Vite, TypeScript, TanStack Query, Recharts.
- Express 5, MQTT.js, Mosquitto, Zod, Argon2id, access/refresh cookies, SSE.
- PostgreSQL 17, Drizzle schema, versioned SQL migrations.
- Docker Compose, Nginx/SafeLine reverse proxy.
- Vitest contract tests dan deployed API smoke test.
- Python standar untuk ekspor dataset, training baseline, dan validasi kronologis.

Lihat [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) dan [OpenAPI](./docs/openapi.yaml).

## Menjalankan

Prasyarat: Docker dengan Compose, serta port 3100 (web) dan 1883 (MQTT) yang tersedia. Jalankan dari root repo:

```bash
cp .env.example .env
# Edit .env: ganti seluruh placeholder dengan rahasia acak milikmu.
# Atur POSTGRES_PASSWORD, ADMIN_PASSWORD, VIEWER_PASSWORD,
# SESSION_SECRET, dan SIMULATOR_DEVICE_TOKEN.
sh ops/setup-mqtt.sh "$PWD"
docker compose ps
curl http://127.0.0.1:3100/api/v1/health
```

`ops/setup-mqtt.sh` membuat akun broker dan file kredensial perangkat, mengisi konfigurasi MQTT di `.env`, lalu menjalankan Docker Compose. File `.env`, `mqtt-device-credentials.txt`, dan `mosquitto/config/password_file` diabaikan Git. Buka `http://127.0.0.1:3100` dan login sebagai `admin` dengan nilai `ADMIN_PASSWORD` di `.env`.

Skrip tersebut menyiapkan perangkat contoh `voltrix-esp32s3-001` dengan alamat broker LAN `20.20.20.11`. Sesuaikan host MQTT saat mengonfigurasi ESP32 jika jaringanmu berbeda. Untuk menguji jalur broker sampai database setelah container sehat, jalankan `sh ops/verify-mqtt.sh "$PWD"` di lingkungan uji; skrip ini menyisipkan satu pembacaan contoh dengan `quality=partial` agar tidak masuk dataset ML.

Migrasi dan seed berjalan idempoten saat backend mulai. Tidak ada migrasi destruktif atau penghapusan volume.
Data contoh hanya dibuat bila `SEED_DEMO_DATA=true`; deployment perangkat nyata menggunakan `false`.

## Development dan verifikasi

```bash
npm ci
npm run check
npm test
npm run build
VOLTRIX_TEST_URL=https://voltrix.example.com npm test
```

`npm run dev` menjalankan Vite dan API lokal; siapkan PostgreSQL serta environment backend terlebih dahulu. Panduan pin, library, upload firmware, dan setup Wi-Fi tersedia di [firmware/README.md](./firmware/README.md).

## Dataset, training, dan alur ML

Dataset mentah dan model hasil training diabaikan Git. Dataset produksi diekspor dari pembacaan sensor nyata di PostgreSQL; baris simulator tidak masuk training.

Setelah ESP32 mengumpulkan data nyata, jalankan perintah berikut pada host yang memiliki container PostgreSQL:

```bash
sh ops/train-ml.sh voltrix-esp32s3-001
```

Di VM produksi, job terjadwal menjalankan skrip tersebut empat kali sehari. Saat data belum mencapai syarat, skrip berhenti tanpa menulis model. Model yang lulus disimpan atomik di `ml/models` dan langsung dibaca API tanpa restart web.

Alurnya: `readings` PostgreSQL → CSV khusus `source=sensor` dan `quality=valid` → median daya per jam → pemisahan train/validasi menurut waktu → perbandingan pola 24 jam dengan median konstan pada validasi → model JSON per perangkat → API `/api/v1/devices/:id/insights` → halaman AI Insights. Metode dengan MAE lebih rendah dipilih; halaman menampilkan metode yang digunakan. Training menolak data simulator, durasi di bawah 14 hari penuh, cakupan di bawah 70%, atau validasi di bawah 48 jam. Model yang datanya lebih tua dari 48 jam ditandai perlu dilatih ulang.

Dashboard menampilkan perkiraan daya 24 jam, estimasi energi 7 hari dari profil per jam, MAE/RMSE validasi, dan selisih pembacaan terbaru terhadap pola. Pemeriksaan anomali ini **belum membuat alert otomatis**. API menyediakan rentang berdasarkan galat validasi; estimasi 7 hari belum divalidasi terpisah. Penjelasan format dan syarat dataset ada di [ml/data/README.md](./ml/data/README.md).

Untuk menguji kode ML tanpa data produksi: `python3 -m unittest discover -s ml -p 'test_*.py'`. Tes membuat data buatan sementara dan tidak menghasilkan model produksi.

## MQTT perangkat

Broker hanya menerima client terautentikasi dan ACL membatasi perangkat ke topic miliknya. Format publish:

```text
broker   20.20.20.11:1883 (LAN Duekku)
client   voltrix-esp32s3-001
topic    voltrix/telemetry/voltrix-esp32s3-001
qos      0 (firmware; backend subscription qos 1)
retain   false
```

Firmware menggunakan `source: sensor`; timeout PZEM menggunakan `quality: timeout` dan nilai pengukuran `null`, bukan nol. Password MQTT dibuat saat deployment dan tidak disimpan di Git. Domain web berada di balik Cloudflare, sehingga ESP memakai alamat LAN broker; akses MQTT lintas internet harus menggunakan TLS atau tunnel yang sesuai.

Identifier perangkat lama `voltrix-esp32s3-001` tetap dipakai untuk menjaga kompatibilitas database dan ACL MQTT, meskipun hardware aktualnya adalah ESP32 DevKit V1.

## Auth dan role

- Admin dapat membuat site/perangkat, menerima token ingest satu kali, acknowledge alert, dan mengubah tarif.
- Viewer hanya dapat membaca dashboard, histori, dan alert.
- Password di-hash Argon2id. Device token dan refresh token disimpan dalam bentuk hash.

Registrasi publik nonaktif. Kredensial awal berasal dari environment dan wajib diganti sebelum production sebenarnya.

## Status telemetry

- `online`: data sensor diterima ≤15 detik.
- `delayed`: data terakhir 15–60 detik.
- `offline`: data terakhir >60 detik.
- UI menampilkan `—` untuk data timeout/invalid, bukan angka nol palsu.

## Isolation

- Container: `voltrix-web`, `voltrix-postgres`.
- Host bind: `127.0.0.1:3100`.
- Network/volume: `voltrix_internal`, `voltrix_postgres_data`.

Resource Duekku tidak digunakan atau diubah.

## Backup minimum

```bash
docker exec voltrix-postgres pg_dump -U voltrix -d voltrix -Fc > voltrix.dump
```

Restore harus diuji di database terpisah sebelum dijadikan prosedur production.

## Batasan MVP

- PZEM-004T perlu diuji end-to-end pada perangkat fisik sebelum instalasi permanen.
- Alert engine lengkap, notifikasi, agregasi jangka panjang, password-change UI, dan model ML yang lebih maju berada di fase berikutnya.
- Estimasi biaya hanya muncul setelah admin memasukkan tarif manual dan bukan tagihan resmi PLN.
- Instalasi tegangan tinggi harus dilakukan dalam enclosure yang sesuai oleh tenaga kompeten.
