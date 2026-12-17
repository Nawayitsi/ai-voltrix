# Dataset ML VOLTRIX

CSV privat hasil `sh ops/export-ml-dataset.sh` disimpan di direktori ini dan diabaikan Git. Kolomnya `device_uid,measured_at,source,quality,power_w`.

Dataset untuk training berasal dari pembacaan PZEM nyata (`source=sensor`, `quality=valid`) dengan timestamp berzona waktu. Skrip ekspor mengambil data langsung dari PostgreSQL produksi dan mengabaikan simulator.

Model membutuhkan sekurangnya 14 hari penuh antara pembacaan pertama dan terakhir, cakupan 70% per jam, dan paling sedikit 48 jam validasi kronologis. Perangkat yang belum memenuhi syarat menampilkan tanggal target di dashboard.
