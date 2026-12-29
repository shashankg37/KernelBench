# Live candidate generation

The optimization plugin consumes Harness's public `ctx.model.stream()` on the
configured primary Agnes 3.0 Flash model. It forwards the first text delta
immediately, coalesces subsequent deltas, and bounds each progress packet to
16,384 characters and each attempt to 200,000 characters. No Harness core patch
or direct provider request is needed.

`POST /runs/{run_id}/generation-progress` requires the existing Harness workflow
credential. Manual generation is additionally scoped to its reserved generation
ID. The append-only ledger checks attempt identity, round, sequence, size, and
lifecycle. Progress remains separate from candidate submissions and source gates.
Retries replace the previous attempt's preview rather than combining their code.

`GET /runs/{run_id}/stream` emits current run snapshots over SSE at up to five
updates per second. The same-origin frontend proxy flushes each event. A reconnect
receives the accumulated preview; the frontend polls run snapshots if SSE fails.
The candidate page decodes incomplete JSON strings and appends source to Monaco
without resetting the editor. Draft cards become regular cards after the entire
batch passes validation and candidate source gates have been recorded. Interrupted
drafts remain labeled and cannot be evaluated.

Build the frontend with `npm run build`, restart the backend and frontend proxy,
and refresh the workbench. Deploy the updated optimization plugin with the
Harness worker if using the remote worker image. Existing API generation request
and final response contracts are unchanged; existing runs need no migration.

Verification:

```powershell
node --test frontend/generation-stream.test.js .agh/plugins/optimization/test/generation-stream.test.mjs
.venv/Scripts/python.exe -m pytest backend/tests/test_generation_streaming.py backend/tests/test_frontend_sse_proxy.py -q
$env:PYTHONPATH='.;backend'
.venv/Scripts/python.exe scripts/frontend-qa/candidate-streaming.py
.venv/Scripts/python.exe scripts/frontend-qa/candidate-streaming.py --polling
```

The browser smoke test uses a held synthetic Harness generator with the actual
API, SSE transport, proxy, and Monaco UI. It verifies visible source before the
generation request completes, refresh recovery, and final gated candidates.
It requires Playwright and Microsoft Edge. It makes no paid model or GPU calls.

Production uses ECS task definition `kernelbench-backend:8` and the EC2 host
service `kernelbench-harness.service`. The Vercel rewrite for
`/api/runs/:runId/stream` targets the regional REST API
`agrf7y2qfa` with response transfer mode `STREAM`, reusing VPC link `qxgymg`
and the existing private load balancer. Other API requests retain the existing
HTTP API gateway. The HTTP API buffers responses, so it is unsuitable for SSE.
See [AWS response streaming documentation](https://docs.aws.amazon.com/apigateway/latest/developerguide/response-transfer-mode.html).
