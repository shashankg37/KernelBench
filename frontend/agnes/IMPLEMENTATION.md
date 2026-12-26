# AGNES requirement audit

Source: user-provided AGNES product specification (pasted-text-1.txt).

## Implemented foundation

- Nine hash-routed screens with a persistent shared navigation, global search,
  activity notifications, and responsive layout.
- Explicit demo labeling throughout; browser-local settings, draft, review,
  version, and activity persistence.
- Overview KPIs, illustrative execution/latency charts, failure distribution,
  prioritized clusters and activity links.
- Agent configuration inspection, performance summary, and version history.
- Trace search, status/category filtering, latency/cost sorting, expandable step
  details, redacted sample inputs, raw trace view and cluster links.
- Diagnosis/proposal journey; editable baseline/proposal JSON panels; demo replay
  stages; separate failing/passing metrics, deterministic checks and judge scores.
- Explicit human approval dialog, reviewer identity, revision/rejection actions,
  local approved version and Playbook display. No actual external write-back.
- Integration availability and simulated connection actions; evaluation, privacy,
  approval and platform settings.

## Verification evidence

- `npm run build:agnes` succeeds.
- Browser verification was denied by the browser origin approval gate. No rendered
  appearance, click flow, reload persistence, or responsive behavior is yet verified.

## Remaining before specification completion

- Complete an authorized rendered UI audit of all nine screens and the full
  failure → diagnosis → draft → replay → review → version journey.
- Make date ranges change the actual displayed dataset instead of just the label.
- Add sortable cluster/agent/version tables and richer agent details.
- Scope diagnosis and patch state to the selected cluster instead of shared demo
  state; preserve immutable optimization/evaluation IDs and historical reports.
- Add true line-level added/removed/modified highlighting in the configuration diff.
- Match trace step details and failure position to each error category; provide
  preceding/following context instead of the same failure step for all examples.
- Make seed-specific illustrative values, their statistics, deterministic counts,
  and aggregate comparisons internally consistent; validate all replay settings.
- Add reusable loading, error, empty, success and partial states across every major
  screen; handle storage quota or unavailable storage gracefully.
- Improve review lifecycle gates and keyboard/focus handling for confirmation.
- Persist a structured Playbook entry and decision history rather than derive text
  from the existence of approved versions.
- Select and compare arbitrary versions; link versions to immutable evaluations.
- Decide and implement connected Layer B mode for real diagnosis/evaluation and
  Langfuse write-back, while preserving an independent demonstrable mock mode.
- Test existing frontend bridge behavior after adding the `/agnes/` static route.

The full user goal remains active. This is a prototype foundation, not evidence
that every specification requirement has been completed.
