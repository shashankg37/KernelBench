---
name: kernelbench-optimization
description: Safely plan, generate, verify, benchmark, replay, and review Triton kernel candidates with KernelBench.
---

# KernelBench optimization

Use the `kernelbench.optimization` workflow for end-to-end kernel optimization. Agnes 3.0 Flash handles both planning and candidate generation.

## Safety and evidence

- Treat all generated Python/Triton source as untrusted input.
- Keep `kernel(x)` as a plain Python host wrapper. Compute launch grids with `triton.cdiv(...)`; call `tl.*` functions only inside `@triton.jit` device functions.
- Generated candidate code runs only in the authenticated Colab GPU worker, never in the Harness process or backend service. The worker is not a hardened sandbox; only use candidates from trusted workflows.
- Trust correctness and performance only when recorded Colab GPU verification and benchmark results support them.
- When enabled and configured, Sys1 ranks candidates only after deterministic GPU verification, and only candidates that passed correctness are eligible for its ranking. Sys1 never changes correctness or measured performance results; the fallback ordering uses measured median speedup.
- Keep run creation, candidate submission, evaluation, and human approval as separate decisions.
- Never approve, reject or promote a kernel on behalf of a human. No kernel approval tool exists. Direct the human to the backend review endpoint or workbench review controls.
- For a confirmed copilot run, consume the saved plan verbatim. Never replan its shapes, dtype, tolerances, GPU or budget, create a replacement run, or replay a claimed workflow.
- A candidate may be approved only after verification passes and its measured median speedup is greater than 1.0x.
- Keep development and held-out evidence separate. Never derive reusable rules from held-out results.
- Stop and report a setup error if either required Agnes model route is unavailable. Never silently substitute a model.

## Workflow

1. Describe the operator, reference behavior, shapes, dtype, and tolerance to the planner.
2. Review the generated RunSpec and keep budgets within the backend limits.
3. Let Flash generate candidates and let the Colab T4 worker verify and benchmark them.
4. Present the ledger evidence for a human to record an approval decision.
5. Full Dev runs automatically extract Playbook proposals, execute backend-created control/rule pairs on the trusted held-out suite, and ask the backend to promote or revert each rule. Respect the configured rule count and each saved GPU budget. Held-out runs never extract rules. Promotion requires complete measurements and no operator, shape, or iterations-to-first-correct regressions.

Use `{"kernelbench_playbook_validation":{"run_id":"run-...","rule_id":"pb-..."}}` as loop input to validate an existing Dev proposal or continue a pending campaign. Reuse completed children and terminal campaign decisions. Stop for inspection if a child was claimed without finishing. Never supply replacement held-out specifications, manually invented metrics, or additional rules in an enabled arm. Configuration and infrastructure failures leave the rule unpromoted. Campaign decisions affect Playbook rules only; kernel review still requires a human.

Use the read-only `kernelbench_get_run`, `kernelbench_replay_run`, and `kernelbench_get_playbook` tools to inspect evidence. Mutating tools require Harness approval; evaluation uses the configured Colab T4 runtime.
