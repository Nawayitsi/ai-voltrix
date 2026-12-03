# VOLTRIX IoT Energy Monitoring MVP

Web monitoring listrik satu fase untuk ESP32-S3 + PZEM-004T. Karena PZEM fisik belum berhasil dibaca, deployment saat ini menggunakan simulator lima detik dan selalu menandai data sebagai **Demo Data**.

## Stack

- React 19, Vite, TypeScript, TanStack Query, Recharts.
- Express 5, Zod, Argon2id, access/refresh cookies, SSE.
- PostgreSQL 17, Drizzle schema, versioned SQL migrations.
- Docker Compose, Nginx/SafeLine reverse proxy.
- Vitest contract tests dan deployed API smoke test.

Lihat [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) dan [OpenAPI](./docs/openapi.yaml).

## Menjalankan

```bash
cp .env.example .env
# isi seluruh nilai change_me
docker compose up -d --build
curl http://127.0.0.1:3100/api/v1/health
```

Migrasi dan seed berjalan idempoten saat backend mulai. Tidak ada migrasi destruktif atau penghapusan volume.

## Development dan verifikasi

```bash
npm install
npm run check
npm test
npm run build
VOLTRIX_TEST_URL=https://voltrix.example.com npm test
```

## Simulator

Simulator internal aktif bila `ENABLE_SIMULATOR=true`. Simulator eksternal:

```bash
SIMULATOR_DEVICE_TOKEN='token-device' \
VOLTRIX_INGEST_URL='http://127.0.0.1:3100/api/v1/ingest/telemetry' \
npm run simulator
```

Firmware nyata menggunakan `source: sensor`; timeout PZEM menggunakan `quality: timeout` dan nilai pengukuran `null`, bukan nol.

## Auth dan role

- Admin dapat membuat site/perangkat, menerima token ingest satu kali, acknowledge alert, dan mengubah tarif.
- Viewer hanya dapat membaca dashboard, histori, dan alert.
- Password di-hash Argon2id. Device token dan refresh token disimpan dalam bentuk hash.

Registrasi publik nonaktif. Kredensial awal berasal dari environment dan wajib diganti sebelum production sebenarnya.

## Status telemetry

- `demo`: update terbaru berasal dari simulator.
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

- PZEM-004T belum tervalidasi; seluruh telemetry awal adalah demo.
- Alert engine lengkap, notifikasi, agregasi jangka panjang, password-change UI, dan ML berada di fase berikutnya.
- Estimasi biaya hanya muncul setelah admin memasukkan tarif manual dan bukan tagihan resmi PLN.
- Instalasi tegangan tinggi harus dilakukan dalam enclosure yang sesuai oleh tenaga kompeten.
