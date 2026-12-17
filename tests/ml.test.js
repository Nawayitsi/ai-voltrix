import { describe, expect, it } from "vitest";
import { buildInsights, buildWaiting } from "../server/ml.js";

const now = new Date("2026-12-15T12:00:00Z");
const model = {
  schema_version: 1, method: "hourly_median_baseline", device_uid: "device-001",
  timezone: "Asia/Jakarta", trained_at: "2026-12-15T11:00:00Z",
  first_reading_at: "2026-11-24T00:00:00Z", last_reading_at: "2026-12-15T11:00:00Z",
  coverage: 0.9, validation_hours: 80, mae_w: 35, rmse_w: 42,
  constant_baseline_mae_w: 75, error_p90_w: 60, anomaly_threshold_w: 100,
  hourly_profile_w: Array(24).fill(400),
};

describe("ML insights", () => {
  it("waits when no real model exists", () => {
    expect(buildInsights(null, "device-001", null, now).status).toBe("waiting_for_model");
  });
  it("shows the actual 14 day training date", () => {
    const waiting = buildWaiting({ first_reading_at: "2026-12-03T17:29:13Z", last_reading_at: "2026-12-15T12:00:00Z", hourly_buckets: "280" });
    expect(waiting.readiness.ready_at).toBe("2026-12-17T17:29:13.000Z");
    expect(waiting.status).toBe("waiting_for_model");
  });
  it("rejects a model for another device", () => {
    expect(buildInsights(model, "device-002", null, now).status).toBe("invalid_model");
  });
  it("keeps stale models off the forecast", () => {
    const stale = { ...model, last_reading_at: "2026-12-10T00:00:00Z" };
    expect(buildInsights(stale, "device-001", null, now).status).toBe("stale_model");
  });
  it("forecasts and identifies a fresh power deviation", () => {
    const latest = { measured_at: "2026-12-15T11:55:00Z", source: "sensor", quality: "valid", power_w: 1000 };
    const result = buildInsights(model, "device-001", latest, now);
    expect(result.status).toBe("ready");
    expect(result.forecast_24h).toHaveLength(24);
    expect(result.estimated_7d_kwh).toBe(67.2);
    expect(result.anomaly.is_anomaly).toBe(true);
  });
  it("serves a validated constant median model", () => {
    const constant = { ...model, method: "constant_median_baseline", hourly_profile_w: Array(24).fill(260) };
    const result = buildInsights(constant, "device-001", null, now);
    expect(result.status).toBe("ready");
    expect(result.forecast_24h[0].expected_w).toBe(260);
  });
});
