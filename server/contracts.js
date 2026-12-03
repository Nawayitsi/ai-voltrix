import { z } from "zod";

export const loginSchema = z.object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) });
export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(200),
  role: z.enum(["admin", "viewer"]),
});
export const ingestSchema = z.object({
  device_uid: z.string().min(3).max(100),
  measured_at: z.string().datetime({ offset: true }),
  sequence: z.number().int().nonnegative(),
  source: z.enum(["sensor", "simulator"]),
  phase: z.literal("L1").default("L1"),
  voltage_v: z.number().min(0).max(300).nullable(), current_a: z.number().min(0).max(100).nullable(),
  power_w: z.number().min(0).max(30000).nullable(), energy_kwh: z.number().min(0).nullable(),
  frequency_hz: z.number().min(40).max(70).nullable(), power_factor: z.number().min(0).max(1).nullable(),
  quality: z.enum(["valid", "timeout", "invalid", "partial"]),
}).superRefine((value, context) => {
  if (value.quality === "valid" && [value.voltage_v,value.current_a,value.power_w,value.energy_kwh,value.frequency_hz,value.power_factor].some(v => v === null)) {
    context.addIssue({ code: "custom", message: "valid telemetry requires all measurements" });
  }
});
