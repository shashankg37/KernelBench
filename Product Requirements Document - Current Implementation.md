# Kernel Optimization Workbench Current Implementation

**Document type:** As-built product requirements and capability baseline  
**Status:** Current implementation  
**Last reviewed:** 23 December 2026

## 1. Purpose

This document describes the Kernel Optimization Workbench as it is implemented in this repository today. It records the product boundary, user workflow, supported execution backends, evidence and known limitations so the current build can be reviewed without treating roadmap items as shipped features.

The original [Self-Improving Kernel Optimization Workbench PRD](Product%20Requirements%20Document%20Self-Improving%20Kernel%20Optimization%20Workbench.pdf) remains the target vision. This document does not replace or modify it. Where the target PRD defines capabilities that are not present here, they are identified as future work or unverified rather than implied to exist.

## 2. Product summary

KernelBench is a local-first workbench for defining a PyTorch reference operator, generating Triton candidates, screening candidate source, evaluating candidates on a configured remote GPU, reviewing the evidence, and recording a human decision. The Python backend owns the append-only SQLite event ledger and serves the workbench API. The browser UI reads run and evaluation state from that API. Candidate execution is delegated to one selected GPU backend: a user-hosted Colab worker, an ephemeral Colab CLI job, or a Modal Sandbox.

Access to the workbench API and UI is protected by email account registration and sign-in, enabled by default. All registered accounts share the existing workspace and run ledger; there is no per-user data isolation. The backend binds to loopback by default and acts as the trusted orchestrator for model credentials and the ledger.

The system does not promote code automatically. A reviewer decision is explicitly recorded in the ledger. An approval is accepted only for a candidate that passed the source gate, passed GPU verification, and measured faster than its PyTorch baseline.

## 3. Users and primary use cases

### 3.1 ML engineer

Signs in with a registered email account, defines a reference function, tensor shapes, dtype, tolerances, iteration and GPU-time budgets, and an optional Playbook rule selection in the New optimization page. The engineer can generate candidates with Agnes 3.0 Flash or submit candidate source manually, inspect screening and evaluation results, and replay a recorded run.

### 3.2 Reviewer

Inspects candidate source and recorded correctness and timing evidence, compares measured latency and speedup charts, and records Approve, Request revision, or Reject with a reviewer identity and optional note. Only an approved, verified faster candidate satisfies the approval gate.

### 3.3 Operator of the service

Configures model access, the selected GPU execution backend, database location, authentication settings, trusted frontend proxy hosts, and (when using Modal) image, GPU and sandbox resource limits. The local readiness endpoint reports configured integrations without exposing credential values. The operator monitors the Overview page for run totals, verified kernels, average speedup, correctness pass rate, GPU runner configuration, Playbook activity, and recent failed candidates.

## 4. Current user workflow

1. The user signs in or registers with an email address and a password of at least 12 characters. API clients may present the issued session JWT as a Bearer token.
2. The Overview page opens at `/workbench/`. It shows system metrics, recent optimization activity, the configured GPU runner, active Playbook rules, recent failed candidates, and a latest verified-run progress track, refreshed from the ledger and refreshed automatically while the page is visible.
3. The user creates a run with a validated `RunSpec` containing the PyTorch reference source and entrypoint, shapes and per-shape seeds, dtype, tolerances, budgets, and optional Playbook rule IDs. Shape and reference validation messages are shown in the page status area.
4. The backend records the run in the SQLite event ledger.
5. The user generates a round of exactly three distinct Agnes 3.0 Flash candidates, or submits candidate source manually. Generated source is recorded as a model call before it is parsed and validated.
6. Each candidate passes through the deterministic AST pre-compile gate. A failed gate records rejection reasons. A candidate that passes the gate can be evaluated on the selected GPU backend.
7. The GPU evaluator invokes the PyTorch reference and candidate on configured test inputs. It checks finite outputs and compares results with `torch.allclose` using the run tolerances. It records maximum absolute and relative errors for each check.
8. Candidates passing all configured checks are benchmarked against the PyTorch reference on the same GPU execution job. The results include repeated samples, median, interquartile range and per-shape speedup.
9. The user reviews the run in the workbench, views per-shape result tables and measured latency and speedup charts, and records a review decision. The run can later be replayed from ledger data without repeating model or GPU work.
10. Dev evidence can be used to propose Playbook rules. Selected rules can be evaluated using paired held-out runs; validation checks configuration matching and whether speedup improves without shape-level or iteration regressions.

## 5. Functional requirements in the current build

| ID | Current capability | Acceptance behavior | Status |
|---|---|---|---|
| CUR-01 | Create and inspect runs | A valid run specification is recorded and can be retrieved through the API and UI. Invalid fields are rejected with validation errors. | Implemented |
| CUR-02 | Configure operator inputs | A run records reference source, entrypoint, shapes, seeds, dtype, `rtol`, `atol`, iteration budget and GPU-time budget. Supported dtypes are fp32, fp16 and bf16. | Implemented |
| CUR-03 | Generate candidate batches | Agnes 3.0 Flash generation returns exactly three distinct candidate sources. Model prompt, output, role, selector and latency are recorded. Invalid batches are retried up to the configured limit and are not partially inserted. | Implemented |
| CUR-04 | Submit candidates manually | A user can submit candidate source and a strategy note. Submission runs the same source gate as generated candidates. | Implemented |
| CUR-05 | Pre-compile source screening | Python syntax, entrypoint, Triton JIT presence, duplicate top-level function names, import restrictions, forbidden calls and explicit masks on Triton loads/stores are checked. Rejections include reasons and remain in the ledger. | Implemented, heuristic |
| CUR-06 | GPU correctness evaluation | The selected evaluator runs reference and candidate, checks finite values, compares with `torch.allclose`, and records error metrics for random, zero and large-magnitude inputs for each configured shape. | Implemented |
| CUR-07 | GPU timing | Passing candidates and their reference are measured with `triton.testing.do_bench` in the same evaluation environment. Five samples are summarized with median and interquartile range. The first `do_bench` run is treated as discarded warmup by Triton's helper and marked accordingly. | Implemented |
| CUR-08 | Select GPU backend | The service can select Colab worker, Colab CLI, or Modal. Colab worker and CLI call the shared Colab evaluator; Modal runs its own evaluator entrypoint. | Implemented |
| CUR-09 | Append-only run ledger | Run changes, model calls, candidates, gate results, evaluations, planner outputs, finishes, and reviewer decisions are represented as append-only events. Run views are projected from those events. | Implemented |
| CUR-10 | Human review | Approve, Request revision and Reject decisions are recorded with reviewer and note. Approve requires a gate-passing candidate, a passing latest evaluation, and speedup greater than 1.0. In the evaluation view, the decision controls sit in a per-candidate verdict banner that summarizes correctness count, speedup range and recorded decision. | Implemented |
| CUR-11 | Replay | The API and UI can reconstruct a saved run and its evidence from the ledger without invoking the GPU or model. Replay is labeled as stored data in the UI. | Implemented |
| CUR-12 | Playbook proposals | Rules can be proposed with evidence run IDs. Proposal validation restricts evidence to Dev runs and stores rule history in an append-only Playbook event log. | Implemented |
| CUR-13 | Held-out Playbook validation | Paired control and Playbook runs must be held-out, match on the same operator and settings, and use distinct held-out operators across pairs. Validation records metrics and an activation decision. | Implemented, user-orchestrated |
| CUR-14 | Readiness and configuration | Readiness reports model/backend configuration and backend-specific setup state. Secrets are omitted from readiness responses. | Implemented |
| CUR-15 | Workbench views | The web workbench provides an Overview dashboard, My runs history, New optimization setup, Candidates & review, Evaluation & benchmarks, Workspace (Studio-style run view), Replay and Playbook pages, with a persistent sidebar for all signed-in pages. | Implemented |
| CUR-16 | Post-verification ranking in Agnes Harness | When enabled and configured, Agnes Sys1 ranks candidates only after the deterministic source gate and GPU verification. Only candidates passing correctness are sent for ranking; measured GPU evidence accompanies their source. Decisions are stored in the ledger and displayed in candidate review. | Implemented, optional |
| CUR-17 | Account authentication | Email registration and sign-in issue a one-hour HS256 JWT in an HttpOnly, SameSite Strict cookie; passwords are stored with Argon2. Logout revokes the session in SQLite. Registration and login are throttled to 30 attempts per IP per 15 minutes. Authentication is enabled by default and can be disabled for isolated development with `KERNELBENCH_AUTH_ENABLED=false`. API tools may use the session JWT as a Bearer token. GitHub and Google provider buttons are visual placeholders. | Implemented |
| CUR-18 | Overview and run history dashboard | The root workbench page summarizes total runs, verified kernels, average speedup and correctness pass rate from the `/overview` endpoint. It shows recent activity with All/Verified/Needs attention filters and latest/speedup ordering, polls every 30 seconds while visible, falls back to a saved session snapshot when the API is unreachable, and reports the selected GPU backend configuration. My runs supports text search, status filtering, sorting and filter reset. | Implemented |
| CUR-19 | Measured benchmark charts | Evaluation shows a per-candidate latency chart comparing PyTorch baseline and Triton median milliseconds, plus a speedup chart that can switch rounds and toggle candidate series. Charts use only verified passing measurements and are presented alongside exact per-shape benchmark tables. | Implemented |
| CUR-20 | In-browser code editors | Python code inputs use editable Monaco editors and recorded candidate or workspace evidence uses read-only Monaco instances. Monaco is bundled same-origin under `workbench/editor/` with JSON and editor workers and a textarea fallback if the editor fails to load. | Implemented |
| CUR-21 | Origin and proxy request checks | Non-GET requests are rejected when the `Origin` header disagrees with the expected origin. The frontend bridge header `x-kernelbench-origin` is accepted only from loopback hosts and from hosts listed in the optional comma-separated `KERNELBENCH_TRUSTED_PROXY_HOSTS` setting. | Implemented |

## 6. GPU evaluation contract

The three backends share the following expected behavior:

| Backend | Execution route | Evaluator |
|---|---|---|
| Colab worker | Authenticated HTTPS request to a user-started Colab T4 worker | `backend/kernelbench/colab_eval.py` |
| Colab CLI | A single script embedding the evaluator and job, run with `colab run --gpu T4` | `backend/kernelbench/colab_eval.py` |
| Modal | Fresh Modal Sandbox using the configured image and GPU | `backend/kernelbench/modal_entry.py` |

The reference function is loaded from the run specification and called directly. The evaluator does not wrap it with `torch.compile`. Correctness uses `torch.allclose(expected, actual, rtol, atol)`. Reference and candidate timings both use `triton.testing.do_bench` with the same configured warmup and repetition values, in the same GPU job. The default is 25 ms warmup and 100 repetitions; the specification allows those values to be changed.

For each shape the evaluator constructs random, zero, and large-magnitude inputs. Random input initialization uses the configured seed. A candidate is benchmarked only after every configured correctness check passes. The baseline is the supplied PyTorch reference function; the build does not claim that it represents every possible eager execution mode or arbitrary user environment.

The evaluation page charts and tables are derived from the latest fully passing evaluation for each candidate. They do not add measurements beyond what the evaluator recorded.

## 7. Current system boundary and security

- The backend binds to loopback by default and acts as the trusted orchestrator for model credentials and the ledger.
- The API requires an authenticated session unless `KERNELBENCH_AUTH_ENABLED=false`. Sessions are one-hour HS256 JWTs stored in an HttpOnly, SameSite Strict cookie and backed by server-side session records; logout revokes the session. For HTTPS deployment set `KERNELBENCH_COOKIE_SECURE=true` and a random `KERNELBENCH_JWT_SECRET` of at least 32 characters. Without an explicit secret, one is generated once in `<database_path>.auth`, which must be backed up with the ledger.
- Open registration is available. All accounts share the same workspace and run ledger, so the deployment should be limited to users trusted with that shared workspace.
- GitHub and Google sign-in buttons are placeholders; email registration and sign-in are the supported authentication flow.
- Cross-origin mutating requests are rejected. The frontend bridge header is trusted only from loopback hosts, plus any hosts explicitly listed in `KERNELBENCH_TRUSTED_PROXY_HOSTS` for deployments where the bridge connects from another address.
- Modal execution blocks network access and does not mount orchestrator secrets into the candidate sandbox. It applies configured timeout, CPU and memory limits.
- The Colab worker uses an HTTPS URL and bearer token, but the repository documentation explicitly treats it as a user-managed execution worker, not a hardened sandbox.
- Colab CLI is launched as an ephemeral remote T4 job; the current project does not assert that its isolation guarantees equal Modal's.
- The source gate is a static preflight and is not a security boundary or proof of correctness. GPU verification remains authoritative for numerical correctness and measured timing.
- Per-user workspace isolation, multi-user collaboration on individual runs, billing, automatic deployment/promotion, and multi-GPU execution are not part of the current product.

## 8. Data and review behavior

The SQLite ledger stores append-only event records and rebuilds run views from them. Candidate source, gate decisions, model call details, evaluation results, Playbook events and reviewer decisions are retained as structured data. Replay is read-only reconstruction of saved evidence. Approval records are not equivalent to deploying or publishing a kernel; the repository does not currently provide a production kernel registry or deployment step.

The backend exposes `GET /health`, `GET /ready`, `GET /overview`, `POST /runs`, `GET /runs/{id}`, `GET /runs/{id}/replay`, candidate submission and evaluation, candidate generation, planner output, model-call and Sys1-decision recording, run finish, reviewer approval, Playbook listing, proposals and validation, plus `/auth/register`, `/auth/login` and `/auth/logout`.

The browser workbench is built from React sources in `frontend/` into pre-rendered HTML pages and `workbench/react-app.js`. The Overview dashboard is the workbench root; the former Home page has been removed from navigation. Recorded candidate code and workspace files use read-only editors, while setup and manual submission forms use editable editors. The Workbench workspace page shares the same sidebar and sign-out control as the other signed-in pages.

Run-level GPU, driver, CUDA, PyTorch and Triton metadata are returned by evaluators and included in result records when an evaluation completes. These values are available in run evidence. Collection and presentation of all reproducibility metadata at run creation and across every failed execution should be treated as a known limitation until explicitly confirmed end to end. Live GPU utilization telemetry is not available; the Overview GPU runner panel reports configuration and reachability status instead.

## 9. Known limitations and future requirements

The following are not represented as shipped capabilities in this current-state document:

1. **Standalone UI optimization loop.** The Agnes Harness extension runs plan, generate, gate, evaluate, rank, refine and finish stages. The standalone workbench UI generates and evaluates candidates but does not run this complete autonomous loop.
2. **Budget enforcement.** Generation enforces the iteration budget. API evaluations serialize per run and charge recorded runner elapsed time, including startup overhead and failed executions. Remaining time bounds the configured runner timeout. Provider startup and shutdown can exceed that timeout, and this is not measured GPU utilization or billing time. No-improvement stopping is not automated.
3. **Frozen benchmark suite and experiment runner.** A repeatable built-in suite of frozen Dev and sealed held-out operators, seeds and shapes is not currently delivered as an automated evaluation campaign.
4. **Baseline study matrix.** Single-shot and best-of-N equal-budget comparison reports, gate ablations, model-role bake-offs and automatic held-out learning-curve reports are not complete product workflows.
5. **Verifier soundness suite.** Evaluation checks are implemented, but the complete PRD suite of deliberately wrong kernels and its stated 100% acceptance result have not been established as a maintained, comprehensive deliverable.
6. **Parallel generation.** The service requests a batch of three candidates; it does not promise parallel model requests.
7. **Standalone UI Sys1 ranking.** The standalone workbench UI does not call Sys1; it orders verified candidates by measured speedup. Post-verification Sys1 ranking is available in the Agnes Harness loop when enabled and configured.
8. **Compile and resource telemetry.** Structured compile errors and evaluator failures are returned, but compile time, gate compile-time savings, GPU-time accounting, and full OOM/timeout feedback routing into an autonomous planner are incomplete.
9. **Force-run workflow from the UI.** Candidates remain visible in the ledger when rejected, but a polished force-run control and its policy workflow are not established as a complete UI feature.
10. **Export and reports.** The run review and replay pages provide JSON and Markdown downloads of loaded run evidence. Bulk exports and scheduled reports remain outside the current workflow.
11. **Tolerance guidance and presets.** The API supports tolerances but does not provide the full dtype-calibrated preset and warning experience described in the target PRD.
12. **Trace feedback Layer B.** MCP-based trace ingestion, failure clustering and verified fixes for external AI agents remain roadmap work.
13. **OAuth providers and per-user isolation.** GitHub and Google sign-in are placeholders, and all accounts share one workspace and ledger without per-user access isolation.
14. **Live GPU telemetry.** The GPU runner panel does not show live utilization, temperature or memory metrics.

These items are candidates for future scope. Their order and acceptance criteria should be agreed separately; the original target PRD remains the source for the broader vision.

Candidate ranking is available in the Agnes Harness optimization loop when Sys1 is enabled and its side-call route is configured. Only GPU-verified passing candidates are sent to Sys1. If Sys1 is unavailable or returns invalid output, the loop records a deterministic fallback ordered by measured median speedup. The standalone workbench path remains independent and uses the measured-speedup ordering.

## 10. Current product acceptance criteria

The current implementation can be considered operational for a configured environment when all of the following are true:

1. An unauthenticated user is directed to sign in, and an email account can register, sign in, sign out and keep a session for the configured one-hour lifetime.
2. The Overview page reports runs, verified kernels, average speedup, correctness pass rate, recent activity, GPU runner configuration, Playbook rules and recent failed candidates from the backend, and falls back to a saved snapshot when offline.
3. A user can create a run from a PyTorch reference and valid shape/dtype/tolerance settings using the code editor form.
4. Candidate generation or manual submission records source and screening outcomes in the ledger.
5. A gate-passing candidate can be evaluated by the selected configured GPU backend.
6. The evaluation records per-input correctness, errors, timing samples, summary spread, speedup and GPU/software metadata, and the evaluation UI presents per-shape tables and latency/speedup charts.
7. A reviewer can record Approve, Request revision or Reject, and approval is refused unless the candidate passed verification and beat the reference timing.
8. The saved run can be replayed without a model or GPU call.
9. Playbook proposals and paired held-out validation can be recorded with their evidence and outcomes.
10. My runs supports search, status filtering and sorting over the run history.

These criteria describe software behavior. They do not assert a general speedup, a benchmark win across a fixed operator suite, or a soundness percentage until those outcomes are measured and recorded.

## 11. Source of truth

This is a snapshot of repository capabilities, reviewed on the date above. Implementation files and observed runtime evidence take precedence if this document becomes stale. The original target PRD remains unchanged and continues to describe planned and stretch capabilities beyond the current build.
