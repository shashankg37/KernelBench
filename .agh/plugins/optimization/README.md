# @kernelbench/optimization

Local Agnes Harness plugin for the KernelBench backend. This package exposes the backend actions as Harness tools, registers the kernel optimization Skill, and provides the `kernelbench.optimization` loop.

## Integration boundaries

The workbench launcher owns the API and frontend processes. It waits for their health endpoints before activating the plugin. Harness owns its daemon separately. The launcher writes `runtime.json` before activation and restores the previous file if activation fails.

`src/client.ts` owns runtime configuration and HTTP requests. `src/index.ts` registers tools and coordinates the workflow. The Python API owns run state and persists it through the ledger. The selected GPU runner performs evaluation and returns results to the API.

Candidate batches commit together with their validation events. Generation and evaluation use SQLite reservations to coordinate concurrent requests. Reservations are released after work completes and expire after a worker stops. The ledger and reservations must share the same database across API workers.

Run `npm run check` in this directory using the Harness Node installation after running the WSL setup script. Run `python -m pytest -q` from the repository root for the backend tests.

For a cross-language workflow check, set `KERNELBENCH_INTEGRATION_NODE` to the absolute path of the Harness Node executable and run `python -m pytest backend/tests/test_harness_integration.py -q` from the repository root in WSL. The test starts a temporary API and ledger and supplies simulated model and GPU responses.

For the complete local verification suite, run `bash scripts/verify-harness.sh` from the repository root in WSL. Add `--activate` to also update the installed local Harness plugin through the launcher. This option starts and stops the API and updates the configured Harness profile.

To rehearse the packaged API entry point, run `python scripts/verify-python-package.py` from the repository root. It builds a wheel, installs it into a temporary directory, and starts the API outside the checkout. Building may download Python build dependencies.

Run `python scripts/verify-frontend-build.py` after installing the root Node dependencies to rebuild and check the rendered workbench pages in a temporary copy.
Add `--check-workspace` to check that the checked-in generated assets match the fresh build.

The plugin calls only the loopback Python API. It does not execute generated code. Candidate submission, evaluation, and review are separate actions; the API sends candidate source to the authenticated Colab T4 worker.

Use `agnes-3.0-flash` as the only model for planning and candidate generation. Set the primary Agnes Harness model to Flash and set `AGNES_GENERATOR_SELECTOR` to its exact account route/model selector. Make Flash available to child agents in the active Harness profile. The loop checks both selections; `examples/profile.json` shows the profile shape. Replace its example account selector with the route from your Harness account.

Start the workbench from the repository root in WSL:

```bash
bash scripts/setup-harness-wsl.sh run
```

Select provider `kernelbench.optimization` as the loop in the Agnes Harness profile. The planner produces the validated run specification and refinement strategies; the Flash child agent writes three candidates per round; Python applies the pre-compile gate and the Colab T4 runner verifies/benchmarks them. When `KERNELBENCH_SYS1_ENABLED=true` and a granted `AGNES_SYS1_ROUTE` is configured, the loop calls Sys1 after verification and asks it to rank only candidates that passed the deterministic source gate and GPU correctness checks. The prompt includes measured timing and error evidence. Sys1 cannot change verification outcomes. If the call is unavailable or invalid, the loop records a measured-speedup fallback ordering. Review and approval stay separate from optimization.

### Recursive self improvement

Request RSI in the Harness prompt to enable `rsi_enabled` in the run specification. It defaults to false. In RSI mode the loop continues after the first measured gain, passing the best verified source and its benchmark evidence to subsequent rounds. Each round still generates three candidates and uses the normal gate and GPU verification. The iteration and GPU-time budgets bound the loop. The final recommendation retains the fastest verified candidate above baseline, subject to human approval.

For Dev runs, RSI also captures the fastest compatible verified candidate from completed prior Dev runs. The context is frozen in the run ledger before generation and includes the source run and candidate IDs. Compatibility requires the same reference, shapes, dtype, tolerances, and benchmark settings. Held-out and user runs never supply this memory. The existing Dev-only Playbook proposals and held-out validation process governs reusable rules across operators. RSI does not modify the Harness or verifier.

The packaged Harness skill is at `skills/kernelbench-optimization/SKILL.md`. It documents execution boundaries, evidence requirements, and the Dev/held-out split. The package manifest is `agnes.plugin.json`.

Set `KERNELBENCH_API_URL` only when the backend is not using its default `http://127.0.0.1:8765` address. Agnes Harness must provide Agnes 3.0 Flash for planning and candidate generation. The installed model route and credentials remain in Agnes Harness; this plugin never reads or stores API keys.
