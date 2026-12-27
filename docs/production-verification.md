# Production verification

## Repeatable local checks

From the repository root, with the KernelBench and Layer B Python environments
and the pinned Harness checkout configured as described in the README:

```bash
npm test
npm run build
python scripts/verify-frontend-build.py --check-workspace
python scripts/verify-python-package.py
bash scripts/verify-harness.sh
```

The Harness verifier uses separate Python environments. Set
`KERNELBENCH_PYTHON`, `LAYER_B_PYTHON` and `AGNES_HARNESS_ROOT` if they differ
from the defaults. It runs the API and Layer B tests, launcher smoke test,
cross-language workflow tests and plugin checks. The standalone Layer B plugin
test skips its live API case unless explicitly enabled. The Python integration
test runs that case against a temporary local API with a simulated model.

## Deployment acceptance

Run these checks in the actual deployment environment before relying on the
workbench for production decisions.

1. Start the services with the intended configuration and confirm the selected
   execution backend appears as configured in `/ready`.
2. Create a run with representative shapes, seeds, dtype and tolerances.
3. Generate candidates using the configured model and evaluate a passing
   candidate on the selected GPU. Check every shape and seed, timing samples,
   speedup and runtime metadata.
4. Review the result, download JSON and Markdown, reload the page and replay
   the recorded events. Confirm the evidence and decision persist.
5. Exercise a failed evaluation and an exhausted execution budget. Confirm
   neither can be approved without complete passing evidence.
6. For Playbook use, validate a rule with matched held-out pairs for two
   distinct operators. Confirm the outcome and any regressions are recorded.
7. For Layer B, complete diagnosis, patch replay and a reviewer decision using
   the intended integrations. Confirm the resulting version and evaluation
   remain visible after restarting the service.

Local tests simulate external model and GPU responses. They cannot establish
live provider availability, GPU timing accuracy or deployment persistence.
