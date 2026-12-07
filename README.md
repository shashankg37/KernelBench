# KernelBench backend

This repository is the CLI-first backend for the Self-Improving Kernel Optimization Workbench. Agnes Harness coordinates agent work; the Python service owns the optimization ledger; generated kernels execute in GPU-enabled, network-blocked Modal Sandboxes.

## Local development in WSL2

The project is being developed from Windows, but run the backend and Agnes Harness in WSL2 Linux. Agnes Harness currently documents maintained checks for macOS/Linux and says Windows has not been tested end to end.

Install the Harness build prerequisites in WSL2 first, including `mise`, `git`, and native build tools. The Agnes Harness checkout pins Node.js 24.20 in `.node-version`; the Windows Node installation is not shared with WSL2.

```bash
cd /mnt/c/Users/shash/Desktop/Projects/KernelBench
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[modal,dev]'
cp .env.example .env
set -a; source .env; set +a
```

Authenticate Modal in WSL2 with `modal setup`. Configure an Agnes AI account in Agnes Harness and select the exact `agnes-3.0-flash` and `agnes-3.0-pro` model routes. Keep API keys in the Harness credential store or Modal's credential store; do not put them in `.env` or the ledger.

Set `AGNES_GENERATOR_SELECTOR` in `.env` to the Harness account route/model selector (for example, `agnes-account/agnes-3.0-flash`) and allow it for child agents. In the Harness profile, select `agnes-3.0-pro` as the primary model and `kernelbench.optimization` as the loop provider. The sample profile is `.agh/plugins/optimization/examples/profile.json`; replace its example account selector with the route from your Harness account. The plugin skill is `.agh/plugins/optimization/skills/kernelbench-optimization/SKILL.md`.

Sys1 risk scoring and candidate ranking are optional. To enable them, set `KERNELBENCH_SYS1_ENABLED=true` and `AGNES_SYS1_ROUTE` to the granted Agnes Sys1 route in the Harness side-call catalog. The loop records each call and decision in the append-only run ledger; deterministic AST rules remain authoritative, and an unavailable or invalid Sys1 response falls back to rule-only ordering. A Sys1 `discard` is deferred from automatic compilation but remains force-runnable through the candidate evaluation API.

Build the pinned GPU image once:

```bash
modal image build -t kernelbench-gpu -f modal/Dockerfile .
echo 'MODAL_IMAGE_NAME=kernelbench-gpu' >> .env
```

Install Agnes Harness from its source checkout (it is a developer preview and its package is not published to npm):

```bash
mkdir -p ~/src
git clone https://github.com/AgnesAI-Labs/agnes-harness.git ~/src/agnes-harness
cd ~/src/agnes-harness
mise install
mise exec -- node tools/toolchain/run.mjs install --frozen-lockfile
mise exec -- node tools/toolchain/run.mjs --filter @agnes/cli build:local
node tools/toolchain/run.mjs exec tsc -b packages/plugin-runtime/tsconfig.json packages/protocol/tsconfig.json
node agnes.mjs serve
```

In another WSL2 terminal, from the KernelBench repository, activate the local plugin and start the API:

```bash
cd /mnt/c/Users/shash/Desktop/Projects/KernelBench
source .venv/bin/activate
set -a; source .env; set +a
bash .agh/plugins/optimization/scripts/link-harness-deps.sh ~/src/agnes-harness
npm run check --prefix .agh/plugins/optimization
node ~/src/agnes-harness/agnes.mjs dev .agh/plugins/optimization
kernelbench serve
```

Open an Agnes Harness session with the planner route set to Agnes 3.0 Pro. The plugin exposes tools to create/read/replay runs, submit an Agnes 3.0 Flash candidate, evaluate it in Modal, and record the reviewer decision. Mutating Harness tools ask for Harness approval; the separate kernel promotion decision is recorded in the KernelBench ledger.

## CLI

```bash
kernelbench ready
kernelbench run create --spec examples/run-spec.json
kernelbench run show RUN_ID
kernelbench run replay RUN_ID
kernelbench candidate submit RUN_ID --code candidate.py --strategy 'fused elementwise kernel'
kernelbench candidate evaluate RUN_ID RUN_ID-candidate-001
kernelbench approve RUN_ID approve --candidate-id RUN_ID-candidate-001 --reviewer 'name'
kernelbench playbook show --active-only
kernelbench playbook propose --file proposal.json
kernelbench playbook validate --file heldout-pairs.json
```

Candidate files must define a callable `kernel(x)` that accepts and returns a CUDA tensor. The reference file in the run specification defines `reference(x)`. Both run only inside the Modal sandbox. The evaluator checks random, zero, and large-magnitude inputs for each configured shape; benchmarks only candidates that pass all checks.

The local API binds to loopback by default. It exposes `GET /health`, `GET /ready`, `POST /runs`, `GET /runs/{id}`, `GET /runs/{id}/replay`, candidate submission/evaluation, planner-output recording, run completion, and `POST /runs/{id}/approval`. SQLite events are append-only; approval is refused unless the pre-compile gate passed, the latest candidate evaluation passed, and the median per-shape speedup exceeds 1.0x.

After Dev runs, Agnes 3.0 Pro can propose Playbook rules with Dev evidence links. The backend rejects held-out evidence at proposal time. A candidate rule is injected into a run only when selected in `playbook_rule_ids`; validation requires paired, configuration-matched runs on at least two distinct held-out operators. The backend activates the rule only when aggregate speedup improves without per-shape or iteration regressions. Rule proposals and validation decisions are append-only.

## Current boundary

This foundation includes the single-run ledger/API/Modal candidate evaluation path, the Agnes Harness multi-round Flash generation and Pro refinement loop, approval tools, Dev-only Playbook proposals, and paired held-out rule validation. Local tests validate the service and ledger; the live Agnes account routes and Modal GPU still need to be configured in WSL2.
