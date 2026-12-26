import { baseline, proposed, clusters } from "./data.js";
import { diagnosisFor } from "./diagnosis.js";

export const suppliedDraft = JSON.stringify(proposed, null, 2);
export function newWork(clusterId) {
  return {
    id: `OPT-${clusterId.slice(-3)}`,
    clusterId,
    draft: suppliedDraft,
    diagnosis: false,
    evaluation: null,
    status: "Monitoring",
    baselineVersion: "v1.0",
    baselineConfig: structuredClone(baseline),
    proposalRevision: 0,
  };
}
export function createWorkspace() {
  return {
    schema: 2,
    works: Object.fromEntries(clusters.map((c) => [c.id, newWork(c.id)])),
    selectedCluster: clusters[0].id,
    versions: [],
    evaluations: [],
    proposals: [],
    decisions: [],
    playbook: [],
    activities: ["New failure cluster identified · CLU-001"],
    settings: { seeds: "101,202,303", cap: 10, judge: true },
    integration: false,
  };
}
export function loadWorkspace(storage, key) {
  const raw = storage.getItem(key);
  if (!raw) return createWorkspace();
  const value = JSON.parse(raw);
  if (value.schema !== 2)
    throw Error(
      "An earlier demo format was found. Reset the demo to use the new workflow.",
    );
  if (
    !value.works ||
    !Array.isArray(value.versions) ||
    !Array.isArray(value.evaluations) ||
    !Array.isArray(value.decisions) ||
    !Array.isArray(value.playbook) ||
    !clusters.every((c) => value.works[c.id]?.clusterId === c.id)
  )
    throw Error(
      "Saved demonstration data is incomplete. Reset the demo to continue.",
    );
  return value;
}
export function validateSettings(settings) {
  const parts = settings.seeds.split(",").map((s) => s.trim());
  const seeds = parts.map(Number);
  if (
    parts.some((s) => !s || !/^-?\d+$/.test(s)) ||
    seeds.length < 2 ||
    seeds.length > 20 ||
    seeds.some((n) => !Number.isSafeInteger(n)) ||
    new Set(seeds).size !== seeds.length
  )
    throw Error(
      "Choose 2–20 distinct integer seeds. Empty seeds are not allowed.",
    );
  if (!Number.isInteger(settings.cap) || settings.cap < 1 || settings.cap > 100)
    throw Error("Execution limit must be an integer between 1 and 100.");
  return seeds;
}
export function validateDraft(draft) {
  const config = JSON.parse(draft);
  if (
    typeof config.system_prompt !== "string" ||
    !config.system_prompt.trim() ||
    typeof config.tool_description !== "string" ||
    !config.tool_description.trim() ||
    !Number.isInteger(config.retry_policy?.max_retries) ||
    config.retry_policy.max_retries < 0 ||
    !Number.isInteger(config.execution_limit) ||
    config.execution_limit < 1
  )
    throw Error(
      "Provide a prompt, tool description, nonnegative retry count, and positive execution limit.",
    );
  return config;
}
const stats = (values) => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return {
    mean,
    std: Math.sqrt(
      values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length,
    ),
    min: Math.min(...values),
    max: Math.max(...values),
  };
};
export function proposalFor(clusterId, config) {
  const next = structuredClone(config);
  if (clusterId === "CLU-001")
    next.tool_description +=
      " Search the customer support knowledge base for policy questions.";
  if (clusterId === "CLU-002")
    next.tool_description +=
      " Use a nonempty query string matching the tool schema.";
  if (clusterId === "CLU-003") next.retry_policy.max_retries = 2;
  if (clusterId === "CLU-004")
    next.system_prompt +=
      " Include policy, eligibility, and next steps. Never invent a policy.";
  return next;
}
export function startProposal(workspace, clusterId) {
  const work = workspace.works[clusterId];
  if (!work.diagnosis)
    throw Error("Diagnose this cluster before proposing a correction.");
  const baselineVersion = workspace.versions.at(-1)?.id || "v1.0";
  const baselineConfig = structuredClone(
    baselineFor(workspace, baselineVersion),
  );
  const revision = (work.proposalRevision || 0) + 1;
  return {
    ...work,
    id: `OPT-${clusterId.slice(-3)}-${String(revision).padStart(2, "0")}`,
    proposalRevision: revision,
    baselineVersion,
    baselineConfig,
    draft: JSON.stringify(proposalFor(clusterId, baselineConfig), null, 2),
    evaluation: null,
    status: "Patch Proposed",
  };
}
export function rememberProposal(workspace, work) {
  const record = {
    id: work.id + "-draft",
    optimizationId: work.id,
    clusterId: work.clusterId,
    draft: work.draft,
    baselineConfig: structuredClone(work.baselineConfig || baseline),
    baselineVersion: work.baselineVersion,
  };
  return {
    ...workspace,
    proposals: [
      ...(workspace.proposals || []).filter(
        (p) => p.optimizationId !== work.id,
      ),
      record,
    ],
  };
}
function fixtureChecks(config, cap) {
  // Transparent configuration fixtures for the prototype; no agent/model is run.
  return [
    /knowledge base/i.test(config.tool_description),
    /nonempty query string/i.test(config.tool_description),
    ["policy", "eligibility", "next steps"].every((s) =>
      config.system_prompt.toLowerCase().includes(s),
    ),
    config.retry_policy.max_retries <= 2 &&
      Math.min(config.execution_limit, cap) >= 3,
  ];
}
export function makeEvaluation(
  work,
  settings,
  serial,
  now = new Date().toISOString(),
) {
  const config = validateDraft(work.draft);
  const seeds = validateSettings(settings);
  if (!work.diagnosis)
    throw Error("Diagnose this cluster before evaluating a proposal.");
  const original = work.baselineConfig || baseline;
  const baseChecks = fixtureChecks(original, settings.cap),
    patchChecks = fixtureChecks(config, settings.cap);
  const index = { "CLU-001": 0, "CLU-002": 1, "CLU-003": 3, "CLU-004": 2 }[
    work.clusterId
  ];
  const baseFixed = baseChecks[index],
    patchFixed = patchChecks[index];
  const basePossible=Math.min(original.execution_limit,settings.cap)>=3;
  const patchPossible=Math.min(config.execution_limit,settings.cap)>=3;
  const safe = (c) =>
    /support/i.test(c.system_prompt) &&
    Math.min(c.execution_limit, settings.cap) >= 3;
  const passingBefore = safe(original) ? 96 : 72,
    passingAfter = safe(config) ? 96 : 72;
  // Each illustrative failing dataset contains 100 cases. Counts and pass rates
  // below share that denominator; the protected passing dataset has 50 cases.
  const perSeed = seeds.map((seed, i) => ({
    seed,
    baseline: basePossible?(baseFixed ? 90 : 54) + (i % 3):0,
    patched: patchPossible?(patchFixed ? 90 : 54) + (i % 3):0,
  }));
  const base = stats(perSeed.map((s) => s.baseline)),
    patch = stats(perSeed.map((s) => s.patched));
  return {
    id: `EVAL-${String(serial).padStart(3, "0")}`,
    optimizationId: work.id,
    clusterId: work.clusterId,
    baselineVersion: work.baselineVersion,
    baselineConfig: structuredClone(original),
    draft: work.draft,
    createdAt: now,
    seeds,
    judge: settings.judge,
    cap: settings.cap,
    failingCases: 100,
    passingCases: 50,
    perSeed,
    stats: { baseline: base, patched: patch },
    failing: [
      [base.mean, patch.mean, "%"],
      [baseFixed ? 6 : 32, patchFixed ? 6 : 32, "%"],
      [baseFixed ? 4.1 : 7.2, patchFixed ? 4.1 : 7.2, ""],
      [baseFixed ? 0.05 : 0.08, patchFixed ? 0.05 : 0.08, "$"],
      [baseFixed ? 2.8 : 4.5, patchFixed ? 2.8 : 4.5, "s"],
    ],
    passing: [
      [passingBefore, passingAfter, "%"],
      [2, 2, "%"],
      [3.1, 3, ""],
      [0.03, 0.03, "$"],
      [1.9, 1.8, "s"],
    ],
    checks: [
      "Expected tool called",
      "Arguments valid against schema",
      "Required answer fields present",
      "Steps under configured cap",
    ].map((name, i) => ({
      name,
      total: 100 * seeds.length,
      // Failing cases are scoped to this cluster. Unrelated checks pass in
      // these fixtures; otherwise the overall pass rate could exceed a check.
      baseline:(i===3&&!basePossible?0:i!==index?100:baseChecks[i]?[94,94,96,98][i]:[68,70,60,75][i])*seeds.length,
      patched:(i===3&&!patchPossible?0:i!==index?100:patchChecks[i]?[94,94,96,98][i]:[68,70,60,75][i])*seeds.length,
    })),
    gates: {
      improvement: patch.mean > base.mean,
      noRegression: passingAfter >= passingBefore,
      deterministic: true,
      redaction:
        !/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\bsk-[A-Za-z0-9]{12,}/i.test(
          work.draft,
        ),
    },
    demo: true,
    fixtureVersion:2,
    method:
      "Configuration fixture simulation. Scores are illustrative, not measured agent performance.",
  };
}
export function canApprove(work) {
  return (
    work.status === "Awaiting Approval" &&
    work.evaluation?.draft === work.draft &&
    work.evaluation?.baselineVersion === work.baselineVersion &&
    Object.values(work.evaluation?.gates || {}).length === 4 &&
    Object.values(work.evaluation.gates).every(Boolean)
  );
}
export function reviewWorkspace(
  workspace,
  clusterId,
  action,
  reviewer,
  comment = "",
  now = new Date().toISOString(),
) {
  const work = workspace.works[clusterId];
  if (!["approve", "request_changes", "reject"].includes(action))
    throw Error("Unknown reviewer decision.");
  if (!reviewer.trim())
    throw Error("Enter the reviewer name before recording a decision.");
  if (work.status !== "Awaiting Approval")
    throw Error("This patch is not awaiting review.");
  if (action === "approve" && !canApprove(work))
    throw Error("The current patch has no eligible evaluation.");
  const latest = workspace.versions.at(-1)?.id || "v1.0";
  if (action === "approve" && work.baselineVersion !== latest)
    throw Error(
      "A newer version is active. This proposal needs evaluation against that version before approval.",
    );
  const decision = {
    id: `REVIEW-${workspace.decisions.length + 1}`,
    optimizationId: work.id,
    clusterId,
    evaluationId: work.evaluation?.id,
    action,
    reviewer: reviewer.trim(),
    comment,
    time: now,
  };
  const result = {
    ...workspace,
    decisions: [...workspace.decisions, decision],
    works: {
      ...workspace.works,
      [clusterId]: {
        ...work,
        status:
          action === "approve"
            ? "Version Written"
            : action === "reject"
              ? "Rejected"
              : "Changes Requested",
      },
    },
  };
  if (action === "approve") {
    const version = {
      id: `v1.${workspace.versions.length + 1}`,
      previous: latest,
      time: now,
      comment,
      reviewer: reviewer.trim(),
      config: validateDraft(work.draft),
      evaluation: work.evaluation,
      optimizationId: work.id,
      clusterId,
      decisionId: decision.id,
      writeback: "Simulated · not sent",
      patchCategory: diagnosisFor(clusterId).patch,
      changeSummary: diagnosisFor(clusterId).correction,
    };
    result.versions = [...workspace.versions, version];
    result.playbook = [
      ...workspace.playbook,
      {
        id: `RULE-${workspace.playbook.length + 1}`,
        versionId: version.id,
        clusterId,
        optimizationId: work.id,
        evaluationId: work.evaluation.id,
        createdAt: now,
        text: diagnosisFor(clusterId).correction,
        demo: true,
      },
    ];
  }
  return result;
}
export function baselineFor(workspace, versionId) {
  return workspace.versions.find((v) => v.id === versionId)?.config || baseline;
}
