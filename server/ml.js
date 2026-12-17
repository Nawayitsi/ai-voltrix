import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const defaultDir = fileURLToPath(new URL("../ml/models/", import.meta.url));
const hourFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", hourCycle: "h23" });
const hour = date => Number(hourFormatter.format(date));

export async function loadModel(deviceUid) {
  const name = crypto.createHash("sha256").update(deviceUid).digest("hex") + ".json";
  try { return JSON.parse(await fs.readFile(path.join(process.env.ML_MODEL_DIR || defaultDir, name), "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; if (error instanceof SyntaxError) return {}; throw error; }
}

export function buildWaiting(stats) {
  const first = stats?.first_reading_at ? new Date(stats.first_reading_at) : null;
  const last = stats?.last_reading_at ? new Date(stats.last_reading_at) : null;
  if (!first || !last || !Number.isFinite(first.getTime()) || !Number.isFinite(last.getTime()))
    return { status: "waiting_for_model", reason: "Belum ada pembacaan sensor valid untuk training." };
  const readyAt = new Date(first.getTime() + 14 * 86400000);
  const spanHours = Math.floor(last.getTime() / 3600000) - Math.floor(first.getTime() / 3600000) + 1;
  const hourlyBuckets = Number(stats.hourly_buckets) || 0;
  return {
    status: "waiting_for_model",
    reason: last < readyAt
      ? "Model akan dilatih otomatis setelah 14 hari data sensor nyata terkumpul."
      : "Data sudah mencapai 14 hari. Training otomatis sedang menyiapkan model.",
    readiness: {
      first_reading_at: first.toISOString(), last_reading_at: last.toISOString(),
      ready_at: readyAt.toISOString(), hourly_buckets: hourlyBuckets,
      coverage: spanHours > 0 ? Math.round(hourlyBuckets / spanHours * 1000) / 1000 : 0,
    },
  };
}

export function buildInsights(model, deviceUid, latest, now = new Date()) {
  if (!model) return { status: "waiting_for_model", reason: "Belum ada model dari data sensor nyata." };
  const valid = model.schema_version === 1 && model.device_uid === deviceUid
    && ["hourly_median_baseline", "constant_median_baseline"].includes(model.method)
    && model.timezone === "Asia/Jakarta"
    && Array.isArray(model.hourly_profile_w) && model.hourly_profile_w.length === 24
    && model.hourly_profile_w.every(value => Number.isFinite(value) && value >= 0)
    && ["mae_w", "rmse_w", "error_p90_w", "anomaly_threshold_w"].every(key => Number.isFinite(model[key]) && model[key] >= 0)
    && Number.isFinite(Date.parse(model.last_reading_at)) && Number.isFinite(Date.parse(model.trained_at));
  if (!valid) return { status: "invalid_model", reason: "Format model tidak valid." };
  const ageHours = (now.getTime() - Date.parse(model.last_reading_at)) / 3600000;
  if (ageHours > 48 || ageHours < -1) return {
    status: "stale_model", reason: "Model perlu dilatih ulang dengan data sensor terbaru.",
    model: { trained_at: model.trained_at, last_reading_at: model.last_reading_at },
  };

  const start = Math.floor(now.getTime() / 3600000) * 3600000 + 3600000;
  const forecast = Array.from({ length: 168 }, (_, index) => {
    const at = new Date(start + index * 3600000);
    const expected = model.hourly_profile_w[hour(at)];
    return { at: at.toISOString(), expected_w: expected,
      lower_w: Math.max(0, Math.round((expected - model.error_p90_w) * 1000) / 1000),
      upper_w: Math.round((expected + model.error_p90_w) * 1000) / 1000 };
  });
  let anomaly = null;
  const latestAge = latest ? (now.getTime() - Date.parse(latest.measured_at)) / 60000 : Infinity;
  if (latest?.source === "sensor" && latest.quality === "valid"
      && latest.power_w !== null && Number.isFinite(Number(latest.power_w))
      && latestAge >= 0 && latestAge <= 15) {
    const expected = model.hourly_profile_w[hour(new Date(latest.measured_at))];
    const threshold = Math.max(100, model.anomaly_threshold_w, expected * 0.3);
    const deviation = Math.abs(Number(latest.power_w) - expected);
    anomaly = { measured_at: latest.measured_at, observed_w: Number(latest.power_w),
      expected_w: expected, threshold_w: Math.round(threshold * 1000) / 1000,
      score: Math.round(deviation / threshold * 100) / 100, is_anomaly: deviation > threshold };
  }
  return { status: "ready", method: model.method,
    model: { trained_at: model.trained_at, first_reading_at: model.first_reading_at,
      last_reading_at: model.last_reading_at, coverage: model.coverage,
      validation_hours: model.validation_hours, mae_w: model.mae_w,
      rmse_w: model.rmse_w, constant_baseline_mae_w: model.constant_baseline_mae_w },
    forecast_24h: forecast.slice(0, 24),
    estimated_7d_kwh: Math.round(forecast.reduce((sum, point) => sum + point.expected_w / 1000, 0) * 1000) / 1000,
    interval_note: "Rentang ± galat absolut persentil 90 pada validasi; bukan jaminan statistik.",
    anomaly };
}
