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
export const traces = Array.from({ length: 48 }, (_, i) => ({
  id: `TRC-${String(2450 - i).padStart(5, "0")}`,
  agent: "Customer Support Tool Agent",
  failed: i % 3 === 0,
  category: categories[i % 4],
  time: new Date(Date.UTC(2026, 11, 26, 14, 58 - i)).toISOString(),
  latency: +(1.2 + (i % 8) * 0.64).toFixed(2),
  tokens: 640 + i * 13,
  cost: +(0.02 + (i % 7) * 0.009).toFixed(3),
  input: "What is the refund policy for my order? Email: [REDACTED]",
}));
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
