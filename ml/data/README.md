# Dataset ML VOLTRIX

CSV privat hasil `sh ops/export-ml-dataset.sh` disimpan di direktori ini dan diabaikan Git. Kolomnya `device_uid,measured_at,source,quality,power_w`.

Dataset untuk training harus berasal dari pembacaan PZEM nyata (`source=sensor`, `quality=valid`) dengan timestamp berzona waktu. Backup yang tersedia saat ini hanya berisi data `simulator`, sehingga tidak dipakai untuk melatih model produksi.

Model membutuhkan sekurangnya 14 hari data, cakupan 70% per jam, dan paling sedikit 48 jam validasi kronologis. Perangkat yang belum memenuhi syarat akan ditampilkan sebagai “menunggu data nyata” di dashboard.
