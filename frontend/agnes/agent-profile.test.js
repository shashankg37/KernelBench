import test from "node:test";
import assert from "node:assert/strict";
import { agentMetrics, normalizedConfiguration } from "./agent-profile.js";
test("agent metrics use actual executions and executed tool calls", () => {
  const m = agentMetrics([
    {
      timestamp: "2026-12-26",
      execution_status: "failed",
      steps: [
        { step_type: "tool", step_name: "search", latency: 2, cost: 0.01 },
        { step_type: "tool", step_name: "search", status: "Skipped" },
      ],
    },
    { time: "2026-12-25", failed: false, latency: 4, cost: 0.03 },
  ]);
  assert.equal(m.total, 2);
  assert.equal(m.failed, 1);
  assert.equal(m.averageLatency, 3);
  assert.equal(m.averageCost, 0.02);
  assert.equal(m.lastActive, "2026-12-26");
  assert.equal(m.tools.search, 1);
  assert.equal(agentMetrics([]).successRate, 0);
});
test("demo and service configurations preserve distinct retry and limit fields", () => {
  assert.equal(
    normalizedConfiguration({
      retry_policy: { max_retries: 2 },
      execution_limit: 10,
    }).retries,
    2,
  );
  const c = normalizedConfiguration({
    tool_descriptions: { search: "Find articles" },
    max_retries: 0,
    max_steps: 6,
    argument_mode: "valid",
  });
  assert.equal(c.retries, 0);
  assert.equal(c.limit, 6);
  assert.equal(c.tools.search, "Find articles");
});
