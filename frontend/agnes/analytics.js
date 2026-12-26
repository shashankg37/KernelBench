import { traces, clusters, snapshotTime } from "./data.js";
const day = 86400000;
export function windowTraces(range, previous = false) {
  const duration =
    range === "24 hours" ? day : range === "7 days" ? 7 * day : 30 * day;
  const end = snapshotTime - (previous ? duration : 0),
    start = end - duration;
  return traces.filter(
    (t) => Date.parse(t.time) > start && Date.parse(t.time) <= end,
  );
}
export function summarize(rows) {
  const failed = rows.filter((t) => t.failed).length;
  return {
    total: rows.length,
    failed,
    success: rows.length ? ((rows.length - failed) / rows.length) * 100 : 0,
    latency: rows.length
      ? rows.reduce((s, t) => s + t.latency, 0) / rows.length
      : 0,
    cost: rows.reduce((s, t) => s + t.cost, 0),
    clusters: clusters.filter((c) =>
      rows.some((t) => t.failed && t.category === c.name),
    ).length,
  };
}
export function summarizeClusters(rows) {
  return clusters.map((c) => {
    const group = rows.filter((t) => t.failed && t.category === c.name);
    return {
      ...c,
      count: group.length,
      cost: group.reduce((s, t) => s + t.cost, 0),
      latency: group.length
        ? group.reduce((s, t) => s + t.latency, 0) / group.length
        : 0,
      last:
        group
          .map((t) => t.time)
          .sort()
          .at(-1) || null,
    };
  });
}
export function buckets(range) {
  const duration =
    range === "24 hours" ? day : range === "7 days" ? 7 * day : 30 * day;
  const rows = windowTraces(range);
  return Array.from({ length: 7 }, (_, i) => {
    const start = snapshotTime - duration + (i * duration) / 7,
      end = start + duration / 7;
    const group = rows.filter(
      (t) => Date.parse(t.time) > start && Date.parse(t.time) <= end,
    );
    return {
      label: new Date(end)
        .toISOString()
        .slice(range === "24 hours" ? 11 : 5, range === "24 hours" ? 16 : 10),
      ...summarize(group),
      slow: group.filter((t) => !t.failed && t.latency > 4).length,
    };
  });
}
export function trendPath(values, width = 450, height = 110) {
  const max = Math.max(...values, 1),
    min = Math.min(...values, 0);
  return values
    .map(
      (v, i) =>
        `${i ? "L" : "M"}${(i * width) / Math.max(values.length - 1, 1)} ${height - 8 - ((v - min) / (max - min || 1)) * (height - 16)}`,
    )
    .join(" ");
}
export function traceSteps(trace) {
  const names = [
    "User input",
    "LLM processing",
    "Tool selection",
    "Tool execution",
    "Retry handler",
    "Response generation",
    "Final output",
  ];
  const failures = {
    "Wrong tool selection": 2,
    "Invalid arguments": 3,
    "Excessive retry loop": 4,
    "Missing prompt instruction": 5,
    Other: 1,
  };
  const failure = trace.failed ? failures[trace.category] : -1;
  const messages = {
    "Wrong tool selection":
      "Selected calculator instead of search_knowledge_base.",
    "Invalid arguments":
      "query must be a nonempty string; received an empty object.",
    "Excessive retry loop":
      "Retry attempts exceeded the configured execution budget.",
    "Missing prompt instruction":
      "Answer omitted policy, eligibility, and next steps.",
    Other: "Model request timed out.",
  };
  const executed = failure < 0 ? 7 : failure + 1;
  return names.map((name, i) => ({
    name,
    type: i === 3 ? "tool" : i === 1 ? "llm" : "agent",
    status:
      i === failure
        ? "Failed"
        : failure >= 0 && i > failure
          ? "Skipped"
          : "Complete",
    context:
      i === failure - 1
        ? "Preceding step"
        : i === failure + 1 && failure >= 0
          ? "Following step"
          : "",
    input:
      i === 0
        ? trace.input
        : i === 3
          ? 'search_knowledge_base({query: "refund policy"})'
          : "Redacted previous step context",
    output:
      i === failure
        ? messages[trace.category]
        : failure >= 0 && i > failure
          ? "Not executed after failure."
          : i === 2
            ? "search_knowledge_base"
            : i === 3
              ? "Refunds are available within 30 days."
              : "Redacted support policy context",
    error: i === failure ? messages[trace.category] : "None",
    latency: i < executed ? trace.latency / executed : 0,
    tokens:
      i < executed
        ? Math.floor(trace.tokens / executed) +
          (i === 0 ? trace.tokens % executed : 0)
        : 0,
    cost: i < executed ? trace.cost / executed : 0,
  }));
}
