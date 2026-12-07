# @kernelbench/optimization

Local Agnes Harness plugin for the KernelBench backend. This package exposes the backend actions as Harness tools, registers the kernel optimization Skill, and provides the `kernelbench.optimization` loop.

The plugin calls only the loopback Python API. It does not execute generated code. Candidate submission, evaluation, and review are separate actions; the API sends candidate source only to the isolated Modal GPU Sandbox for execution.

Set the primary Agnes Harness model to `agnes-3.0-pro`. Set `AGNES_GENERATOR_SELECTOR` to the exact account route/model selector for `agnes-3.0-flash`, and make that model available to child agents in the active Harness profile. The loop checks the selected primary model and requires the generator selector to end in `/agnes-3.0-flash`; the Harness child-agent service enforces the session's model allowlist when generation starts. `examples/profile.json` shows the profile shape; replace its example account selector with the route from your Harness account.

Activate from the project workspace with:

```bash
node /path/to/agnes-harness/agnes.mjs dev .agh/plugins/optimization
```

Select provider `kernelbench.optimization` as the loop in the Agnes Harness profile. The planner produces the validated run specification and refinement strategies; the Flash child agent writes three candidates per round; Python applies the pre-compile gate and Modal verifies/benchmarks them. Review and approval stay separate from optimization.

The packaged Harness skill is at `skills/kernelbench-optimization/SKILL.md`. It documents execution boundaries, evidence requirements, and the Dev/held-out split. The package manifest is `agnes.plugin.json`.

Set `KERNELBENCH_API_URL` only when the backend is not using its default `http://127.0.0.1:8765` address. The Agnes Harness model account must provide Agnes 3.0 Flash for candidate generation and Agnes 3.0 Pro for planning. The installed model routes and credentials remain in Agnes Harness; this plugin never reads or stores API keys.
