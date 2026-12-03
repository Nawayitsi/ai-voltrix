# VOLTRIX MVP Implementation Plan

## Decisions

- **Backend:** Express 5, retained because the deployed service already uses Express and it supports SSE cleanly.
- **Database:** PostgreSQL with Drizzle schema definitions and versioned, non-destructive SQL migrations.
- **Realtime:** SSE; one stream per selected device with 15-second heartbeat and browser reconnect behavior.
- **Authentication:** Argon2id password hashes, 15-minute access JWT and rotated 7-day refresh token in secure HttpOnly cookies. Roles are enforced server-side.
- **Telemetry:** simulator and hardware use the same Zod-validated `/api/v1/ingest/telemetry` contract. Device tokens are SHA-256 hashes at rest.
- **Deployment:** existing isolated Docker Compose stack and host port remain unchanged to avoid affecting Duekku.

## Phase 1 — Implemented MVP

1. Versioned schema for users, sites, devices, credentials, readings, thresholds, alerts, refresh tokens, settings, and audit logs.
2. Admin/Viewer authentication, login rate limiting, refresh session, CORS allowlist, and security headers.
3. Device CRUD foundation plus one-time token creation, rotation, and revoke endpoints.
4. Validated telemetry ingest with idempotent `(device_id, sequence)` and explicit timeout/null handling.
5. Five-second simulator labeled `source=simulator`; UI always displays `Demo Data`.
6. Live SSE updates, online/delayed/offline/demo status, overview KPIs, history, filters, and CSV.
7. Alert read/acknowledge, manual tariff settings, light/dark mode, mobile layout, error/loading/timeout states.
8. AI page remains `Coming Soon`; no fake forecast or anomaly claims.
9. OpenAPI contract, unit contract tests, deployed API smoke test, health checks, and setup documentation.

## Phase 2 — Next

- Threshold evaluation worker with full debounce/hysteresis lifecycle and optional Telegram/email delivery.
- Password-change and user-management screens, scheduled backup/restore drill, long-term aggregation and retention jobs.
- Mature multi-site administration and notification preferences.

## Phase 3 — Deferred Until Real Data Exists

- Python ML service, forecast runs/points, anomaly evaluation, model registry, three-phase readings, and L1/L2/L3 UI.

## Hardware Dependency

PZEM-004T UART still requires final validation on the physical device. Simulator mode and demo seeding are disabled; the dashboard stays empty/offline until authenticated MQTT telemetry arrives from the ESP32 DevKit V1.
