export function countBy(records, key) {
  const counts = new Map();
  for (const record of records) {
    const label = String(record[key] || 'Unknown');
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return [...counts].map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

export function executionTimeline(traces) {
  const days = new Map();
  let undated = 0;
  for (const trace of traces) {
    const time = Date.parse(trace.timestamp);
    if (!Number.isFinite(time)) { undated++; continue; }
    const day = new Date(time).toISOString().slice(0, 10);
    const row = days.get(day) || { label: day, success: 0, failed: 0, other: 0 };
    const status = trace.execution_status;
    row[status === 'success' ? 'success' : status === 'failed' ? 'failed' : 'other']++;
    days.set(day, row);
  }
  const keys = [...days.keys()].sort();
  if (!keys.length) return { rows: [], undated, omitted: 0 };
  const end = Date.parse(keys.at(-1) + 'T00:00:00Z');
  const start = Math.max(Date.parse(keys[0] + 'T00:00:00Z'), end - 13 * 86400000);
  const rows = [];
  for (let time = start; time <= end; time += 86400000) {
    const label = new Date(time).toISOString().slice(0, 10);
    rows.push(days.get(label) || { label, success: 0, failed: 0, other: 0 });
  }
  const included = rows.reduce((n, r) => n + r.success + r.failed + r.other, 0);
  return { rows, undated, omitted: traces.length - undated - included };
}
