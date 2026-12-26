export const categories = [
  "Wrong tool selection",
  "Invalid arguments",
  "Excessive retry loop",
  "Missing prompt instruction",
];
export const clusters = categories.map((name, i) => ({
  id: `CLU-00${i + 1}`,
  name,
  count: [45, 32, 21, 15][i],
  step: [
    "Tool selection",
    "Tool execution",
    "Retry handler",
    "Response generation",
  ][i],
  cost: [3.6, 2.56, 2.1, 1.2][i],
}));
export const baseline = {
  system_prompt: "Answer customer support questions using the knowledge base.",
  tool_description: "Search company information.",
  retry_policy: { max_retries: 5 },
  execution_limit: 10,
};
export const proposed = {
  system_prompt:
    "Answer customer support questions using the knowledge base. Include policy, eligibility, and next steps. Never invent a policy.",
  tool_description:
    "Search the customer support knowledge base. Use a nonempty query string about the requested policy; do not use the search tool for arithmetic.",
  retry_policy: { max_retries: 2 },
  execution_limit: 10,
};
export const snapshotTime = Date.UTC(2026, 11, 26, 15);
const day = 86400000;
function samplePeriod(total, failedCount, offset, idOffset) {
  return Array.from({ length: total }, (_, i) => {
    const rank = Math.floor(((i + 1) * failedCount) / total) - 1;
    const failed =
      Math.floor(((i + 1) * failedCount) / total) >
      Math.floor((i * failedCount) / total);
    const category = !failed
      ? "None"
      : rank < 45
        ? categories[0]
        : rank < 77
          ? categories[1]
          : rank < 98
            ? categories[2]
            : rank < 113
              ? categories[3]
              : "Other";
    return {
      id: `TRC-${String(idOffset + total - i).padStart(5, "0")}`,
      agent: "Customer Support Tool Agent",
      failed,
      category,
      time: new Date(
        snapshotTime - offset * day - (i / total) * 30 * day,
      ).toISOString(),
      latency: +(1.2 + (i % 8) * 0.46 + (failed ? 0.3 : 0)).toFixed(2),
      tokens: 640 + (i % 30) * 13,
      cost: +(0.026 + (i % 7) * 0.008).toFixed(3),
      input: "What is the refund policy for my order? Email: [REDACTED]",
    };
  });
}
export const traces = [
  ...samplePeriod(2450, 186, 0, 0),
  ...samplePeriod(2172, 205, 30, 2450),
];
export const metrics = [
  "Pass rate",
  "Tool error rate",
  "Average steps",
  "Average cost",
  "Average latency",
];
export const failing = [
  [55, 91, "%"],
  [32, 6, "%"],
  [7.2, 4.1, ""],
  [0.08, 0.05, "$"],
  [4.5, 2.8, "s"],
];
export const passing = [
  [96, 96, "%"],
  [2, 2, "%"],
  [3.1, 3, ""],
  [0.03, 0.03, "$"],
  [1.9, 1.8, "s"],
];
export const stages = [
  "Loading test cases",
  "Running baseline configuration",
  "Running patched configuration",
  "Executing deterministic checks",
  "Calculating evaluation metrics",
  "Generating comparison report",
];
export const initialState = {
  draft: JSON.stringify(proposed, null, 2),
  status: "Monitoring",
  diagnosis: false,
  evaluation: null,
  versions: [],
  activities: ["New failure cluster identified · CLU-001"],
  settings: { seeds: "101,202,303", cap: 10, judge: true },
  integration: false,
};
