import crypto from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { hash } from "@node-rs/argon2";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

const { Pool } = pg;
export const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, idleTimeoutMillis: 30_000 });
export const db = drizzle(pool, { schema });
export const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

async function migrate() {
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  const version = "001_prd_mvp";
  const exists = await pool.query("SELECT 1 FROM schema_migrations WHERE version=$1", [version]);
  if (exists.rowCount) return;
  const sql = await fs.readFile(fileURLToPath(new URL("./migrations/001_prd_mvp.sql", import.meta.url)), "utf8");
  const client = await pool.connect();
  try { await client.query("BEGIN"); await client.query(sql); await client.query("INSERT INTO schema_migrations(version) VALUES($1)", [version]); await client.query("COMMIT"); }
  catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function seed() {
  const seedDemoData = process.env.SEED_DEMO_DATA === "true";
  const site = await pool.query("INSERT INTO sites(name,timezone,description) SELECT 'Rumah Voltrix','Asia/Jakarta','Lokasi perangkat ESP32 DevKit V1 + PZEM-004T' WHERE NOT EXISTS(SELECT 1 FROM sites) RETURNING id");
  const siteId = site.rows[0]?.id || (await pool.query("SELECT id FROM sites ORDER BY created_at LIMIT 1")).rows[0].id;
  await pool.query("INSERT INTO app_settings(site_id,tariff_rupiah_kwh) VALUES($1,NULL) ON CONFLICT(site_id) DO NOTHING", [siteId]);
  const adminPassword = process.env.ADMIN_PASSWORD; if (!adminPassword) throw new Error("ADMIN_PASSWORD is required");
  const viewerPassword = process.env.VIEWER_PASSWORD || crypto.randomUUID();
  const [adminHash, viewerHash] = await Promise.all([hash(adminPassword), hash(viewerPassword)]);
  await pool.query(`INSERT INTO users(name,username,email,password_hash,role) VALUES
    ('Administrator','admin','admin@voltrix.local',$1,'admin'),('Viewer','viewer','viewer@voltrix.local',$2,'viewer')
    ON CONFLICT(username) DO NOTHING`, [adminHash, viewerHash]);
  const device = await pool.query(`INSERT INTO devices(site_id,device_uid,name,phase_mode,firmware_version,status,last_seen_at)
    VALUES($1,'voltrix-esp32s3-001','PZEM Rumah Utama','single_phase','v1.0.0','offline',NULL)
    ON CONFLICT(device_uid) DO UPDATE SET site_id=EXCLUDED.site_id RETURNING id`, [siteId]);
  const deviceId = device.rows[0].id;
  if (seedDemoData) await pool.query(`INSERT INTO readings(device_id,measured_at,sequence,source,quality,voltage_v,current_a,power_w,energy_kwh,frequency_hz,power_factor)
    SELECT $1,point_time,ROW_NUMBER() OVER(ORDER BY point_time),'simulator','valid',
      221.5+SIN(EXTRACT(EPOCH FROM point_time)/780)*1.7,
      (430+SIN(EXTRACT(EPOCH FROM point_time)/1260)*95)/221.5/0.94,
      430+SIN(EXTRACT(EPOCH FROM point_time)/1260)*95+SIN(EXTRACT(EPOCH FROM point_time)/420)*28,
      12+(ROW_NUMBER() OVER(ORDER BY point_time))*0.0006,
      50+SIN(EXTRACT(EPOCH FROM point_time)/1860)*0.04,
      0.94+SIN(EXTRACT(EPOCH FROM point_time)/1020)*0.015
    FROM generate_series(NOW()-INTERVAL '24 hours',NOW()-INTERVAL '5 minutes',INTERVAL '5 minutes') point_time
    WHERE NOT EXISTS(SELECT 1 FROM readings WHERE device_id=$1)`, [deviceId]);
  const token = process.env.SIMULATOR_DEVICE_TOKEN; if (!token) throw new Error("SIMULATOR_DEVICE_TOKEN is required");
  await pool.query("INSERT INTO device_credentials(device_id,token_hash) SELECT $1,$2 WHERE NOT EXISTS(SELECT 1 FROM device_credentials WHERE device_id=$1 AND revoked_at IS NULL)", [deviceId, sha256(token)]);
  await pool.query(`INSERT INTO threshold_rules(device_id,metric,operator,threshold_value,severity,hysteresis,duration_seconds)
    SELECT $1,* FROM (VALUES ('voltage_v','>',240,'warning',2,10),('voltage_v','<',200,'critical',2,10),('current_a','>',20,'warning',1,15),('power_w','>',4000,'critical',200,10),('power_factor','<',0.80,'warning',0.03,30)) v(metric,operator,threshold_value,severity,hysteresis,duration_seconds)
    WHERE NOT EXISTS(SELECT 1 FROM threshold_rules WHERE device_id=$1)`, [deviceId]);
  if (seedDemoData) await pool.query(`INSERT INTO alerts(device_id,severity,metric,observed_value,status,message,triggered_at,acknowledged_at,resolved_at)
    SELECT * FROM (VALUES
      ($1::uuid,'warning','voltage_v',241.2,'acknowledged','Tegangan sempat melewati threshold 240 V.',NOW()-INTERVAL '8 hours',NOW()-INTERVAL '7 hours 55 minutes',NULL),
      ($1::uuid,'critical','sensor_status',NULL,'resolved','Perangkat sempat berhenti mengirim telemetry.',NOW()-INTERVAL '1 day',NOW()-INTERVAL '23 hours 58 minutes',NOW()-INTERVAL '23 hours 50 minutes')) v(device_id,severity,metric,observed_value,status,message,triggered_at,acknowledged_at,resolved_at)
    WHERE NOT EXISTS(SELECT 1 FROM alerts WHERE device_id=$1)`, [deviceId]);
}

export async function initializeDatabase(){ await migrate(); await seed(); }
export async function query(text, params=[]){ return pool.query(text, params); }
