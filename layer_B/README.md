# AGNES Layer B

## Real RAG baseline benchmarks

Layer B can run an existing RAG agent over HTTP, preserve its answers and retrieved
contexts, export measured execution traces to Langfuse, and score a versioned
benchmark using Ragas. This path uses the existing `Agent`, `ConfigVersion`,
`Trace`, `Evaluation`, `EvaluationResult` and lineage store. Demo replay and
approval routes continue to work separately. Automatic diagnosis, patch generation
and activation for RAG agents are not implemented yet.

Install `layer_B/requirements.txt`. Ragas is pinned to 0.4.4; LangGraph 1.x is used
to satisfy its current LangChain integration. Configure the service environment:

```powershell
$env:LAYER_B_DB = 'layer_B/data/rag.sqlite3'
$env:LAYER_B_RAG_ENDPOINTS = '{"support":{"url":"http://127.0.0.1:9000/run","api_key_env":"SUPPORT_AGENT_KEY","timeout":60}}'
$env:SUPPORT_AGENT_KEY = '<endpoint credential>'
$env:LAYER_B_RAGAS_MODEL = '<your evaluator model ID>'
$env:LAYER_B_RAGAS_API_KEY = '<evaluator credential>'
$env:LAYER_B_RAGAS_BASE_URL = 'https://your-provider.example/v1'
python -m uvicorn layer_B.api:app --host 127.0.0.1 --port 8766
```

Endpoint addresses and credential environment variable names are configured by the
operator; API clients register only an adapter key. Omit `api_key_env` for an endpoint
that needs no bearer credential. No redirects or automatic execution retries are
followed. Agent timeout is bounded to 300 seconds. The evaluator key can fall back
to `AGNES_API_KEY`; its base URL can fall back to `AGNES_API_BASE_URL`, then
`https://apihub.agnes-ai.com/v1`. Its model must be explicitly configured and
support OpenAI-compatible chat completions with JSON response mode. Scoring uses
Ragas's current `metrics.collections` API and `llm_factory`.

Your endpoint must accept this JSON contract:

```json
{
  "question": "What is the return policy?",
  "config": {"system_prompt": "Answer using retrieved evidence.", "top_k": 5, "filters": {}},
  "config_version_id": "<version supplied by Layer B>",
  "trace_id": "<32-character trace ID>"
}
```

Execute retrieval and generation using the supplied configuration, then return:

```json
{
  "config_version_id": "<the version actually used>",
  "response": "Returns are accepted within 30 days.",
  "retrieved_contexts": ["Items may be returned within 30 days of purchase."],
  "tokens": 140,
  "cost": 0.002,
  "steps": []
}
```

`tokens`, `cost` and `steps` are optional. Missing usage is recorded as unknown in
the benchmark report. A mismatched configuration version fails the execution.
The endpoint receives the trace ID in `X-Layer-B-Trace-Id` too. It never receives
reference answers. It may report retrieval/generation/tool steps using the existing
`Step` schema, including latency, inputs, outputs and errors. Optional `started_at`
and `ended_at` must both be timezone-aware ISO timestamps in chronological order.
Timed steps become child observations; untimed steps remain in trace metadata
instead of inventing timestamps. To expose internal bottlenecks, report steps or
instrument the endpoint's own retrieval/generation with the supplied trace ID.

Use the API in this order (also available under `/layer-b` in the workspace host):

1. `POST /rag/agents`:
   `{"agent_id":"support-rag","adapter_key":"support","config":{"system_prompt":"Answer using retrieved evidence.","top_k":5}}`
2. `POST /datasets`:
   `{"name":"support-baseline-v1","cases":[{"question":"What is the return policy?","reference":"Returns are accepted within 30 days."}]}`
3. `POST /rag/agents/support-rag/baseline`:
   `{"dataset_id":"<dataset ID>","metrics":["faithfulness","context_precision","context_recall","factual_correctness"]}`
4. Read `GET /evaluations/{id}`, `GET /evaluations`, `GET /traces/{trace_id}`,
   `GET /datasets/{id}` or `GET /workspace` (`baseline_evaluations` and `agent_runs`).

Datasets are immutable snapshots with unique case identifiers. The baseline pins
the active configuration version before execution. The default metric is
`faithfulness`; the other available metrics require a nonempty reference on every
case. Reports include per-case scores and trace/run IDs, score coverage, actual
HTTP execution latency, execution success rate and known usage. Each case is
persisted before moving to the next. Baseline reports do not confer patch approval
eligibility. Errors produce null scores and explicit failure statuses; successful
rows are aggregated with their scored/total coverage, never counted as proof that
failed cases passed. Ragas evaluator usage is not included in agent usage totals.

Set `LANGFUSE_HOST`, `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` to export
traces through Langfuse's OpenTelemetry endpoint. Recorded execution timestamps,
version, dataset, case and evaluation IDs are retained. Failed exports use the
existing `POST /traces/retry-exports` queue. Trace export failure does not erase
the local benchmark. This implements trace production; a Langfuse project MCP
client for the future bottleneck agent is not included in this milestone.

Inputs/references are redacted when datasets are saved, so the benchmark runs on
those redacted inputs. External outputs and traces are redacted before persistence
and scoring; configuration secrets are rejected. Ragas telemetry defaults off via
`RAGAS_DO_NOT_TRACK=true`. Runs are synchronous and sequential in this first
implementation; use small datasets. Background jobs, cancellation and process-crash
recovery are future work. No baseline benchmark changes the active configuration.

References: [Ragas metric runtime configuration](https://docs.ragas.io/en/v0.4.4/howtos/customizations/run_config/),
[Langfuse OpenTelemetry](https://langfuse.com/docs/opentelemetry/get-started).

An independent, backend-only trace-to-fix loop for a small LangGraph knowledge-base agent. It observes executions, clusters failures, diagnoses them, proposes configuration drafts, verifies them with replay, and records explicit review decisions. No model weights or Layer A files are changed.

## Setup

Use Python 3.11 or newer. From the repository root, create an environment and install the dependencies.

```powershell
python -m venv layer_B/.venv
.\layer_B\.venv\Scripts\python -m pip install -r layer_B/requirements.txt
```

On macOS or Linux, use `layer_B/.venv/bin/python` in place of the Windows interpreter path. The commands below use `python` from an activated environment.

## Run offline

```powershell
python -m layer_B.demo
python -m layer_B.demo --db layer_B/data/demo.sqlite3
python -m pytest layer_B/tests -q
python -m uvicorn layer_B.api:app --host 127.0.0.1 --port 8766
python -m layer_B.mcp_server
```

The demo uses a temporary database by default. `--db` retains history and requires a new file. Its four offline approvals are explicitly simulated for demonstration. Run `python -m layer_B.demo --live --db layer_B/data/live-demo.sqlite3` to use configured integrations and review each approval interactively. Live mode exports synthetic traces and approved versions to the configured Langfuse project. The MCP server uses stdio. FastAPI exposes OpenAPI documentation at `http://127.0.0.1:8766/docs`.

## Configuration

Environment variables are read from the process environment. Layer B does not read or modify the repository's `.env`.

| Variable | Purpose |
| --- | --- |
| `AGNES_API_BASE_URL` | OpenAI-compatible base URL, default `https://apihub.agnes-ai.com/v1` |
| `AGNES_API_KEY` | Enables live Agnes calls when set |
| `AGNES_PLANNER_MODEL` | Diagnosis and optional judge model, default `agnes-3.0-pro` |
| `AGNES_GENERATOR_MODEL` | Patch generation model, default `agnes-3.0-pro` |
| `LANGFUSE_HOST` | Langfuse host, for example `https://cloud.langfuse.com` |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` | Enable Langfuse when both keys and host are set |
| `LAYER_B_DB` | SQLite path; defaults to `layer_B/data/layer_b.sqlite3` relative to the package |
| `LAYER_B_SENSITIVE_FIELDS` | Comma-separated additional field names to redact |

The Agnes client sends chat-completion requests and validates JSON responses. Set the model IDs to the exact routes granted to your account. The public Agnes catalog could not confirm a 3.0 Pro route, so confirm availability with your provider before using the default. The client never silently substitutes another model. Without a key, deterministic local diagnosis and patch generation are used.

Langfuse is used for trace export, remote trace synchronization and approved prompt/score writes when configured. Local SQLite retains the normalized records and lineage. Remote failures leave a pending sync status, and `POST /versions/{id}/sync` retries an approved version. Trace export failures record a local sync event, retried with `POST /traces/retry-exports`. Langfuse reads may lag ingestion. Check credentials and remote availability for live operation. LangSmith and Traceport are not required and have no active connectors. The `TraceConnector` protocol defines the read interface for optional connectors.

## Workflow

1. Register an agent with `POST /agents` and its baseline configuration. Submit normalized traces with `POST /traces`. Use `POST /traces/sync` to import recent Langfuse traces.
2. Inspect `GET /traces`, `GET /clusters` and `GET /clusters/{id}`. Clusters group step and error type, per agent, and rank by frequency times cumulative trace cost.
3. Call `POST /clusters/{id}/diagnose`, then `POST /diagnoses/{id}/patch`.
4. Inspect `GET /patches/{id}`. Editing with `PUT /patches/{id}` creates a new draft revision and invalidates prior verification.
5. Call `POST /patches/{id}/evaluate` with distinct seeds, for example `{"seeds":[11,22,33],"judge":true}`. The deterministic checks and metric summaries are separate from the optional judge.
6. Submit a reviewer decision to `POST /patches/{id}/decide`, for example `{"reviewer":"engineer","action":"approve","comment":"Reviewed"}`. Other actions are `request_changes` and `reject`. Approval requires a current baseline and an eligible evaluation. Inspect `/versions`, `/approvals` and `/playbook` for history.

The CLI offers the same review workflow.

```powershell
python -m layer_B.cli clusters
python -m layer_B.cli diagnose CLUSTER_ID
python -m layer_B.cli propose DIAGNOSIS_ID
python -m layer_B.cli inspect PATCH_ID
python -m layer_B.cli edit PATCH_ID config.json
python -m layer_B.cli evaluate PATCH_ID
python -m layer_B.cli decide PATCH_ID
```

Use `--db PATH` before the command to select a database. CLI decisions prompt for reviewer and action. The API and CLI are intended for a trusted local operator. Do not expose the API to untrusted networks without an appropriate deployment authentication and authorization layer.

## Evaluation and privacy

The deterministic LangGraph runtime selects and validates the knowledge-base search tool. Four independently constructed faulty configurations exercise ambiguous selection, malformed search arguments, repeated searches and an incomplete policy response. Faults are scoped to the corresponding request types so that each scenario has previously passing cases.

Replay owns the sealed passing cases. Diagnosis and patch adapters receive redacted failure evidence and configuration only. Replay exposes aggregate passing metrics, and checks regression per sealed case. The judge receives failing examples only. Acceptance requires improved failing pass rate, no sealed case regression, deterministic reporting and a passing redaction check. Seeded latency is synthetic and reproducible. The local judge is a deterministic demonstration stub.

Redaction recursively handles common personal identifiers, credential patterns and configured field names before model calls and before trace persistence or export. Add domain-specific field names as needed. Avoid submitting secrets in identifiers or free-form configurations.

## MCP tools

The six typed tools are `list_failed_traces`, `get_trace_tree`, `cluster_failures`, `get_prompt_versions`, `write_prompt_version` and `write_scores`. Write tools accept an approved version ID and cannot approve a draft. Prompt and score synchronization is idempotent once completed.

