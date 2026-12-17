export const historyRanges = Object.freeze({
  "1h": { milliseconds: 3600000, bucket: "1 minute" },
  "24h": { milliseconds: 86400000, bucket: "5 minutes" },
  "7d": { milliseconds: 7 * 86400000, bucket: "1 hour" },
  "30d": { milliseconds: 30 * 86400000, bucket: "6 hours" },
});

export function historyBounds(range, now = new Date()) {
  const config = historyRanges[range];
  if (!config) return null;
  return {
    from: new Date(now.getTime() - config.milliseconds),
    to: now,
    bucket: config.bucket,
  };
}

export function csvLine(values) {
  return values.map(value => {
    if (value === null || value === undefined) return "";
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join(",") + "\n";
}
