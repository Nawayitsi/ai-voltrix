#!/bin/sh
set -eu

project_dir=${1:-/home/jepri/ai-voltrix}
cd "$project_dir"

if [ ! -r mqtt-device-credentials.txt ]; then
  echo "MQTT credential file is missing" >&2
  exit 1
fi

set -a
. ./mqtt-device-credentials.txt
set +a

sequence=$(date +%s)
measured_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
payload=$(printf '{"device_uid":"voltrix-esp32s3-001","measured_at":"%s","sequence":%s,"source":"sensor","phase":"L1","voltage_v":220.5,"current_a":1.25,"power_w":260.0,"energy_kwh":1.0,"frequency_hz":50.0,"power_factor":0.94,"quality":"partial"}' "$measured_at" "$sequence")

docker exec \
  -e "MQTT_PASSWORD=$MQTT_PASSWORD" \
  -e "MQTT_PAYLOAD=$payload" \
  -e "MQTT_USERNAME=$MQTT_USERNAME" \
  -e "MQTT_TOPIC=$MQTT_TOPIC" \
  voltrix-mqtt sh -c \
  'mosquitto_pub -h 127.0.0.1 -p 1883 -u "$MQTT_USERNAME" -P "$MQTT_PASSWORD" -t "$MQTT_TOPIC" -q 1 -m "$MQTT_PAYLOAD"'

attempt=0
while [ "$attempt" -lt 15 ]; do
  result=$(docker exec voltrix-postgres psql -U voltrix -d voltrix -Atc \
    "SELECT source || '|' || sequence || '|' || quality FROM readings WHERE sequence = $sequence AND source = 'sensor' LIMIT 1;")
  if [ "$result" = "sensor|$sequence|partial" ]; then
    echo "MQTT_E2E_OK sequence=$sequence"
    exit 0
  fi
  attempt=$((attempt + 1))
  sleep 1
done

echo "MQTT telemetry did not reach PostgreSQL" >&2
exit 1
