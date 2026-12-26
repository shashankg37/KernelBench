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
  startProposal,
  rememberProposal,
} from "./workflow.js";
import { retainedOptimization } from "./report-data.js";
import { activityTarget } from "./diagnosis.js";

test("superseded draft proposals retain their own snapshot and activity target", () => {
  let ws = createWorkspace();
  ws.works["CLU-001"].diagnosis = true;
  const first = startProposal(ws, "CLU-001");
  ws.works["CLU-001"] = first;
  ws = rememberProposal(ws, first);
  const second = startProposal(ws, "CLU-001");
  ws.works["CLU-001"] = second;
  ws = rememberProposal(ws, second);
  assert.notEqual(first.id, second.id);
  assert.equal(retainedOptimization(ws, first.id).draft, first.draft);
  assert.equal(
    activityTarget("Configuration patch proposed · " + first.id, ws)
      .optimizationId,
    first.id,
  );
});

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
test("custom drafts can use fixture simulation only after diagnosis", () => {
  const ws = createWorkspace(),
    w = ws.works["CLU-001"];
  assert.throws(() => makeEvaluation(w, ws.settings, 1));
  w.diagnosis = true;
  w.draft = suppliedDraft + " ";
  assert.equal(makeEvaluation(w, ws.settings, 1).gates.improvement, true);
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

test("new proposals rebase on the approved version and retain historical baselines", () => {
  let ws = createWorkspace();
  ws.works["CLU-001"].diagnosis = true;
  ws.works["CLU-001"] = startProposal(ws, "CLU-001");
  ws.works["CLU-001"].evaluation = makeEvaluation(
    ws.works["CLU-001"],
    ws.settings,
    1,
  );
  ws.works["CLU-001"].status = "Awaiting Approval";
  ws = reviewWorkspace(ws, "CLU-001", "approve", "Reviewer");
  ws.works["CLU-003"].diagnosis = true;
  ws.works["CLU-003"] = startProposal(ws, "CLU-003");
  assert.equal(ws.works["CLU-003"].baselineVersion, "v1.1");
  const report = makeEvaluation(ws.works["CLU-003"], ws.settings, 2);
  assert.equal(report.gates.improvement, true);
  ws.works["CLU-003"].evaluation = report;
  ws.works["CLU-003"].status = "Awaiting Approval";
  ws = reviewWorkspace(ws, "CLU-003", "approve", "Reviewer");
  assert.equal(ws.versions[1].previous, "v1.1");
  assert.equal(ws.versions[0].config.retry_policy.max_retries, 5);
  assert.equal(ws.versions[1].config.retry_policy.max_retries, 2);
});
test("unchanged and regressing edits fail their acceptance gates", () => {
  const ws = createWorkspace(),
    w = ws.works["CLU-004"];
  w.diagnosis = true;
  w.draft = JSON.stringify(w.baselineConfig);
  assert.equal(makeEvaluation(w, ws.settings, 1).gates.improvement, false);
  const cfg = JSON.parse(suppliedDraft);
  cfg.execution_limit = 1;
  w.draft = JSON.stringify(cfg);
  assert.equal(makeEvaluation(w, ws.settings, 2).gates.noRegression, false);
});
test('overall fixture pass rates cannot exceed any individual deterministic check rate',()=>{
 for(const id of ['CLU-001','CLU-002','CLU-003','CLU-004']){
  const ws=createWorkspace();ws.works[id].diagnosis=true;
  const work=startProposal(ws,id),report=makeEvaluation(work,ws.settings,1);
  for(const check of report.checks){
   assert.ok(report.failing[0][0]<=check.baseline/check.total*100);
   assert.ok(report.failing[0][1]<=check.patched/check.total*100);
  }
  const config=JSON.parse(work.draft);config.execution_limit=1;work.draft=JSON.stringify(config);
  const limited=makeEvaluation(work,ws.settings,2);
  assert.equal(limited.failing[0][1],0);assert.equal(limited.checks[3].patched,0);
 }
});
