import test from "node:test";
import assert from "node:assert/strict";
import {
  createWorkspace,
  makeEvaluation,
  reviewWorkspace,
  canApprove,
  validateSettings,
  suppliedDraft,
  loadWorkspace,
} from "./workflow.js";

test("workspace round-trip preserves records and rejects damaged saved data", () => {
  const original = createWorkspace();
  const loaded = loadWorkspace(
    { getItem: () => JSON.stringify(original) },
    "test",
  );
  assert.deepEqual(loaded, original);
  assert.throws(() => loadWorkspace({ getItem: () => "{invalid" }, "test"));
  assert.throws(() =>
    loadWorkspace({ getItem: () => JSON.stringify({ schema: 2 }) }, "test"),
  );
  assert.throws(() =>
    loadWorkspace(
      {
        getItem: () => {
          throw Error("Storage unavailable");
        },
      },
      "test",
    ),
  );
});

function ready() {
  const ws = createWorkspace();
  const w = ws.works["CLU-001"];
  w.diagnosis = true;
  w.status = "Awaiting Approval";
  w.evaluation = makeEvaluation(w, ws.settings, 1);
  ws.evaluations.push(w.evaluation);
  return ws;
}
test("cluster work and evaluations remain isolated", () => {
  const ws = ready();
  assert.equal(ws.works["CLU-002"].diagnosis, false);
  assert.equal(ws.works["CLU-002"].evaluation, null);
  assert.equal(ws.evaluations[0].clusterId, "CLU-001");
});
test("replay counts, seed statistics and aggregate pass rates agree", () => {
  const e = ready().evaluations[0];
  assert.equal(
    e.failing[0][0],
    e.perSeed.reduce((s, r) => s + r.baseline, 0) / 3,
  );
  assert.equal(e.stats.patched.mean, 91);
  assert.equal(e.stats.patched.min, 90);
  for (const c of e.checks) {
    assert.equal(c.total, 300);
    assert.ok(c.patched <= c.total);
  }
});
test("settings reject empty, duplicate, fractional seeds and invalid caps", () => {
  for (const seeds of ["101,,303", "1,1", "1,2.5", " ,2"])
    assert.throws(() => validateSettings({ seeds, cap: 10 }));
  assert.throws(() => validateSettings({ seeds: "1,2", cap: 0 }));
});
test("edited and un-diagnosed configurations cannot use the supplied report", () => {
  const ws = createWorkspace(),
    w = ws.works["CLU-001"];
  assert.throws(() => makeEvaluation(w, ws.settings, 1));
  w.diagnosis = true;
  w.draft = suppliedDraft + " ";
  assert.throws(() => makeEvaluation(w, ws.settings, 1));
});
test("approval records immutable report, decision, version and playbook lineage", () => {
  const ws = ready(),
    out = reviewWorkspace(
      ws,
      "CLU-001",
      "approve",
      "Reviewer",
      "Looks good",
      "2026-12-26",
    );
  assert.equal(out.versions[0].evaluation.id, "EVAL-001");
  assert.equal(out.playbook[0].evaluationId, "EVAL-001");
  assert.equal(out.decisions[0].action, "approve");
  assert.equal(ws.versions.length, 0);
  assert.throws(() => reviewWorkspace(out, "CLU-001", "approve", "Reviewer"));
});
test("approval requires current draft, all gates, identity and current baseline", () => {
  let ws = ready();
  ws.works["CLU-001"].draft += " ";
  assert.equal(canApprove(ws.works["CLU-001"]), false);
  ws = ready();
  ws.works["CLU-001"].evaluation.gates.redaction = false;
  assert.throws(() => reviewWorkspace(ws, "CLU-001", "approve", "Reviewer"));
  ws = ready();
  assert.throws(() => reviewWorkspace(ws, "CLU-001", "approve", " "));
  ws.versions.push({ id: "v1.1" });
  assert.throws(() => reviewWorkspace(ws, "CLU-001", "approve", "Reviewer"));
});
test("request changes preserves report and decision without a version write", () => {
  const out = reviewWorkspace(
    ready(),
    "CLU-001",
    "request_changes",
    "Reviewer",
  );
  assert.equal(out.works["CLU-001"].status, "Changes Requested");
  assert.equal(out.evaluations.length, 1);
  assert.equal(out.versions.length, 0);
});
