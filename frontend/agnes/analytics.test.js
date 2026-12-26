import test from "node:test";
import assert from "node:assert/strict";
import { traces, categories } from "./data.js";
import {
  windowTraces,
  summarize,
  summarizeClusters,
  buckets,
  traceSteps,
} from "./analytics.js";
test("snapshot totals and category counts match the specification", () => {
  const rows = windowTraces("30 days");
  const s = summarize(rows);
  assert.equal(s.total, 2450);
  assert.equal(s.failed, 186);
  assert.deepEqual(
    summarizeClusters(rows).map((c) => c.count),
    [45, 32, 21, 15],
  );
});
test("date windows filter actual rows and compare disjoint previous periods", () => {
  const day = windowTraces("24 hours"),
    week = windowTraces("7 days"),
    month = windowTraces("30 days");
  assert.ok(day.length < week.length && week.length < month.length);
  const previous = new Set(windowTraces("7 days", true).map((t) => t.id));
  assert.ok(week.every((t) => !previous.has(t.id)));
  assert.equal(
    buckets("7 days").reduce((s, b) => s + b.total, 0),
    week.length,
  );
});
test("failure steps and following execution status vary by category", () => {
  for (const category of categories) {
    const trace = traces.find((t) => t.failed && t.category === category);
    const steps = traceSteps(trace);
    assert.equal(steps.filter((s) => s.status === "Failed").length, 1);
    const idx = steps.findIndex((s) => s.status === "Failed");
    assert.ok(steps.slice(idx + 1).every((s) => s.status === "Skipped"));
    assert.equal(
      steps.reduce((s, r) => s + r.tokens, 0),
      trace.tokens,
    );
    assert.ok(
      Math.abs(steps.reduce((s, r) => s + r.latency, 0) - trace.latency) < 1e-8,
    );
  }
});
