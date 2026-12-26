import test from "node:test";
import assert from "node:assert/strict";
import { diagnosisFor, activityTarget } from "./diagnosis.js";
import { createWorkspace } from "./workflow.js";
test("cluster diagnoses target their distinct configuration faults", () => {
  assert.equal(diagnosisFor("CLU-003").component, "Retry policy");
  assert.equal(diagnosisFor("CLU-004").component, "System prompt");
  assert.notEqual(diagnosisFor("CLU-001").root, diagnosisFor("CLU-002").root);
});
test("activities navigate to the corresponding report, patch and version", () => {
  const w = createWorkspace();
  w.evaluations = [{ id: "EVAL-002", clusterId: "CLU-003" }];
  w.versions = [{ id: "v1.1", optimizationId: "OPT-003" }];
  assert.deepEqual(
    activityTarget("Replay evaluation completed · EVAL-002", w),
    { page: "Evaluations", evaluationId: "EVAL-002", clusterId: "CLU-003" },
  );
  assert.equal(
    activityTarget("Approved demo version · OPT-003", w).versionId,
    "v1.1",
  );
  assert.equal(
    activityTarget("Configuration patch proposed · OPT-002", w).clusterId,
    "CLU-002",
  );
});
