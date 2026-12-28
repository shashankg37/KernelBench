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

## Manual workbench generation

The backend's `POST /runs/{id}/generate` launches the same headless loop with
`{"kernelbench_generation":{"run_id":"run-...","generation_id":"<32 hex characters>","round_index":0}}`.
This input must match a server-reserved generation attempt. It generates exactly
one batch using the saved specification, selected rules, and prior evidence.
Each response is recorded before validation, with up to two corrective retries.
The backend validates and atomically commits the batch and its source gates.
This mode never claims a copilot run, replans, evaluates, ranks with Sys1, finishes
the run, extracts rules, or approves. The per-attempt credential only permits
run/Playbook reads and generation-call recording. The workbench still controls
when to evaluate and when to submit a human review decision.

The workbench also invokes this loop with `{"kernelbench_ranking_run_id":"..."}` after manual GPU evaluation when Sys1 is enabled. This mode reads the saved run and ranks only candidates with complete passing benchmark evidence. It performs no planning, generation, GPU execution, finishing, or approval. The backend supplies a ranking-only credential limited to that run's read, Sys1 model-call, and ranking endpoints.
