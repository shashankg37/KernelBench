export function agentMetrics(traces) {
  const total = traces.length;
  const failed = traces.filter(
    (t) => t.failed || t.execution_status === "failed",
  ).length;
  const sum = (trace, key) =>
    (trace.steps || []).reduce((n, s) => n + (Number(s[key]) || 0), 0);
  const tools = {};
  for (const trace of traces)
    for (const step of trace.steps || [])
      if (step.step_type === "tool" && step.status !== "Skipped")
        tools[step.step_name] = (tools[step.step_name] || 0) + 1;
  return {
    total,
    failed,
    successful: total - failed,
    successRate: total ? ((total - failed) / total) * 100 : 0,
    averageLatency: total
      ? traces.reduce((n, t) => n + (t.latency ?? sum(t, "latency")), 0) / total
      : 0,
    averageCost: total
      ? traces.reduce((n, t) => n + (t.cost ?? sum(t, "cost")), 0) / total
      : 0,
    lastActive:
      traces
        .map((t) => t.time || t.timestamp)
        .filter(Boolean)
        .sort()
        .at(-1) || null,
    tools,
  };
}
export function normalizedConfiguration(config = {}) {
  return {
    prompt: config.system_prompt || "",
    tools: config.tool_descriptions || {
      search_knowledge_base: config.tool_description || "",
    },
    retries: config.retry_policy?.max_retries ?? config.max_retries ?? 0,
    limit: config.execution_limit ?? config.max_steps ?? 0,
    argumentMode: config.argument_mode || "Defined by tool schema",
  };
}
