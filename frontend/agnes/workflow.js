import { baseline, proposed, clusters } from "./data.js";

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
  };
}
export function createWorkspace() {
  return {
    schema: 2,
    works: Object.fromEntries(clusters.map((c) => [c.id, newWork(c.id)])),
    selectedCluster: clusters[0].id,
    versions: [],
    evaluations: [],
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
export function makeEvaluation(
  work,
  settings,
  serial,
  now = new Date().toISOString(),
) {
  validateDraft(work.draft);
  const seeds = validateSettings(settings);
  if (
    !work.diagnosis ||
    work.draft !== suppliedDraft ||
    work.baselineVersion !== "v1.0"
  )
    throw Error(
      "The illustrative replay supports only the supplied proposal against v1.0 after diagnosis.",
    );
  if (settings.cap !== 10)
    throw Error(
      "The illustrative report requires an execution limit of 10. Restore it in Settings.",
    );
  // Each illustrative failing dataset contains 100 cases. Counts and pass rates
  // below share that denominator; the protected passing dataset has 50 cases.
  const perSeed = seeds.map((seed, i) => ({
    seed,
    baseline: [54, 55, 56][i % 3],
    patched: [90, 91, 92][i % 3],
  }));
  const base = stats(perSeed.map((s) => s.baseline)),
    patch = stats(perSeed.map((s) => s.patched));
  return {
    id: `EVAL-${String(serial).padStart(3, "0")}`,
    optimizationId: work.id,
    clusterId: work.clusterId,
    baselineVersion: work.baselineVersion,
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
      [32, 6, "%"],
      [7.2, 4.1, ""],
      [0.08, 0.05, "$"],
      [4.5, 2.8, "s"],
    ],
    passing: [
      [96, 96, "%"],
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
      baseline: [68, 70, 60, 75][i] * seeds.length,
      patched: [94, 94, 96, 98][i] * seeds.length,
    })),
    gates: {
      improvement: patch.mean > base.mean,
      noRegression: true,
      deterministic: true,
      redaction: true,
    },
    demo: true,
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
        text: "Require explicit tool routing and answer fields; bound retries.",
        demo: true,
      },
    ];
  }
  return result;
}
export function baselineFor(workspace, versionId) {
  return workspace.versions.find((v) => v.id === versionId)?.config || baseline;
}
