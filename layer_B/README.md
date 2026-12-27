# AGNES Layer B

## Connected workspace

Install the dependencies in `layer_B/requirements.txt`, then build and launch
the workspace from the repository root.

```powershell
npm install
npm run build:agnes
python -m uvicorn layer_B.web:app --host 127.0.0.1 --port 4175
```

Open http://127.0.0.1:4175/agnes/. The workspace reads the Layer B API through
`/layer-b` on the same origin. An empty workspace offers a button to create
synthetic executions locally. Select a failure to diagnose it, propose and
edit a patch, run replay, and record a reviewer decision. Approved versions
and their evidence appear in Version History. The synthetic executions are
not exported to Langfuse.

The KernelBench navigation link defaults to `http://127.0.0.1:4174/workbench/`.
Set `KERNELBENCH_WORKBENCH_URL` when building the Agnes workspace to use a
different deployment address, then rebuild with `npm run build:agnes`.
The KernelBench sidebar links back to the Agnes workspace. Set
`AGNES_WORKSPACE_URL` during the KernelBench frontend build to change that URL.

Run `npm run test:agnes` and `python -m pytest layer_B/tests -q` to verify
the frontend models and local API workflow.

The standalone Agnes Harness plugin and WSL launcher are documented in [harness/README.md](harness/README.md).

An independent, backend-only trace-to-fix loop for a small LangGraph request-processing agent. It observes executions, clusters failures, diagnoses them, proposes configuration drafts, verifies them with replay, and records explicit review decisions. No model weights or Layer A files are changed.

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
| `LAYER_B_DB` | SQLite path, default `layer_B/data/layer_b.sqlite3` relative to the package |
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

The deterministic LangGraph runtime interprets requests and generates structured responses directly. Four faulty configurations exercise ambiguous instructions, malformed output, repeated responses and missing instructions. Faults are scoped to corresponding request types so each scenario has previously passing cases. Replay checks output schemas, required fields, step limits and exact matches where applicable.

Replay owns the sealed passing cases. Diagnosis and patch adapters receive redacted failure evidence and configuration only. Replay exposes aggregate passing metrics, and checks regression per sealed case. The judge receives failing examples only. Acceptance requires improved failing pass rate, no sealed case regression, deterministic reporting and a passing redaction check. Seeded latency is synthetic and reproducible. The local judge is a deterministic demonstration stub.

Redaction recursively handles common personal identifiers, credential patterns and configured field names before model calls and before trace persistence or export. Add domain-specific field names as needed. Avoid submitting secrets in identifiers or free-form configurations.

## MCP tools

The six typed tools are `list_failed_traces`, `get_trace_tree`, `cluster_failures`, `get_prompt_versions`, `write_prompt_version` and `write_scores`. Write tools accept an approved version ID and cannot approve a draft. Prompt and score synchronization is idempotent once completed.

