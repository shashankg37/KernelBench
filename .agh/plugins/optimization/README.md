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
