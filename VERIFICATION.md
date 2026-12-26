# Updated application verification

## Layer B theme and analytics follow-up

Applied the shared design to all nine pages, with warm near-black/gold styling
from the supplied UI reference. Added persisted-data execution timelines,
failure bars with investigation links, agent outcome/tool-call charts, and
proposal/version status charts. Replay seed comparison charts use the same theme.

Frontend checks: 29 passed, including UTC grouping, missing dates, unknown
statuses, empty datasets, and reporting records outside the chart window.
Production build passed. Browser checks covered all nine pages at 1440×900 and
390×844, agent/status filters, empty chart states, failure-bar navigation,
keyboard chart readouts, chart data tables, tile hover highlighting, and an
archived evaluation. No page-level horizontal overflow or console errors were
observed. Tables scroll within their sections on narrow screens.

The runtime still uses the isolated local test data described below; no external
provider or GPU execution was added by this visual update.

Verified the updated checkout at commit `7a7325a` using the running services on
ports 4174 (frontend), 8765 (KernelBench API), and 4175 (Layer B).

## Automated results

- Frontend: 26 tests passed.
- KernelBench backend: 24 tests passed.
- Layer B: 23 tests passed.
- Frontend/API bridge: 5 tests passed, 1 optional test skipped.

Total: 78 passed, 1 skipped. Dependency deprecation warnings remain.

## Browser checks

- KernelBench: landing links, email authentication, all eight workbench screens,
  persisted dashboard counts, run search with no matches, clearing filters,
  opening the existing run, unavailable generation state, and recorded ledger replay.
- Layer B: all nine screens, persisted traces and clusters, agent configuration
  and history, proposal/evaluation archives, reviewer decisions and Playbook,
  integration availability, and replay settings rendered successfully.
- Fresh local workflow: investigated `missing_fields`, generated a diagnosis,
  proposed a configuration correction, and ran replay across seeds 101/202/303.
  The failing case changed from 0% to 100% passing; both sealed cases stayed at
  100%. These are deterministic test-agent results, not production performance.
- Approval stayed disabled without a reviewer. Entering a reviewer enabled it;
  confirming approval created version `f02d32de-5460-4bfb-9235-1e999b02c64b`, a
  reviewer decision, and a Playbook entry. The version survived a browser reload.
- No browser console errors were captured during this pass.

## Limits

GPU execution, measured speedup, hosted Agnes generation/judging, OAuth sign-in,
and external Langfuse/LangSmith synchronization were not verified end to end.
The local services lack the required configured providers or worker. Layer B
used LocalIntelligence and an isolated database containing test-agent traces;
its write-back status was local. This report does not claim every external
integration passed. Previous local browser checks covered run creation, draft
revision edits, request-changes/rejection, copy trace ID, and mobile layout;
those actions were not repeated in this pass.
