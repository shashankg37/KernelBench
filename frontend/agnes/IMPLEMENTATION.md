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
- `npm run test:agnes`: 24 checks pass for snapshot totals, date windows,
  trace steps, storage decoding, cluster isolation, report consistency, validation,
  review gates, and version lineage.
- Date windows drive analytics, charts, clusters and trace rows from a 60-day
  illustrative dataset. Current 30-day totals match 2,450 traces and 186 failures.
- Trace trees use category-specific failures, preceding/following context, and
  skipped states; their per-step tokens and durations sum to trace totals.
- Reusable data-state previews, render-error recovery, trace pagination, and version
  sorting are implemented. Partial-data preview disables evaluation and review.
- Fixture replay supports edited drafts and newly approved baselines. Unchanged
  corrections and protected-case regressions fail their acceptance gates.
- Connected mode uses `/layer-b` API routes and the `layer_B.web` same-origin
  launcher. All nine screens can inspect persisted service data; mutating actions
  use the existing Layer B services and approval gates. Demo state stays separate.
- `python -m pytest layer_B/tests -q` in its environment: 23 tests pass, including
  the connected API journey and a mocked partial Langfuse score-write retry.
- Cluster work is isolated; evaluations and decisions are archived with IDs.
  Versions link to their original reports and structured Playbook records.
- Line-level configuration diffs, version selectors, sortable cluster headings,
  storage errors, and dialog keyboard/focus handling are implemented. These UI
  interactions still need rendered verification.
- Existing bridge checks: 4 passed, 1 optional real-backend contract test skipped.
  The checks cover the AGNES entry route and preserve existing workbench routes.
- Connected agent/date scoping and global record search have model-level tests.
- Snapshot UUID/timestamp preservation and payload redaction have a regression test.
- Demo diagnoses now describe category-specific causes; activities resolve the
  referenced evaluation or version instead of the currently selected record.
- Browser verification was denied by the browser origin approval gate. No rendered
  appearance, click flow, reload persistence, or responsive behavior is yet verified.

## Requirement-level audit

See [REQUIREMENTS.md](REQUIREMENTS.md) for the complete source/evidence matrix,
including explicit limitations for connected mode and blocked browser checks.
Seed comparisons now include bars and range statistics; connected deterministic
checks include pass/fail counts and explicit service gates. All reviewer decisions
require confirmation. Superseded proposals and approved optimization evidence are
retained rather than replaced by the current cluster draft.

## Remaining before specification completion

- Complete an authorized rendered UI audit of all nine screens and the full
  failure → diagnosis → draft → replay → review → version journey.
- Verify the new shared agent detail view and sortable version/cluster tables.
  The view now includes model/runtime labels, creation/activity timestamps,
  configuration sections, tool-call distribution, performance, and history.
- Verify the shared loading/error/empty/success/partial preview states and
  implemented storage error handling in a browser.
- Verify implemented review gates and dialog focus handling in the rendered app.
- Verify archived report navigation and arbitrary version comparison in the browser.
- Verify the connected UI against the real Layer B ASGI service, including empty
  workspaces, model/provider errors, immutable revision edits, historical reports,
  and partial Langfuse write-back. External credentials are not required for the
  deterministic local journey, but a configured provider is required for live calls.
- Rendered appearance and interaction verification remain blocked. The user
  allowed an attempt, but the saved origin policy still denied localhost access;
  the user then requested leaving browser verification blocked. Do not retry
  through alternate browser surfaces or tools.

The full user goal is not complete. Code/model/API evidence is recorded, but
rendered acceptance checks remain blocked by the saved origin permission and the
user's request to leave browser verification blocked.
