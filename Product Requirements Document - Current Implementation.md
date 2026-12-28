# Kernel Optimization Workbench Current Implementation

**Document type:** As-built product requirements and capability baseline  
**Status:** Current implementation  
**Last reviewed:** 13 December 2026

## 1. Purpose

This document describes the Kernel Optimization Workbench as it is implemented in this repository today. It records the product boundary, user workflow, supported execution backends, evidence and known limitations so the current build can be reviewed without treating roadmap items as shipped features.

The original [Self-Improving Kernel Optimization Workbench PRD](Product%20Requirements%20Document%20Self-Improving%20Kernel%20Optimization%20Workbench.pdf) remains the target vision. This document does not replace or modify it. Where the target PRD defines capabilities that are not present here, they are identified as future work or unverified rather than implied to exist.

## 2. Product summary

KernelBench is a local-first workbench for defining a PyTorch reference operator, generating Triton candidates, screening candidate source, evaluating candidates on a configured remote GPU, reviewing the evidence, and recording a human decision. The Python backend owns the append-only PostgreSQL event ledger and serves the workbench API. The browser UI reads run and evaluation state from that API. Candidate execution is delegated to one selected GPU backend: a user-hosted Colab worker, an ephemeral Colab CLI job, or a Modal Sandbox.

The system does not promote code automatically. A reviewer decision is explicitly recorded in the ledger. An approval is accepted only for a candidate that passed the source gate, passed GPU verification, and measured faster than its PyTorch baseline.

## 3. Users and primary use cases

### 3.1 ML engineer

Defines a reference function, tensor shapes, dtype, tolerances, iteration and GPU-time budgets, and an optional Playbook rule selection. The engineer can generate candidates with Agnes 3.0 Flash or submit candidate source manually, inspect screening and evaluation results, and replay a recorded run.

### 3.2 Reviewer

Inspects candidate source and recorded correctness and timing evidence, then records Approve, Revise, or Reject with a reviewer identity and optional note. Only an approved, verified faster candidate satisfies the approval gate.

### 3.3 Operator of the service

Configures model access, the selected GPU execution backend, database location, and (when using Modal) image, GPU and sandbox resource limits. The local readiness endpoint reports configured integrations without exposing credential values.

## 4. Current user workflow

1. The user creates a run with a validated `RunSpec` containing the PyTorch reference source and entrypoint, shapes and per-shape seeds, dtype, tolerances, budgets, and optional Playbook rule IDs.
2. The backend records the run in the PostgreSQL event ledger.
3. The user generates a round of exactly three distinct Agnes 3.0 Flash candidates, or submits candidate source manually. Generated source is recorded as a model call before it is parsed and validated.
4. Each candidate passes through the deterministic AST pre-compile gate. A failed gate records rejection reasons. A candidate that passes the gate can be evaluated on the selected GPU backend.
5. The GPU evaluator invokes the PyTorch reference and candidate on configured test inputs. It checks finite outputs and compares results with `torch.allclose` using the run tolerances. It records maximum absolute and relative errors for each check.
6. Candidates passing all configured checks are benchmarked against the PyTorch reference on the same GPU execution job. The results include repeated samples, median, interquartile range and per-shape speedup.
7. The user reviews the run in the workbench and records an approval decision. The run can later be replayed from ledger data without repeating model or GPU work.
8. Dev evidence can be used to propose Playbook rules. Selected rules can be evaluated using paired held-out runs; validation checks configuration matching and whether speedup improves without shape-level or iteration regressions.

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
| CUR-10 | Human review | Approve, Revise and Reject decisions are recorded with reviewer and note. Approve requires a gate-passing candidate, a passing latest evaluation, and speedup greater than 1.0. | Implemented |
| CUR-11 | Replay | The API and UI can reconstruct a saved run and its evidence from the ledger without invoking the GPU or model. Replay is labeled as stored data in the UI. | Implemented |
| CUR-12 | Playbook proposals | Rules can be proposed with evidence run IDs. Proposal validation restricts evidence to Dev runs and stores rule history in an append-only Playbook event log. | Implemented |
| CUR-13 | Held-out Playbook validation | Paired control and Playbook runs must be held-out, match on the same operator and settings, and use distinct held-out operators across pairs. Validation records metrics and an activation decision. | Implemented, user-orchestrated |
| CUR-14 | Readiness and configuration | Readiness reports model/backend configuration and backend-specific setup state. Secrets are omitted from readiness responses. | Implemented |
| CUR-15 | Workbench views | The web workbench supports setup, candidates, evaluation evidence, approval, replay, run listing, Playbook inspection and a Studio-style run view. | Implemented |
| CUR-16 | Post-verification Sys1 ranking | When enabled and configured, Agnes Sys1 ranks candidates after the deterministic source gate and GPU verification in the Harness loop and after manual workbench evaluation. Only candidates with complete passing per-shape evidence are eligible. Rankings are stored in the ledger and displayed in candidate review; approval remains a separate human decision. | Implemented, optional |

## 6. GPU evaluation contract

The three backends share the following expected behavior:

| Backend | Execution route | Evaluator |
|---|---|---|
| Colab worker | Authenticated HTTPS request to a user-started Colab T4 worker | `backend/kernelbench/colab_eval.py` |
| Colab CLI | A single script embedding the evaluator and job, run with `colab run --gpu T4` | `backend/kernelbench/colab_eval.py` |
| Modal | Fresh Modal Sandbox using the configured image and GPU | `backend/kernelbench/modal_entry.py` |

The reference function is loaded from the run specification and called directly. The evaluator does not wrap it with `torch.compile`. Correctness uses `torch.allclose(expected, actual, rtol, atol)`. Reference and candidate timings both use `triton.testing.do_bench` with the same configured warmup and repetition values, in the same GPU job. The default is 25 ms warmup and 100 repetitions; the specification allows those values to be changed.

For each shape the evaluator constructs random, zero, and large-magnitude inputs. Random input initialization uses the configured seed. A candidate is benchmarked only after every configured correctness check passes. The baseline is the supplied PyTorch reference function; the build does not claim that it represents every possible eager execution mode or arbitrary user environment.

## 7. Current system boundary and security

- The backend binds to loopback by default and acts as the trusted orchestrator for model credentials and the ledger.
- Modal execution blocks network access and does not mount orchestrator secrets into the candidate sandbox. It applies configured timeout, CPU and memory limits.
- The Colab worker uses an HTTPS URL and bearer token, but the repository documentation explicitly treats it as a user-managed execution worker, not a hardened sandbox.
- Colab CLI is launched as an ephemeral remote T4 job; the current project does not assert that its isolation guarantees equal Modal's.
- The source gate is a static preflight and is not a security boundary or proof of correctness. GPU verification remains authoritative for numerical correctness and measured timing.
- User authentication, multi-user collaboration, billing, automatic deployment/promotion, and multi-GPU execution are not part of the current product.

## 8. Data and review behavior

The PostgreSQL ledger stores append-only event records and rebuilds run views from them. Candidate source, gate decisions, model call details, evaluation results, Playbook events and reviewer decisions are retained as structured data. Replay is read-only reconstruction of saved evidence. Approval records are not equivalent to deploying or publishing a kernel; the repository does not currently provide a production kernel registry or deployment step.

Run-level GPU, driver, CUDA, PyTorch and Triton metadata are returned by evaluators and included in result records when an evaluation completes. These values are available in run evidence. Collection and presentation of all reproducibility metadata at run creation and across every failed execution should be treated as a known limitation until explicitly confirmed end to end.

## 9. Known limitations and future requirements

The following are not represented as shipped capabilities in this current-state document:

1. **Standalone UI optimization loop.** The Agnes Harness extension runs plan, generate, gate, evaluate, rank, refine and finish stages. The standalone workbench UI generates and evaluates candidates but does not run this complete autonomous loop.
2. **Strict budget enforcement.** Iteration budget is enforced for generation. GPU-time budget is recorded in the run specification but is not a demonstrated cumulative stop mechanism across all evaluations. No-improvement stopping is not automated.
3. **Frozen benchmark suite and experiment runner.** A repeatable built-in suite of frozen Dev and sealed held-out operators, seeds and shapes is not currently delivered as an automated evaluation campaign.
4. **Baseline study matrix.** Single-shot and best-of-N equal-budget comparison reports, gate ablations, model-role bake-offs and automatic held-out learning-curve reports are not complete product workflows.
5. **Verifier soundness suite.** Evaluation checks are implemented, but the complete PRD suite of deliberately wrong kernels and its stated 100% acceptance result have not been established as a maintained, comprehensive deliverable.
6. **Parallel generation.** The service requests a batch of three candidates; it does not promise parallel model requests.
7. **Optional Sys1 configuration.** Workbench evaluation and the Harness loop use Sys1 only when enabled and configured. If ranking is unavailable, verified candidates use measured-speedup ordering.
8. **Compile and resource telemetry.** Structured compile errors and evaluator failures are returned, but compile time, gate compile-time savings, GPU-time accounting, and full OOM/timeout feedback routing into an autonomous planner are incomplete.
9. **Force-run workflow from the UI.** Candidates remain visible in the ledger when rejected, but a polished force-run control and its policy workflow are not established as a complete UI feature.
10. **Export and reports.** Downloadable run JSON and Markdown reports are not a completed end-user workflow.
11. **Tolerance guidance and presets.** The API supports tolerances but does not provide the full dtype-calibrated preset and warning experience described in the target PRD.
12. **Trace feedback Layer B.** MCP-based trace ingestion, failure clustering and verified fixes for external AI agents remain roadmap work.

These items are candidates for future scope. Their order and acceptance criteria should be agreed separately; the original target PRD remains the source for the broader vision.

Candidate ranking is available after workbench benchmark evaluation and in the Agnes Harness optimization loop when Sys1 is enabled and its side-call route is configured. Only GPU-verified candidates with complete passing per-shape evidence are sent to Sys1. If Sys1 is unavailable or returns invalid output, the system records a deterministic fallback ordered by measured median speedup. Manual evaluation uses a ranking-only Harness credential that cannot generate, evaluate, finish, or approve candidates. Re-evaluation clears old ranking scores; approval remains a separate human action.

## 10. Current product acceptance criteria

The current implementation can be considered operational for a configured environment when all of the following are true:

1. A user can create a run from a PyTorch reference and valid shape/dtype/tolerance settings.
2. Candidate generation or manual submission records source and screening outcomes in the ledger.
3. A gate-passing candidate can be evaluated by the selected configured GPU backend.
4. The evaluation records per-input correctness, errors, timing samples, summary spread, speedup and GPU/software metadata.
5. A reviewer can record Approve, Revise or Reject, and approval is refused unless the candidate passed verification and beat the reference timing.
6. The saved run can be replayed without a model or GPU call.
7. Playbook proposals and paired held-out validation can be recorded with their evidence and outcomes.

These criteria describe software behavior. They do not assert a general speedup, a benchmark win across a fixed operator suite, or a soundness percentage until those outcomes are measured and recorded.

## 11. Source of truth

This is a snapshot of repository capabilities, reviewed on the date above. Implementation files and observed runtime evidence take precedence if this document becomes stale. The original target PRD remains unchanged and continues to describe planned and stretch capabilities beyond the current build.
