# Requirement-to-evidence audit

Source: the user's AGNES product specification in `pasted-text-1.txt`.
Scope remains the complete nine-screen observability and trace-to-fix application,
including the sample data and all named interaction and review requirements.

This table maps requirements to current implementation. **Source presence and
model/API tests are not proof of rendered UI behavior.** Every row involving
appearance, user interaction, responsiveness, focus, or navigation still requires
the blocked browser walkthrough. No row is a claim that the full goal is complete.

| Requirement | Current implementation / evidence | Verification limitation |
| --- | --- | --- |
| Nine persistent navigation destinations and consistent shared UI | `main.jsx`, `AgentDetails.jsx`, shared CSS; build succeeds | All nine rendered screens and transitions unverified |
| Overview title, agent/date selection, source status, sync time, refresh | Demo toolbar and connected source controls; actual date-window model checks | Control interactions and displayed values unverified in browser |
| Six KPIs with prior-period comparison, percentage change, trends, filtered-view links | Demo KPI grid from `analytics.js`; snapshot and disjoint-window tests | Layout, sparklines and click targets unverified; connected mode uses recorded totals without a fabricated prior-period comparison |
| Execution success/failure/slow chart and time filtering | Demo bucket model and chart; bucket totals tested | Chart readability and tooltips unverified |
| Switchable latency/cost chart | Demo chart metric state and trace-derived averages | Switching and chart scaling unverified |
| Failure distribution including four named categories | 30-day model tests prove 45/32/21/15 categorized failures, with 73 other failures | Visual distribution unverified |
| Recent clusters: category, frequency, affected step, cost, last occurrence, diagnosis and investigation | `clusterTable` plus derived date-scoped metadata | Sorting, row readability and investigation links unverified |
| Recent activity links and notifications | Activity target model checks cover reports, versions, current and superseded proposals; notices include replay acceptance failures | Notification presentation and all lifecycle transitions unverified |
| Agent listing and detail metadata, framework, model/runtime, connection/activity, version | Shared `AgentDetails.jsx`; timestamps retained by API | Cards, actual status display and model labels unverified |
| Configuration inspection: prompt, tool definitions/descriptions, retries, execution limits | Shared normalized configuration model; tests for demo/service field differences | Disclosure interactions and text overflow unverified |
| Agent executions, successes/failures, latency/cost, tool distribution, history and links | `agent-profile.js` derives totals from traces and executed tool calls; model tests | Agent actions, history sorting and distribution rendering unverified |
| Trace list: ID, agent, status, start time, latency, tokens, cost, error | Demo table and connected persisted trace view | Column layout and selection unverified; connected list uses a simpler table with totals in details |
| Trace filters: successful/failed/slow, agent/date, category, search and sorting | Demo filters and actual trace-window model; connected agent/date/status and global record search | All combined filters unverified in UI |
| Metadata, expandable hierarchical execution steps, inputs/outputs/errors and per-step metrics | Demo category-specific `traceSteps`; token/duration sum tests; connected raw persisted steps | Expansion, hierarchy and failure context appearance unverified |
| Highlight failed, preceding and following steps; copy/raw/related-cluster actions | Demo step states and actions; payload redaction tests | Clipboard, raw view and context navigation unverified |
| Redacted trace fields and privacy tests | Existing Layer B redactor plus metadata-preservation regression | Browser display of redacted values unverified |
| Failure counts, clusters, undiagnosed/proposed-fix counts and impact rank | Demo work state and frequency × cumulative cost; connected scoped-cluster tests | Headers, rank ordering and selected-cluster transitions unverified |
| Cluster summary, representatives, common patterns, root cause/component/fault/evidence/confidence/correction | Four category-specific demo diagnoses; connected service diagnoses and trace links | Visual separation of observations from generated conclusions unverified |
| Proposed fix category, target, modification, reason, expected improvement and workspace handoff | Demo `diagnosis.js`, cluster-specific proposal fixtures; connected proposal service | Handoff and preloaded context unverified |
| Workspace IDs, agent/cluster, baseline/proposed version, status and diagnosis | Demo and connected workspace headers and lifecycle state | Header consistency and lifecycle display unverified |
| Prompt/tool-description/retry editing, side-by-side baseline, line diff, revert/save/regenerate | `ConfigDiff.jsx`; demo draft snapshots and connected immutable revisions | Editor ergonomics, colors, keyboard use and all actions unverified |
| Failing-case IDs/count, protected passing count/expectation, seeds, baseline/patched cap | Demo replay panels; connected service-owned datasets and case-count report | Replay settings and protected-case messaging unverified in UI |
| Six-stage replay progress | Demo staged pipeline; connected mode reports pending service work without inventing completed stages | Stage timing, state changes and completion navigation unverified |
| Evaluation ID, versions, status, cases/seeds, improvement and regression summary | Demo immutable reports; connected archive plus API journey tests | Correct archived report selection and header rendering unverified |
| Separate failing/sealed comparisons for all five metrics, absolute and percentage differences | Demo comparisons; connected report formatting tests preserve %, percentage points, cost and latency units | Comparison clarity unverified |
| Multi-seed values, visual comparison, mean/std/min/max | `SeedComparison.jsx`, `report-data.js`; statistics tests; Layer B summary includes ranges | Bar readability and table/stat consistency unverified visually |
| Independent deterministic checks with pass/fail counts, percentages and baseline/proposed results | Layer B per-seed counts, count-conservation tests; aggregate helper tests; historical missing counts labeled unavailable | Counts table rendering unverified |
| Secondary judge relevance/completeness/instruction scores, separate from deterministic checks | Separate judge section; local judge API tests; provider errors remain labeled | Judge presentation and unavailable-state behavior unverified |
| Four acceptance gates and approval explanations | Explicit service gates plus fixture gates; improvement/regression/stale-baseline/identity tests | Failed-gate explanations and disabled approval affordances unverified |
| Complete review diff/evidence, approve/request-changes/reject, reviewer comment and confirmation | Demo accessible dialog for each decision; connected native confirmation before writes | Confirmation content, Escape/Tab/focus return and cancel behavior unverified |
| Approved version, scores, Playbook, Langfuse write-back and completion state | Local demo simulation explicitly labeled; API journey proves local artifacts; mocked partial write-back retry avoids duplicate prompt creation | Real external provider credentials were not supplied or exercised; browser completion state unverified |
| Version number/date/previous/change/category/evaluation/reviewer/status, arbitrary comparison and original optimization/report links | Version model, structured Playbook, retained-report and superseded-proposal tests | Comparison selectors and exact historical navigation unverified in UI |
| Langfuse and optional unavailable LangSmith/Traceport, capabilities, state, sync/config, connect/disconnect/test | Demo cards simulate connection controls; connected mode reports server configuration and write-back state accurately | Simulated buttons unverified; real credentials remain server-configured rather than collected in browser |
| Evaluation, privacy/redaction, human approval/write-back, default agent config and platform settings | Demo settings and service-runtime settings; validation tests protect seeds/caps; enforcement remains visible | Settings interaction/persistence unverified; fixed server-enforced policies are inspection-only |
| Active/inactive/disconnected/failure statuses and optimization lifecycle | Agent metrics, demo source states and lifecycle labels; connected error/status notices | Status styling and transitions unverified |
| Search across traces, agents, clusters, optimization IDs and versions | Demo current/archive search; connected record-search and target tests | Search menu focus, selection and cross-screen routing unverified |
| Loading/empty/error/success/partial states on major screens, retry/recovery | Shared demo preview states, render boundary, storage error handling and connected fetch states | Every state requires rendered testing; partial preview must keep review disabled |
| Full 18-step connected journey; no automatic approval; no need for backend implementation knowledge | Demo offers a self-contained workflow; connected API integration test covers diagnose/propose/evaluate/approve/version/Playbook/score-write retry | Full browser journey remains unverified |
| Realistic mock data and explicit distinction from live measurements | Sample totals/category tests; demo banners; fixture report labels; connected deterministic/synthetic-timing labels | Visual prominence and wording placement unverified |
| Desktop-first responsive layouts and readable technical hierarchy | Shared breakpoints and tables/editors/charts in CSS | Desktop and narrow-window rendering are blocked and cannot be certified |
| Commit after every few changes | Incremental Git commits in this task; current worktree can be checked with `git status --short` | No remote push requested |

## Current checks

- `npm run test:agnes`: 24 frontend model/report checks passed.
- `npm run build:agnes`: passed after the final code changes.
- Layer B suite: 23 tests passed, including the API journey, partial provider retry,
  dataset count/gate consistency and metadata-safe redaction.
- Existing frontend bridge suite: 4 checks passed; its optional separate real
  KernelBench backend contract check was skipped. The AGNES/Layer B journey has its
  own passing integration test; that is not a substitute for the skipped test.

## Blocked completion evidence

Browser access to localhost was denied by a saved origin permission even after
the user authorized a verification attempt. The user then explicitly requested
leaving browser verification blocked. This condition has persisted across goal
turns. No alternate browser or rendering tool may be used to bypass it.

The next required evidence is the nine-screen browser walkthrough, both source
modes, review/cancel/confirmation behavior, reload persistence, data-state previews,
and desktop/narrow layouts. Source maps and passing model/API checks do not prove
those requirements. The full goal therefore remains unproven and must not be
marked complete.
