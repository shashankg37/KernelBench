# AGNES running-app feature test

## Running applications

- Demonstration UI: `http://127.0.0.1:4174/agnes/`
- Connected UI: `http://127.0.0.1:4175/agnes/?source=connected`
- Connected service uses isolated offline database
  `data/agnes-feature-test-4bf3c0f8.sqlite3`, with four synthetic support agents.
  The normal application ledger and external provider credentials were not used.

## Results

| Check | Result |
| --- | --- |
| `npm run test:agnes` | 24 passed |
| `npm run build:agnes` | Passed |
| Layer B `python -m pytest layer_B/tests -q` | 23 passed |
| Backend `python -m pytest backend/tests -q` | 24 passed |
| Existing `python -m unittest discover -s tests -q` | 4 passed; 1 optional real-KernelBench contract check skipped |
| Running Layer B service API exercise | 98 HTTP checks passed |
| Browser screen/click/keyboard/responsive checks | Blocked by saved localhost browser permission |
| Actual external model calls and Langfuse writes | Not exercised; offline mode used |

The running-service check exercised each of wrong tool selection, malformed
arguments, excessive retries, and missing prompt instructions through:

1. Workspace/overview/cluster inspection and representative trace retrieval.
2. Diagnosis and proposal generation using `LocalIntelligence`.
3. Rejection of an execution-cap change.
4. Immutable draft edits, superseded revisions, and request-changes decisions.
5. Duplicate-seed rejection and three-seed replay with secondary local judge.
6. Separate failing/sealed results, case/check counts, and acceptance gates.
7. Synthetic human approval, read-only approved patches, and duplicate-approval rejection.
8. Stored versions, local write-back state, Playbook entries and reviewer history.
9. Rejection of stale-baseline approval, followed by an explicit rejection decision.
10. Local synchronization/export behavior and missing-record errors.

Four approved test versions and twelve reviewer decisions were created only in
the isolated fixture database. No external provider calls occurred. Remote
Langfuse partial-write recovery is covered separately by the existing mocked
integration test.

## Browser limitation

The user requested testing all features, so a new browser attempt was made.
The browser tool again rejected localhost access due to its saved permission or
managed policy. It was not bypassed with another browser, port, renderer, or raw
automation method. API checks do not prove rendered UI behavior. All nine screens,
navigation, dialogs, clipboard, local-storage reloads and responsive layouts still
need authorized browser testing before the entire feature set can be certified.

## Repeating the running-service check

`scripts/test-agnes-running.py --url http://127.0.0.1:4175` requires a fresh isolated
database seeded with the four `support-*` fault fixtures, `LocalIntelligence`, and
no Langfuse connection. It intentionally refuses a database containing approved
patches or a service using external integrations. The completed test database is
retained for inspection; use a new fixture database for another run.
