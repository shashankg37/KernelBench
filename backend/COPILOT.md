# Workbench AI copilot backend

The workbench copilot proposes an editable plan, then starts the existing
`kernelbench.optimization@0.1.0` Agnes Harness workflow. This implementation is
backend only. It does not change Layer B or add a frontend.

Agnes 3.0 Flash's [official API documentation](https://www.agnes-ai.com/en/docs/agnes-30-flash)
documents function calling (`tools`, `tool_choice`) and streaming (`stream`).
Planning uses a constrained `build_plan` function call. Live execution updates
use server-sent ledger snapshots, independently of model token streaming.

## Configuration

Use the existing backend configuration: `AGNES_API_KEY`, `AGNES_API_BASE_URL`,
and the configured Colab or Modal execution backend. Keys are used only on the
backend. GPU selection comes from `KERNELBENCH_MODAL_GPU` for Modal and is T4
for Colab; it cannot be changed through a prompt or plan edit.

The backend must run where the installed Harness CLI, trusted optimization
plugin and Flash model account are available (Linux/WSL for the current setup).
`AGNES_HARNESS_ROOT` defaults to `~/src/agnes-harness`;
`KERNELBENCH_HARNESS_WORKSPACE` defaults to `~/workspaces/kernelbench-demo`.
The default launcher resolves the checkout's Node version through mise.
Alternatively set `KERNELBENCH_HARNESS_COMMAND` to a JSON argument array, such
as `["/path/to/node", "/path/to/agnes-harness/agnes.mjs"]`. No shell command
string is accepted. `KERNELBENCH_HARNESS_TIMEOUT` defaults to 1200 seconds.
Set `AGNES_GENERATOR_SELECTOR` to the installed Flash account route. A missing
runtime fails confirmation with 503 before creating a run; no direct-generator
fallback exists.

Without an Agnes key, a clearly labeled offline preset can build the default
plan for an optimization request. It does not interpret arbitrary language.
Editor code defaults to RMSNorm with three shapes, fp32, explicit tolerances,
one round and a 180-second GPU allocation. `SHAPES` and `DTYPE` literal constants
in editor code can supply metadata. Parsing uses AST inspection only.

## API

All routes inherit the existing backend authentication and origin checks.
Paths below are direct backend paths; the existing same-origin bridge prefixes
them with `/api`.

| Endpoint | Behavior |
| --- | --- |
| `GET /copilot/capabilities` | Pinned GPU, limits, model mode and available tools |
| `POST /copilot/plans` | Read editor source and propose a plan without spending GPU time |
| `GET /copilot/sessions/{session_id}` | Current plan plus full request and revision history |
| `POST /copilot/sessions/{session_id}/decision` | Edit, reject or explicitly confirm the saved revision |
| `GET /copilot/runs/{run_id}/status` | Run, ledger-derived explanation, completion flag and queued candidate |
| `GET /copilot/runs/{run_id}/stream` | SSE snapshots for a terminal/feed; reconnect returns the latest full snapshot |
| `GET /copilot/runs/{run_id}/ledger/{event_id}` | Read an attempt/event from that run only |
| `GET /copilot/runs/{run_id}/diff/{candidate_id}` | Original and candidate source for a side-by-side diff |
| `GET /copilot/review-queue` | Queued verified improvements awaiting a human decision |

For example, send this to `POST /copilot/plans` (omit `reference_code` to use the
RMSNorm preset):

```json
{
  "message": "Optimize this operator. Check three shapes before benchmarking.",
  "reference_code": "import torch\n\ndef reference(x):\n    return x * torch.rsqrt(x.square().mean(dim=-1, keepdim=True) + 1e-6)\n"
}
```

The response includes `session_id` and `plan`, containing `revision`, `gpu`,
`spec`, `steps`, and `mode`. No run exists yet. To save edits, send:

```json
{
  "revision": 1,
  "decision": "edit",
  "settings": {
    "shapes": [{"shape": [1, 128]}, {"shape": [8, 1024]}, {"shape": [3, 513]}],
    "dtype": "fp32",
    "rtol": 0.00001,
    "atol": 0.00001,
    "iteration_budget": 1,
    "gpu_time_budget_seconds": 180
  }
}
```

An edit appends a new revision; omitted settings use the schema defaults, so
clients should send the entire editable settings object. Source is frozen in
the plan. Build a new plan after changing editor code. Reject with
`{"revision": 2, "decision": "reject"}`. Confirm a saved revision with:

```json
{"revision": 2, "decision": "confirm", "confirm_gpu_spend": true}
```

Confirmation requires a signed-in human and returns a `run_id`. A background
task launches a private, headless Harness runtime with only that run ID. Stale,
rejected and already-confirmed revisions return 409. Confirmation and run
creation are serialized in a database transaction, including across workers.
Confirmation with unsaved settings is rejected. Human approval continues to
use the existing `/runs/{run_id}/approval` endpoint and is never a model tool.
Approval/rejection/revision decisions always require a human session, including
when ordinary authentication is disabled for local development. The reviewer
identity comes from that session, not the request's `reviewer` field.

Harness loads the saved RunSpec verbatim and atomically claims that run. It
skips initial replanning and run creation, then uses its existing generation,
verification, optional Sys1 ranking, evidence-based refinement and stopping
logic. Its recorded `run.finished.best_candidate_id` is the review recommendation;
the copilot checks that candidate's complete ledger evidence and queues it.

The backend supplies a short-lived, run-scoped workflow JWT through the child
process environment. Its audience differs from human sessions, and it cannot
approve kernels, call authentication routes, confirm another plan, create a
replacement run or mutate another run. It is not placed in model input or the
ledger. Headless runtime output is kept private; measured facts come from the
backend ledger. A preexisting interactive Harness daemon is not used for this
handoff.

For standalone Harness launches, sign in as a human and call
`POST /auth/workflow-token`, then give only the returned workflow token to
Harness as `KERNELBENCH_API_TOKEN`. The updated `scripts/serve-harness-local.py`
does this exchange automatically. Restart older launchers/sessions after
updating: existing Harness sessions retain their pinned plugin generation.

## Execution and limits

- Plans allow at most three rounds and 300 seconds of total GPU allocation.
  Each round generates exactly three candidates through the Harness generator.
  The Harness loop can finish early when it finds a verified improvement.
- The total cap is divided into fixed per-candidate timeout reservations. Failed
  attempts consume their reservation; unused reservations are not recycled.
  Both Colab execution and Modal sandbox timeouts receive the allocated cap.
  This is a GPU execution/allocation limit, not a monetary billing guarantee or
  a limit on provider provisioning, network or model request time.
- Mutations of copilot runs require the matching run-scoped workflow token.
  Backend transactions enforce one Harness claim, at most three candidates per
  confirmed round, and one GPU reservation per candidate. Concurrent attempts
  cannot bypass those limits. A generic workflow token or human session cannot
  execute extra candidates on a managed run.
- Only candidates passing the gate, all confirmed shapes, verification and
  median speedup above one can enter the review queue. Scores come from ledger
  measurements. Queueing does not approve or promote anything.
- The existing verifier checks each shape before timing that shape. It does
  not first complete verification of every shape and then start all timing.
  The copilot preserves that pipeline and states its ordering in the plan.
- Model-proposed settings are validated by the server. Tool names are checked;
  no generic execution, approval, promotion or verifier-edit dispatcher exists.
- Requests, parsed metadata, accepted model settings, plan revisions, rejection,
  confirmation, pipeline actions, status/ledger/diff reads and queueing are stored
  as append-only ledger events. Planning sessions are excluded from run lists.

This first version supports plan-and-run conversations and structured ledger
lookups. General free-text results Q&A, model token streaming, cross-run memory,
alternative GPU suggestions and Sys1 intent routing are intentionally deferred.
The existing optional post-verification Sys1 ranker remains part of Harness.

The dispatch task runs inside the API process. A process crash does not resume a
run automatically; inspect its ledger and explicitly create a new confirmed
plan. A second Harness claim is refused rather than replaying an uncertain
stage. The existing GPU backend timeout still bounds an allocated attempt.
SSE requires a proxy that forwards streaming responses without buffering; a
buffering proxy can use the status endpoint for polling instead.

## Validation

`python -m pytest backend/tests -q` includes copilot integration coverage with
fake model/GPU responses: the complete plan/run/review flow, stale revisions,
rejections, concurrency, budget and tolerance validation, unsupported tools,
ledger-derived failure explanations, diffs and SSE. These tests make no GPU
allocations and do not claim measured kernel performance.

The plugin tests execute the actual workflow stage with controlled model/backend
responses and verify confirmed-plan reuse, refinement, and the absence of any
approval tool. For a real-runtime connection check, run
`PYTHONPATH=backend python scripts/check-copilot-harness.py --env-file .env`.
This uses the installed Harness and real model account, with a temporary backend
whose GPU worker is deliberately unconfigured. It verifies the real claim,
generation and evaluation handoff without allocating GPUs or changing production
data. A `not_configured` evaluation is expected in this check.
