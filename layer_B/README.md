# AGNES Layer B

## Real RAG baseline benchmarks

Layer B can run an existing RAG agent over HTTP, preserve its answers and retrieved
contexts, export measured execution traces to Langfuse, and score a versioned
benchmark using Ragas. This path uses the existing `Agent`, `ConfigVersion`,
`Trace`, `Evaluation`, `EvaluationResult` and lineage store. Demo replay and
approval routes continue to work separately. Trace-backed bottleneck analysis and
strategy generation, configuration candidate patching, comparison and reviewed
local activation are available below.

Install `layer_B/requirements.txt`. Ragas is pinned to 0.4.4; LangGraph 1.x is used
to satisfy its current LangChain integration. Configure the service environment:

```powershell
$env:LAYER_B_DATABASE_URL = 'postgresql://localhost/layer_b'
$env:LAYER_B_RAG_ENDPOINTS = '{"support":{"url":"http://127.0.0.1:9000/run","api_key_env":"SUPPORT_AGENT_KEY","timeout":60}}'
$env:SUPPORT_AGENT_KEY = '<endpoint credential>'
$env:RAGAS_MODEL = '<your evaluator model ID>'
$env:RAGAS_API_KEY = '<evaluator credential>'
$env:RAGAS_BASE_URL = 'https://your-provider.example/v1'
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
the active configuration version before execution. The default metric is `faithfulness`, using an evaluator model such as Agnes.
Model-free `string_presence` also requires a reference. Legacy model-based metrics
remain explicitly selectable; only `faithfulness` can run without references. Reports include per-case scores and trace/run IDs, score coverage, actual
HTTP execution latency, execution success rate and known usage. Each case is
persisted before moving to the next. Baseline reports do not confer patch approval
eligibility. Errors produce null scores and explicit failure statuses; successful
rows are aggregated with their scored/total coverage, never counted as proof that
failed cases passed. Ragas evaluator usage is not included in agent usage totals.

Set `LANGFUSE_HOST`, `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` to export
traces through Langfuse's OpenTelemetry endpoint. Recorded execution timestamps,
version, dataset, case and evaluation IDs are retained. Failed exports use the
existing `POST /traces/retry-exports` queue. Trace export failure does not erase
the local benchmark. The Langfuse project MCP client below reads these traces for
bottleneck analysis.

Inputs/references are redacted when datasets are saved, so the benchmark runs on
those redacted inputs. External outputs and traces are redacted before persistence
and scoring; configuration secrets are rejected. Ragas telemetry defaults off via
`RAGAS_DO_NOT_TRACK=true`. Runs are synchronous and sequential in this first
implementation; use small datasets. Background jobs, cancellation and process-crash
recovery are future work. No baseline benchmark changes the active configuration.

References: [Ragas metric runtime configuration](https://docs.ragas.io/en/v0.4.4/howtos/customizations/run_config/),
[Langfuse OpenTelemetry](https://langfuse.com/docs/opentelemetry/get-started).

## Bottleneck and strategy agents

After a baseline finishes, Layer B can combine its evaluation results with the
corresponding Langfuse MCP observations, identify bottlenecks, and propose strategies.
The stages use the existing entity store and lineage graph. They do not rerun the
agent, modify a configuration, create an approved version, or activate a strategy.

Configure the authenticated **project MCP server**, not the public documentation
MCP. The client derives `/api/public/mcp` from `LANGFUSE_HOST` and authenticates
with `Authorization: Bearer <LANGFUSE_SECRET_KEY>`. A public key is needed for
trace export but not for MCP reads. You can override the MCP URL or specify an
organization-key project:

```powershell
$env:LANGFUSE_HOST = 'https://cloud.langfuse.com'
$env:LANGFUSE_PUBLIC_KEY = '<trace export public key>'
$env:LANGFUSE_SECRET_KEY = '<project or organization secret key>'
# Optional overrides:
$env:LAYER_B_LANGFUSE_MCP_URL = 'https://cloud.langfuse.com/api/public/mcp'
$env:LAYER_B_LANGFUSE_PROJECT_ID = '<project ID for an organization key>'
```

MCP 1.30 or newer is required. Each analysis initializes a Streamable HTTP session,
discovers paginated tool schemas and validates its arguments before calling
`listObservations`. Only that read tool is called. Queries are restricted to the
baseline's trace IDs and explicit execution time windows shorter than 14 days.
Observation cursors are followed even when a page is empty. Repeated cursors,
unrecognized schemas, tool errors and mismatched trace/version identities are
rejected. Each request has a 30-second timeout and the complete MCP read has a
300-second deadline. Pagination limits produce explicit partial coverage.

Run the stages through the API:

```text
POST /evaluations/{baseline_evaluation_id}/bottlenecks
{
  "trace_source": "langfuse_mcp",
  "max_traces": 25,
  "max_pages_per_trace": 10,
  "quality_threshold": 0.8,
  "latency_budget_seconds": 5,
  "step_latency_budget_seconds": 2,
  "cost_budget": 0.05,
  "repeated_call_limit": 2
}

POST /bottlenecks/{analysis_id}/strategies
{"max_strategies": 5}
```

`trace_source` defaults to `langfuse_mcp`; an empty JSON object selects the other
defaults above except `cost_budget`, which defaults to null (no cost alarm).
`{"trace_source":"local"}` explicitly selects saved local traces for offline
analysis. MCP errors never silently switch to local data. Both modes use the
baseline results. A finished baseline with failed scoring or execution is valid
evidence; a running evaluation or a demo patch evaluation is not.

Read the saved artifacts using:

| Endpoint | Result |
| --- | --- |
| `GET /bottlenecks` | Analysis history, including failed attempts |
| `GET /bottlenecks/{id}` | Ranked findings, thresholds, engine, evidence catalogue, coverage and limitations |
| `GET /bottlenecks/{id}/evidence` | Redacted observation snapshot used for the analysis |
| `GET /strategies` | Strategy history, including failed attempts |
| `GET /strategies/{id}` | Proposed actions/configuration, risks, acceptance criteria and validation plan |
| `GET /workspace` | Adds `bottlenecks` and `strategies` alongside existing workflow records |

The CLI exposes the same stages:

```powershell
python -m layer_B.cli --database-url postgresql://localhost/layer_b analyze BASELINE_EVALUATION_ID
python -m layer_B.cli --database-url postgresql://localhost/layer_b analyze BASELINE_EVALUATION_ID --source local --max-traces 10
python -m layer_B.cli --database-url postgresql://localhost/layer_b strategize ANALYSIS_ID --max-strategies 5
```

The bottleneck agent identifies timing/cost budget violations, execution errors,
low retrieval/answer scores, repeated identical tool calls, missing evaluation
scores and missing/internal trace evidence. Local analysis uses configurable rules
and thresholds. When `AGNES_API_KEY` is configured, the two roles use
`AGNES_PLANNER_MODEL` and the existing Agnes JSON-validation client. Responses are
schema-checked: findings must cite existing evidence from the appropriate category
and cover every category with observed signals. Strategies must cite known findings
and include measurable criteria for their categories, with the correct improvement
direction and valid rate bounds. Model/provider failures are recorded as failed
attempts; they are not replaced with local success results.

Every finding's short evidence IDs resolve to saved baseline cases, trace IDs,
observation IDs and measured values. Trace text is treated as untrusted data in the
model prompts; reads are controlled by backend code. Free text is redacted before
persistence or model calls. The exact trace snapshot and evidence catalogue survive
a model failure. Missing evaluator scores are distinguished from low answer quality.
Untimed adapter steps in trace metadata are included without inventing a timeline
or double-counting their physical observation copies.

The default trace sample prioritizes failed cases, low scores and slow executions;
aggregate metrics retain full baseline coverage. Sampling and missing/truncated
traces produce `completed_with_gaps`, with explicit counts and limitations. Missing
Langfuse data may reflect export problems or ingestion lag; retry analysis after
resolving those issues. A root-only trace yields an instrumentation finding instead
of a claim about internal timings. Clean evidence may produce zero findings and
zero strategies; it does not establish that an agent is optimal.

Strategy plans contain full configuration proposals only when appropriate, or
actions for code/index/evaluator/instrumentation work. They retain the pinned
baseline version and dataset, list unaddressed findings when the strategy count
is capped, and require per-case comparison, score coverage, quality and execution
regression checks and human review. A changed active version is flagged as stale.
Metrics requiring absent reference answers flag the need for a labeled dataset
revision and a fresh comparison of both versions. Operational criteria such as
maximum step latency/cost and repeated call counts must be measured from the next
benchmark's traces; they are not additional Ragas metrics. Configuration candidate
execution, comparison and reviewed activation are described below.

Reference: [Langfuse project MCP schemas and authentication](https://mcp.reference.langfuse.com/).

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
python -m layer_B.demo --database-url postgresql://localhost/layer_b
python -m pytest layer_B/tests -q
python -m uvicorn layer_B.api:app --host 127.0.0.1 --port 8766
python -m layer_B.mcp_server
```

The demo writes to PostgreSQL using `--database-url`, `LAYER_B_DATABASE_URL`, or `DATABASE_URL`. Its four offline approvals are explicitly simulated for demonstration. Run `python -m layer_B.demo --live --database-url postgresql://localhost/layer_b` to use configured integrations and review each approval interactively. Live mode exports synthetic traces and approved versions to the configured Langfuse project. The MCP server uses stdio. FastAPI exposes OpenAPI documentation at `http://127.0.0.1:8766/docs`.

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
| `LAYER_B_DATABASE_URL` | PostgreSQL connection URL; falls back to `DATABASE_URL` |
| `LAYER_B_SENSITIVE_FIELDS` | Comma-separated additional field names to redact |

The Agnes client sends chat-completion requests and validates JSON responses. Set the model IDs to the exact routes granted to your account. The public Agnes catalog could not confirm a 3.0 Pro route, so confirm availability with your provider before using the default. The client never silently substitutes another model. Without a key, deterministic local diagnosis and patch generation are used.

Langfuse is used for trace export, remote trace synchronization and approved prompt/score writes when configured. PostgreSQL retains the normalized records and lineage. Remote failures leave a pending sync status, and `POST /versions/{id}/sync` retries an approved version. Trace export failures record a local sync event, retried with `POST /traces/retry-exports`. Langfuse reads may lag ingestion. Check credentials and remote availability for live operation. LangSmith and Traceport are not required and have no active connectors. The `TraceConnector` protocol defines the read interface for optional connectors.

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

Use `--database-url URL` before the command, or set `LAYER_B_DATABASE_URL` (falling back to `DATABASE_URL`). CLI decisions prompt for reviewer and action. The API and CLI are intended for a trusted local operator. Do not expose the API to untrusted networks without an appropriate deployment authentication and authorization layer.

## Evaluation and privacy

The deterministic LangGraph runtime selects and validates the knowledge-base search tool. Four independently constructed faulty configurations exercise ambiguous selection, malformed search arguments, repeated searches and an incomplete policy response. Faults are scoped to the corresponding request types so that each scenario has previously passing cases.

Replay owns the sealed passing cases. Diagnosis and patch adapters receive redacted failure evidence and configuration only. Replay exposes aggregate passing metrics, and checks regression per sealed case. The judge receives failing examples only. Acceptance requires improved failing pass rate, no sealed case regression, deterministic reporting and a passing redaction check. Seeded latency is synthetic and reproducible. The local judge is a deterministic demonstration stub.

Redaction recursively handles common personal identifiers, credential patterns and configured field names before model calls and before trace persistence or export. Add domain-specific field names as needed. Avoid submitting secrets in identifiers or free-form configurations.

## MCP tools

The six typed tools are `list_failed_traces`, `get_trace_tree`, `cluster_failures`, `get_prompt_versions`, `write_prompt_version` and `write_scores`. Write tools accept an approved version ID and cannot approve a draft. Prompt and score synchronization is idempotent once completed.


## Candidate patching, comparison and approval

A selected configuration strategy can now be applied to an isolated RAG candidate.
The patch agent validates the full configuration, saves its diff and lineage, and
leaves the active version unchanged. Code, index, evaluator and instrumentation
strategies use an operator-configured isolated patch endpoint. An adapter without
that capability rejects them explicitly rather than marking them as applied.

API sequence:

```text
POST /strategies/{plan_id}/candidates
{"strategy_id":"s1"}
GET /candidates/{candidate_id}
POST /candidates/{candidate_id}/evaluate
GET /comparisons/{comparison_id}
POST /candidates/{candidate_id}/decide
{"reviewer":"engineer","action":"approve","comment":"Reviewed comparison"}
```

Evaluation uses the candidate version explicitly, the pinned dataset, and the same
Ragas metrics as the baseline. Reports preserve trace IDs, answers, contexts,
usage and scores. Comparisons require matching case coverage and evaluator
metadata, complete scores, no per-case quality or execution regression, successful
candidate execution, a measured quality or targeted operational improvement, and
all selected strategy criteria. Missing measurements fail their criteria. Strategies
requiring additional quality metrics must first receive a new comparable baseline.

Operational measurements use saved adapter traces, including internal step timings,
reported costs and repeated calls. They do not prove remote Langfuse ingestion.
Approval rechecks eligibility and the active baseline atomically before promoting
the candidate locally. Rejection and request-changes decisions are recorded without
activation. Create a new candidate to revise a requested change. These approvals do
not switch a deployment's default runtime or synchronize a Langfuse prompt. The external endpoint
must honor the supplied version and configuration on each execution.

Workspace snapshots expose candidates, comparisons and candidate evaluations
separately from demo patch evaluations. Benchmarks remain synchronous; failed runs
leave the candidate unapproved and may be retried.

For external runtime changes, add `patch_url` to the agent's entry in
`LAYER_B_RAG_ENDPOINTS`. It uses the same bearer credential as the execution
endpoint and receives `strategy`, `base_version`, `candidate_version`, `config`
and `activate:false`. The agent service must apply the strategy to an isolated,
immutable runtime keyed by `candidate_version`, preserving the baseline runtime.
Return `{"candidate_version":"<requested ID>","applied":true,"activated":false}`.
The execution endpoint must subsequently dispatch that ID to the patched runtime.
Layer B validates the receipt, records it, runs the candidate and enforces all
comparison gates before local approval. It cannot independently inspect code in
an external service. A failed local save may leave an unreferenced remote candidate;
the endpoint must not activate it and should support candidate-ID idempotency and
orphan cleanup. Never implement this endpoint by mutating the baseline in place.

## Optional model-free evaluation

New baseline requests default to `metrics:["faithfulness"]` using Agnes. To explicitly select model-free checks, use
`metrics:["exact_match","string_presence"]` to also check whether the reference
answer occurs in the response. Both are real Ragas string metrics and require a
reference answer for every dataset case. They make no evaluator-model calls and
need no RAGAS_API_KEY, RAGAS_MODEL or RAGAS_BASE_URL. Latency, reported cost,
execution success, schema validation and repeated-call checks remain operational
measurements. These checks do not establish semantic faithfulness or correctness.

Previously implemented model-based metrics remain available only when explicitly
selected and configured. Historical baselines retain their metrics; create a new
model-free baseline before comparing a model-free candidate. Candidate comparisons
keep the same metric set as their baseline. The user agent itself and optional
Agnes bottleneck/strategy agents may still call models; model-free here describes
evaluation only.


## Agnes as the Ragas evaluator

Set `AGNES_API_KEY`, `AGNES_API_BASE_URL` and `AGNES_EVALUATOR_MODEL` to the
Agnes model route available to your account. `AGNES_PLANNER_MODEL` can also supply
the evaluator model when no dedicated evaluator model is set. Ragas calculates
faithfulness, context precision, context recall and factual correctness by calling
Agnes through its OpenAI-compatible endpoint; this does not replace Ragas scoring.
Explicit RAGAS_API_KEY, RAGAS_MODEL and RAGAS_BASE_URL overrides remain supported.
The model route must be configured explicitly; no unverified route is substituted.
No separate Ragas subscription or API key is needed when Agnes credentials are used.
