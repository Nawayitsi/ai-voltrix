# ESP32-S3 Firmware Placeholder

Target hardware: ESP32-S3 + PZEM-004T v3 100A CT clamp.

The firmware must POST the payload documented in `docs/openapi.yaml` every five seconds using a per-device bearer token. Set `source` to `sensor`; on a PZEM timeout send `quality: timeout` and measurement fields as `null`. Do not substitute zero.

High-voltage wiring is outside this repository. Keep mains conductors enclosed and use a qualified person for installation and verification.
