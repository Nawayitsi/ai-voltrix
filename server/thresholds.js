const metricColumns = new Set(["voltage_v", "current_a", "power_w", "energy_kwh", "frequency_hz", "power_factor"]);

export async function evaluateThresholds(query, payload, device) {
  if (payload.source !== "sensor" || payload.quality !== "valid") return;
  const rules = (await query("SELECT * FROM threshold_rules WHERE enabled=true AND (device_id=$1 OR device_id IS NULL)", [device.id])).rows;
  for (const rule of rules) {
    if (!metricColumns.has(rule.metric) || payload[rule.metric] == null) continue;
    const value = Number(payload[rule.metric]);
    const limit = Number(rule.threshold_value);
    const active = rule.operator === ">" ? value > limit : rule.operator === "<" ? value < limit : false;
    const open = await query("SELECT id FROM alerts WHERE device_id=$1 AND rule_id=$2 AND status='open' LIMIT 1", [device.id, rule.id]);
    if (active && !open.rowCount) {
      const duration = Math.max(0, Number(rule.duration_seconds) || 0);
      const condition = rule.operator === ">" ? `${rule.metric} > $1` : `${rule.metric} < $1`;
      const sustained = await query(`SELECT min(measured_at) AS since, count(*)::int AS samples FROM readings WHERE device_id=$2 AND source='sensor' AND quality='valid' AND measured_at >= NOW()-($3::int * INTERVAL '1 second') AND ${condition}`,
        [limit, device.id, duration]);
      if (!sustained.rows[0].since || Number(sustained.rows[0].samples) < 2) continue;
      await query("INSERT INTO alerts(device_id,rule_id,severity,metric,observed_value,status,message,triggered_at) VALUES($1,$2,$3,$4,$5,'open',$6,$7)",
        [device.id, rule.id, rule.severity, rule.metric, value, `${rule.metric} ${rule.operator} ${limit} melewati batas selama ${duration} detik`, sustained.rows[0].since]);
      continue;
    }
    if (!open.rowCount) continue;
    const reset = rule.operator === ">" ? limit - Number(rule.hysteresis || 0) : limit + Number(rule.hysteresis || 0);
    const resolved = rule.operator === ">" ? value <= reset : value >= reset;
    if (resolved) await query("UPDATE alerts SET status='resolved', resolved_at=NOW() WHERE device_id=$1 AND rule_id=$2 AND status='open'", [device.id, rule.id]);
  }
}
