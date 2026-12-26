export function selectTraces(
  snapshot,
  {
    agent = "all",
    range = "all",
    status = "all",
    query = "",
    now = Date.now(),
  } = {},
) {
  return snapshot.traces.filter(
    (t) =>
      (agent === "all" || t.agent_id === agent) &&
      (status === "all" || t.execution_status === status) &&
      (range === "all" ||
        Date.parse(t.timestamp) >= now - Number(range) * 86400000) &&
      JSON.stringify(t).toLowerCase().includes(query.toLowerCase()),
  );
}
export function scopedClusters(snapshot, traces) {
  const byId = new Map(traces.map((t) => [t.id, t]));
  return snapshot.clusters
    .map((c) => {
      const matched = c.trace_ids.filter((id) => byId.has(id)),
        rows = matched.map((id) => byId.get(id));
      const cost = rows.reduce(
        (sum, t) => sum + t.steps.reduce((n, s) => n + s.cost, 0),
        0,
      );
      return {
        ...c,
        trace_ids: matched,
        frequency: matched.length,
        cost,
        score: matched.length * cost,
        averageLatency: rows.length
          ? rows.reduce(
              (n, t) => n + t.steps.reduce((s, r) => s + r.latency, 0),
              0,
            ) / rows.length
          : 0,
      };
    })
    .filter((c) => c.frequency)
    .sort((a, b) => b.score - a.score);
}
export function sourceSearch(snapshot, query) {
  if (!query.trim()) return [];
  const groups = [
    ["traces", "Trace Explorer"],
    ["agents", "Agents"],
    ["clusters", "Failure Analysis"],
    ["patches", "Optimization Workspace"],
    ["versions", "Version History"],
    ["evaluations", "Evaluations"],
  ];
  return groups
    .flatMap(([kind, page]) =>
      (snapshot[kind] || []).map((record) => ({
        kind,
        page,
        record,
        label:
          kind === "clusters"
            ? record.error_type + " · " + record.id
            : record.id,
      })),
    )
    .filter((item) => item.label.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 8);
}
export function displayRecord(value){
 if(Array.isArray(value))return value.map(displayRecord);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,key==='latency'?'Not measured':key==='cost'?'Not metered':key==='confidence'?'Not estimated':displayRecord(item)]));
 return value;
}
