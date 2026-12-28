# Manual generation through Harness

The workbench Generate action retains `POST /runs/{id}/generate` and now starts
the installed `kernelbench.optimization@0.1.0` Harness loop in generation-only
mode. Evaluation and human approval remain separate manual actions. The
confirmed copilot loop is preserved.

## Real CLI/model verification

Executed on WSL with the installed Harness runtime:

```bash
python scripts/check-manual-harness.py --env-file .env
```

The script creates a temporary database, workspace and private Harness profile,
installs the current plugin, configures a temporary model account through the
Harness API, and starts the real backend HTTP service. It registers a temporary
user, creates a manual run, and calls the same generation endpoint as the UI.
The backend has no configured GPU worker. The temporary profile and database
are removed afterward; the shared account/profile are unchanged.

Observed successful exit (code 0):

```json
{"real_harness_generation":true,"candidates":3,"model_calls":1,"gates_passed":3,"gpu_evaluations":0,"approvals":0}
```

This verifies generation and source gates, not GPU correctness or performance.

## Automated verification

- Full backend suite: 60 passed, 1 skipped (PostgreSQL test requires its configured service).
- Plugin TypeScript build and suite: 8 passed, including manual retry/audit,
  generation-only boundaries, and the existing confirmed copilot loop.
- Frontend bridge suite: 6 passed in WSL. On Windows, API assertions passed but
  temporary SQLite cleanup encountered a file lock; the WSL run completed cleanly.
- Frontend production build: `node frontend/build.mjs --kernelbench-only` succeeded.
- Subprocess tests verify manual and copilot input formats, credential filtering,
  and private handling of failed CLI diagnostics.

The UI uses `harness_generation` readiness. Refresh the installed optimization
plugin and restart the backend when activating the updated checkout; Harness
loads its profile's registered plugin location, not an arbitrary workspace copy.
