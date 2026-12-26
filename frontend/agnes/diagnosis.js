const diagnoses = {
  "CLU-001": {
    root: "Ambiguous tool routing",
    component: "Tool description",
    fault: "Wrong tool selection",
    reason:
      "The description does not identify the knowledge-base tool as the route for support policy questions.",
    correction:
      "Describe the knowledge base and explicitly route policy questions to it.",
    patch: "Tool description modification",
  },
  "CLU-002": {
    root: "Missing argument guidance",
    component: "Tool description",
    fault: "Invalid arguments",
    reason:
      "The tool description omits the nonempty query string expected by its schema.",
    correction:
      "Document the required query field and require a nonempty string.",
    patch: "Tool description modification",
  },
  "CLU-003": {
    root: "Excessive retry budget",
    component: "Retry policy",
    fault: "Excessive retry loop",
    reason:
      "The retry budget allows repeated failing calls to consume the execution limit.",
    correction: "Reduce retries to two while preserving the execution limit.",
    patch: "Retry rule modification",
  },
  "CLU-004": {
    root: "Incomplete answer instructions",
    component: "System prompt",
    fault: "Missing prompt instruction",
    reason:
      "The prompt does not require policy, eligibility, and next-step fields in support answers.",
    correction:
      "Add explicit required answer fields and prohibit invented policies.",
    patch: "System prompt modification",
  },
};
export const diagnosisFor = (id) => diagnoses[id];
export function activityTarget(text, workspace) {
  const evaluation = workspace.evaluations.find((e) => text.includes(e.id));
  if (evaluation)
    return {
      page: "Evaluations",
      evaluationId: evaluation.id,
      clusterId: evaluation.clusterId,
    };
  const version = [...workspace.versions]
    .reverse()
    .find((v) => text.includes(v.id) || text.includes(v.optimizationId));
  if (version && /approv|version/i.test(text))
    return { page: "Version History", versionId: version.id };
  const proposal = [...(workspace.proposals || [])]
    .reverse()
    .find((p) => text.includes(p.optimizationId));
  if (proposal)
    return {
      page: "Optimization Workspace",
      clusterId: proposal.clusterId,
      ...(workspace.works[proposal.clusterId].id === proposal.optimizationId
        ? {}
        : { optimizationId: proposal.optimizationId }),
    };
  const work = Object.values(workspace.works).find(
    (w) => text.includes(w.id) || text.includes(w.clusterId),
  );
  return {
    page: /patch|proposal/i.test(text)
      ? "Optimization Workspace"
      : "Failure Analysis",
    clusterId: work?.clusterId,
  };
}
