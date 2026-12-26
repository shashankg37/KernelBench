import test from "node:test";
import assert from "node:assert/strict";
// The mathematical helpers are exported separately from JSX for model checks.
import {
  seedStatistics,
  checkTotals,
  formatMetric,
  retainedOptimization,
} from "./report-data.js";
test("seed statistics report mean, population deviation and full range", () => {
  const s = seedStatistics([90, 91, 92]);
  assert.equal(s.mean, 91);
  assert.equal(s.min, 90);
  assert.equal(s.max, 92);
  assert.ok(Math.abs(s.std - Math.sqrt(2 / 3)) < 1e-12);
  assert.equal(seedStatistics([]), null);
});
test("rate differences use percentage points and timings/costs retain units", () => {
  assert.equal(formatMetric("pass_rate", 0.91), "91.0%");
  assert.equal(formatMetric("pass_rate", 0.36, true), "36.0 pp");
  assert.equal(formatMetric("avg_latency", 2.8), "2.800s");
  assert.equal(formatMetric("avg_cost", 0.05), "$0.0500");
});
test("historical optimization uses the approved evaluation rather than an earlier replay", () => {
  const first = { id: "EVAL-001", optimizationId: "OPT-001", draft: "first" };
  const approved = {
    id: "EVAL-002",
    optimizationId: "OPT-001",
    draft: "approved",
  };
  const ws = {
    versions: [{ optimizationId: "OPT-001", evaluation: approved }],
    evaluations: [first, approved],
  };
  assert.equal(retainedOptimization(ws, "OPT-001").id, "EVAL-002");
  assert.equal(
    retainedOptimization({ ...ws, versions: [] }, "OPT-001").id,
    "EVAL-002",
  );
});
test("deterministic counts aggregate per-seed denominators and preserve applicability", () => {
  const d = {
    proposed: {
      per_seed: [
        {
          check_counts: {
            tool: { pass: 1, fail: 1, total: 2 },
            exact: { pass: 0, fail: 0, total: 0 },
          },
        },
        { check_counts: { tool: { pass: 2, fail: 0, total: 2 } } },
      ],
    },
  };
  assert.deepEqual(checkTotals(d, "proposed").tool, {
    pass: 3,
    fail: 1,
    total: 4,
  });
  assert.equal(checkTotals(d, "proposed").exact.total, 0);
  assert.deepEqual(
    checkTotals(
      { baseline: { per_seed: [{ checks: { tool: 1 } }] } },
      "baseline",
    ),
    {},
  );
});
