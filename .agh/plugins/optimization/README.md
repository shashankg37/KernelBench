# @kernelbench/optimization

Local Agnes Harness plugin for the KernelBench backend. This package exposes the backend actions as Harness tools, registers the kernel optimization Skill, and provides the `kernelbench.optimization` loop.

The plugin calls only the loopback Python API. It does not execute generated code. Candidate submission, evaluation, and review are separate actions; the API sends candidate source to the authenticated Colab T4 worker.

Use `agnes-3.0-flash` as the only model for planning and candidate generation. Set the primary Agnes Harness model to Flash and set `AGNES_GENERATOR_SELECTOR` to its exact account route/model selector. Make Flash available to child agents in the active Harness profile. The loop checks both selections; `examples/profile.json` shows the profile shape. Replace its example account selector with the route from your Harness account.

Activate from the project workspace with:

```bash
node /path/to/agnes-harness/agnes.mjs dev .agh/plugins/optimization
```

Select provider `kernelbench.optimization` as the loop in the Agnes Harness profile. The planner produces the validated run specification and refinement strategies; the Flash child agent writes three candidates per round; Python applies the pre-compile gate and the Colab T4 runner verifies/benchmarks them. When `KERNELBENCH_SYS1_ENABLED=true` and a granted `AGNES_SYS1_ROUTE` is configured, the loop calls Sys1 after verification and asks it to rank only candidates that passed the deterministic source gate and GPU correctness checks. The prompt includes measured timing and error evidence. Sys1 cannot change verification outcomes. If the call is unavailable or invalid, the loop records a measured-speedup fallback ordering. Review and approval stay separate from optimization.

The packaged Harness skill is at `skills/kernelbench-optimization/SKILL.md`. It documents execution boundaries, evidence requirements, and the Dev/held-out split. The package manifest is `agnes.plugin.json`.

Set `KERNELBENCH_API_URL` only when the backend is not using its default `http://127.0.0.1:8765` address. Agnes Harness must provide Agnes 3.0 Flash for planning and candidate generation. The installed model route and credentials remain in Agnes Harness; this plugin never reads or stores API keys.

Set `KERNELBENCH_API_TOKEN` in the Harness process to a workflow JWT obtained by a signed-in human from `POST /auth/workflow-token`. The plugin sends it as a Bearer token. Workflow tokens cannot access kernel approval or authentication endpoints. Never give Harness a human review credential. The local launcher exchanges the human session for a workflow token before starting Harness.

The workbench copilot invokes this same loop in an isolated headless runtime with input `{"kernelbench_confirmed_run_id":"run-..."}` and a run-scoped credential. The stage loads and claims the saved plan, skips initial replanning/run creation, then follows the existing generation, verification, ranking and refinement logic. Backend limits remain authoritative. There is no approval tool in the plugin or its capability manifest; only a signed-in human can record a kernel review decision through the backend. Restart older Harness sessions to discard their pinned tool generation after this update.

## Automatic RSI and Playbook validation

Full runs with `split: "dev"` extract reusable rules after finishing. The loop then starts a backend-owned validation campaign for each proposal within `KERNELBENCH_RSI_MAX_RULES_PER_RUN` (backend setting; default 1). The backend chooses 2–20 held-out operators from `KERNELBENCH_RSI_HELDOUT_SUITE`, pins paired specifications and routes, and returns control/rule run IDs. Harness executes these runs sequentially through this same optimization stage. Held-out runs do not extract rules. The backend computes the validation decision from exactly those pairs and atomically records promotion/reversion and campaign completion. No model can supply promotion metrics.

The bundled suite uses two operators and a total GPU cap of 240 seconds per rule. Set the backend rule limit to 0 to disable automatic validation or configure a different trusted suite and deadline for larger campaigns. Source and validation GPU caps are separate. Recorded Dev operators are rejected from the automatic held-out suite. A timed, verified control and complete passing shape/seed measurements are required; gains cannot regress any operator, shape, or iterations to first correctness. Infrastructure errors fail the campaign and preserve candidate status. Ordinary performance regressions revert the rule.

Run-scoped credentials can propose rules backed exclusively by their own finished Dev run and operate on validation children the server created for that run. They cannot create arbitrary runs, validate arbitrary pairs, or approve kernels. Campaign allocation and completion are idempotent. To validate an existing rule or continue pending work, invoke this loop with `{"kernelbench_playbook_validation":{"run_id":"run-...","rule_id":"pb-..."}}`. Finished children are reused; an unfinished claimed child stops the campaign for inspection. Failed/completed campaigns return their recorded result without repeating GPU work.

## Manual workbench generation

The backend's `POST /runs/{id}/generate` launches the same headless loop with
`{"kernelbench_generation":{"run_id":"run-...","generation_id":"<32 hex characters>","round_index":0}}`.
This input must match a server-reserved generation attempt. It generates exactly
one batch using the saved specification, selected rules, and prior evidence.
Each response is recorded before validation, with up to two corrective retries.
The backend validates and atomically commits the batch and its source gates.
This mode never claims a copilot run, replans, evaluates, ranks with Sys1, finishes
the run, extracts rules, or approves. The per-attempt credential only permits
run/Playbook reads, generation-call recording, and progress recording for its
reserved attempt. The workbench still controls
when to evaluate and when to submit a human review decision.

Candidate generation uses Harness's public `ctx.model.stream()` on the configured
primary Flash model. The plugin forwards text deltas to
`POST /runs/{id}/generation-progress`; the first delta is sent immediately and
subsequent deltas are coalesced to limit ledger writes. Attempt IDs and sequences
separate retries and reject late updates. The backend serves replayable previews
over `GET /runs/{id}/stream`, with reconnect/polling recovery in the workbench.
Only a complete validated batch becomes submitted, gated candidates. Interrupted
drafts remain visible with evaluation disabled. Older test contexts without the
stream port retain the buffered side-call path; supported Harness runtimes use
the live stream. No Harness core changes or provider credentials in the plugin
are required.

The workbench also invokes this loop with `{"kernelbench_ranking_run_id":"..."}` after manual GPU evaluation when Sys1 is enabled. This mode reads the saved run and ranks only candidates with complete passing benchmark evidence. It performs no planning, generation, GPU execution, finishing, or approval. The backend supplies a ranking-only credential limited to that run's read, Sys1 model-call, and ranking endpoints.
