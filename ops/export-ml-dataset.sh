#!/bin/sh
set -eu

if [ "$#" -gt 0 ]; then output=$1; else output=ml/data/real-readings.csv; fi
mkdir -p "$(dirname "$output")"
umask 077
temporary=$(mktemp "$output.tmp.XXXXXX")
trap 'rm -f "$temporary"' EXIT
docker exec voltrix-postgres psql -X -v ON_ERROR_STOP=1 -U voltrix -d voltrix -c \
  "COPY (
    SELECT d.device_uid, r.measured_at, r.source, r.quality, r.power_w
    FROM readings r
    JOIN devices d ON d.id = r.device_id
    WHERE r.source = 'sensor' AND r.quality = 'valid' AND r.power_w IS NOT NULL
    ORDER BY d.device_uid, r.measured_at
  ) TO STDOUT WITH (FORMAT CSV, HEADER TRUE)" > "$temporary"
mv "$temporary" "$output"
printf 'Exported real sensor readings to %s\n' "$output"
