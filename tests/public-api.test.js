import { describe, expect, it } from "vitest";
const base=process.env.VOLTRIX_TEST_URL;
describe.skipIf(!base)("deployed API",()=>{it("reports healthy IoT MVP service",async()=>{const response=await fetch(`${base}/api/v1/health`);expect(response.status).toBe(200);const body=await response.json();expect(body).toMatchObject({status:"ok",database:"connected",service:"voltrix-iot-mvp"});});});
