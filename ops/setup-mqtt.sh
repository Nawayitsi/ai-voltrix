#!/bin/sh
set -eu

project_dir=${1:-/home/jepri/ai-voltrix}
cd "$project_dir"
umask 077

random_secret() {
  openssl rand -base64 36 | tr -d '\n' | tr '/+' '_-'
}

env_value() {
  key=$1
  awk -F= -v key="$key" '$1 == key {sub(/^[^=]*=/, ""); print; exit}' .env
}

set_env() {
  key=$1
  value=$2
  tmp_file=$(mktemp)
  awk -F= -v key="$key" -v value="$value" 'BEGIN{done=0} $1==key{print key "=" value; done=1; next} {print} END{if(!done) print key "=" value}' .env > "$tmp_file"
  chmod 600 "$tmp_file"
  mv "$tmp_file" .env
}

backend_password=$(env_value MQTT_BACKEND_PASSWORD || true)
if [ -z "$backend_password" ] || [ "$backend_password" = "replace_with_a_long_random_value" ]; then
  backend_password=$(random_secret)
fi
device_password=$(env_value MQTT_DEVICE_PASSWORD || true)
if [ -z "$device_password" ]; then
  device_password=$(random_secret)
fi

set_env ENABLE_SIMULATOR false
set_env SEED_DEMO_DATA false
set_env MQTT_ENABLED true
set_env MQTT_URL mqtt://mqtt:1883
set_env MQTT_TOPIC voltrix/telemetry/+
set_env MQTT_PUBLIC_PORT 1883
set_env MQTT_BACKEND_USERNAME voltrix-backend
set_env MQTT_BACKEND_PASSWORD "$backend_password"
set_env MQTT_DEVICE_PASSWORD "$device_password"

mkdir -p mosquitto/config
credential_env=$(mktemp)
trap 'rm -f "$credential_env"' EXIT
{
  printf 'MQTT_BACKEND_PASSWORD=%s\n' "$backend_password"
  printf 'MQTT_DEVICE_PASSWORD=%s\n' "$device_password"
} > "$credential_env"
chmod 600 "$credential_env"

docker pull eclipse-mosquitto:2.0.20 >/dev/null
docker run --rm --user 0:0 \
  -v "$project_dir/mosquitto/config:/work" \
  --env-file "$credential_env" \
  --entrypoint sh eclipse-mosquitto:2.0.20 -c \
  'mosquitto_passwd -b -c /work/password_file voltrix-backend "$MQTT_BACKEND_PASSWORD" && mosquitto_passwd -b /work/password_file voltrix-esp32s3-001 "$MQTT_DEVICE_PASSWORD" && chmod 644 /work/password_file'

{
  printf 'MQTT_HOST=20.20.20.11\n'
  printf 'MQTT_PORT=1883\n'
  printf 'MQTT_CLIENT_ID=voltrix-esp32s3-001\n'
  printf 'MQTT_USERNAME=voltrix-esp32s3-001\n'
  printf 'MQTT_PASSWORD=%s\n' "$device_password"
  printf 'MQTT_TOPIC=voltrix/telemetry/voltrix-esp32s3-001\n'
  printf 'MQTT_QOS=1\n'
  printf 'MQTT_RETAIN=false\n'
} > mqtt-device-credentials.txt
chmod 600 mqtt-device-credentials.txt

docker compose up -d --build
