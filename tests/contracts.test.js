import { describe, expect, it } from "vitest";
import { createUserSchema, ingestSchema, loginSchema } from "../server/contracts.js";
import { parseMqttTelemetry } from "../server/mqtt.js";

const valid = { device_uid:"voltrix-esp32s3-001", measured_at:"2026-11-23T02:00:00+07:00", sequence:1058, source:"simulator", phase:"L1", voltage_v:220.4, current_a:1.24, power_w:258.3, energy_kwh:3.517, frequency_hz:50, power_factor:.945, quality:"valid" };
describe("telemetry contract",()=>{
  it("accepts the PRD single-phase payload",()=>expect(ingestSchema.safeParse(valid).success).toBe(true));
  it("rejects negative electrical values",()=>expect(ingestSchema.safeParse({...valid,power_w:-1}).success).toBe(false));
  it("allows null values for an explicit timeout",()=>expect(ingestSchema.safeParse({...valid,quality:"timeout",voltage_v:null,current_a:null,power_w:null,energy_kwh:null,frequency_hz:null,power_factor:null}).success).toBe(true));
  it("rejects null values disguised as valid data",()=>expect(ingestSchema.safeParse({...valid,voltage_v:null}).success).toBe(false));
  it("rejects invalid power factor",()=>expect(ingestSchema.safeParse({...valid,power_factor:1.2}).success).toBe(false));
});
describe("MQTT telemetry",()=>{
  const sensor={...valid,source:"sensor"};
  it("accepts sensor JSON on the matching device topic",()=>expect(parseMqttTelemetry("voltrix/telemetry/voltrix-esp32s3-001",Buffer.from(JSON.stringify(sensor)))).toEqual(sensor));
  it("rejects a device/topic mismatch",()=>expect(()=>parseMqttTelemetry("voltrix/telemetry/another-device",Buffer.from(JSON.stringify(sensor)))).toThrow("mqtt_device_topic_mismatch"));
  it("rejects simulator data over MQTT",()=>expect(()=>parseMqttTelemetry("voltrix/telemetry/voltrix-esp32s3-001",Buffer.from(JSON.stringify(valid)))).toThrow("mqtt_source_must_be_sensor"));
});
describe("login contract",()=>it("requires both credentials",()=>expect(loginSchema.safeParse({username:"admin"}).success).toBe(false)));
describe("admin user contract",()=>{
  it("accepts a new viewer",()=>expect(createUserSchema.safeParse({name:"Presenter",username:"presenter",email:"presenter@voltrix.local",password:"presentasi123",role:"viewer"}).success).toBe(true));
  it("rejects weak passwords and unknown roles",()=>expect(createUserSchema.safeParse({name:"Presenter",username:"presenter",email:"presenter@voltrix.local",password:"123",role:"owner"}).success).toBe(false));
});
