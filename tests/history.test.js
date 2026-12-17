import { describe, expect, it } from "vitest";
import { csvLine, historyBounds } from "../server/history.js";

describe("history ranges", () => {
  const now = new Date("2026-12-17T12:00:00Z");

  it("queries seven and thirty full days", () => {
    expect(historyBounds("7d", now).from.toISOString()).toBe("2026-12-10T12:00:00.000Z");
    expect(historyBounds("30d", now).from.toISOString()).toBe("2026-11-17T12:00:00.000Z");
    expect(historyBounds("30d", now).bucket).toBe("6 hours");
  });

  it("rejects unsupported ranges", () => {
    expect(historyBounds("all", now)).toBeNull();
  });

  it("escapes CSV fields that contain commas and quotes", () => {
    expect(csvLine(["sensor,utama", 'ok "valid"', null])).toBe('"sensor,utama","ok ""valid""",\n');
  });
});
