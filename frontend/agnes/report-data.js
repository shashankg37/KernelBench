export function seedStatistics(values) {
  if (!values.length) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    mean,
    std: Math.sqrt(
      values.reduce((n, x) => n + (x - mean) ** 2, 0) / values.length,
    ),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}
export function formatMetric(key, value, difference = false) {
  if (key.endsWith("_rate"))
    return (value * 100).toFixed(1) + (difference ? " pp" : "%");
  if (key === "avg_cost") return "$" + value.toFixed(4);
  if (key === "avg_latency") return value.toFixed(3) + "s";
  return value.toFixed(2);
}
export function retainedOptimization(workspace, id) {
  return (
    workspace.versions.find((v) => v.optimizationId === id)?.evaluation ||
    [...workspace.evaluations].reverse().find((e) => e.optimizationId === id) ||
    [...(workspace.proposals || [])]
      .reverse()
      .find((p) => p.optimizationId === id)
  );
}
export function checkTotals(dataset, version) {
  const totals = {};
  for (const row of dataset[version].per_seed) {
    for (const [name, count] of Object.entries(row.check_counts || {})) {
      totals[name] ??= { pass: 0, fail: 0, total: 0 };
      for (const key of ["pass", "fail", "total"])
        totals[name][key] += count[key];
    }
  }
  return totals;
}
