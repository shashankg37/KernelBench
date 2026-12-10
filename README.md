# KernelBench backend

This repository is the CLI-first backend for the Self-Improving Kernel Optimization Workbench. Agnes Harness coordinates agent work; the Python service owns the optimization ledger; generated kernels execute on a user-started Google Colab T4 worker.

## Local development in WSL2

The project is being developed from Windows, but run the backend and Agnes Harness in WSL2 Linux. Agnes Harness currently documents maintained checks for macOS/Linux and says Windows has not been tested end to end. Keep the Harness checkout and build output under the WSL Linux filesystem (`~/src` and `~/.cache`), even when this project is under `/mnt/c`; the GLIBC 2.28 native builder cannot reliably use temporary output on a Windows-mounted directory.

From WSL2 Ubuntu, run the repository setup script once. It installs the pinned Node version through `mise`, installs Harness dependencies, enables the GLIBC 2.28 native builder through Docker or Podman, builds Harness, links the local plugin, and checks it:

```bash
cd /mnt/c/Users/shash/Desktop/Projects/KernelBench
bash scripts/setup-harness-wsl.sh
```

The script uses `~/src/agnes-harness` for the checkout and `~/.cache/kernelbench-harness` for temporary build output by default. Both stay on WSL's Linux filesystem, and the home directory allows the rootless GLIBC builder to execute its compiler. Set `AGNES_HARNESS_ROOT` or `KERNELBENCH_HARNESS_TMPDIR` to use different Linux-side paths. Start the plugin with `bash scripts/setup-harness-wsl.sh run`; that loads `.env` into the Harness process.

```bash
cd /mnt/c/Users/shash/Desktop/Projects/KernelBench
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]'
cp .env.example .env
set -a; source .env; set +a
```

The default GPU backend is the existing notebook worker. Open `colab/kernelbench_colab_t4.ipynb` in Google Colab, select a T4 GPU runtime, and run its cells. Upload `backend/kernelbench/colab_eval.py` when prompted, provide a shared random token and an ngrok authtoken, then copy the printed HTTPS worker URL. In `.env`, set `KERNELBENCH_COLAB_WORKER_URL` and the same `KERNELBENCH_COLAB_WORKER_TOKEN`; `kernelbench ready` checks the authenticated worker and confirms its GPU. Colab runtimes are temporary, so restart the notebook and update the URL when the session expires.

Alternatively, use Google's Colab CLI to provision a fresh T4 for each evaluation. On Linux or macOS, install `google-colab-cli` (`uv tool install google-colab-cli` or `pip install google-colab-cli`) and set `KERNELBENCH_EXECUTION_BACKEND=colab_cli` in `.env`. The `colab` executable must be on PATH; set `KERNELBENCH_COLAB_CLI` if it has another name. Set `KERNELBENCH_COLAB_CLI_AUTH=oauth2` for the CLI's keyring-backed login, or `adc` to use Google Application Default Credentials. For `adc`, set `GOOGLE_APPLICATION_CREDENTIALS` to the local ADC JSON file; on WSL, a Windows Cloud SDK ADC file can be referenced through `/mnt/c/...`. This path does not require the notebook worker URL or token. `kernelbench ready` reports readiness for all paths and checks the selected backend. Set `KERNELBENCH_EXECUTION_BACKEND=colab` to continue using the notebook worker.

For isolated Modal GPU execution, install the optional SDK with `python -m pip install -e '.[modal]'` and authenticate the trusted backend process with `python -m modal setup` (or `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET`). From the repository root, build and publish the pinned image with `python -m modal image build --name kernelbench-gpu -f modal/Dockerfile .`, then set `KERNELBENCH_EXECUTION_BACKEND=modal` and `KERNELBENCH_MODAL_IMAGE=kernelbench-gpu` in `.env`. `KERNELBENCH_MODAL_GPU` selects the GPU (default `T4`); `KERNELBENCH_SANDBOX_TIMEOUT`, `KERNELBENCH_SANDBOX_CPU` and `KERNELBENCH_SANDBOX_MEMORY_MIB` set per-sandbox limits. Each evaluation gets a fresh `modal.Sandbox` with network blocking enabled, no secrets, and a fixed timeout. The reference and candidate are verified and benchmarked together inside that sandbox. The existing Colab worker and `colab_cli` paths remain available by selecting their backend. Modal SDK and account availability are required for a live GPU run.

Configure Agnes 3.0 Flash in Agnes Harness for planning and candidate generation. Sign in or configure the model account in Harness, then set its exact route in the ignored `.env` file; the plugin uses Harness model access and does not need an Agnes API key in this project.

Set `AGNES_GENERATOR_SELECTOR` in `.env` to the Harness account route/model selector (for example, `agnes-account/agnes-3.0-flash`) and allow it for child agents. In the Harness profile, select `agnes-3.0-flash` as the primary model and `kernelbench.optimization` as the loop provider. The sample profile is `.agh/plugins/optimization/examples/profile.json`; replace its example account selector with the route from your Harness account. The plugin skill is `.agh/plugins/optimization/skills/kernelbench-optimization/SKILL.md`.

Sys1 risk scoring and candidate ranking are optional. To enable them, set `KERNELBENCH_SYS1_ENABLED=true` and `AGNES_SYS1_ROUTE` to the granted Agnes Sys1 route in the Harness side-call catalog. The loop records each call and decision in the append-only run ledger; deterministic AST rules remain authoritative, and an unavailable or invalid Sys1 response falls back to rule-only ordering. A Sys1 `discard` is deferred from automatic compilation but remains force-runnable through the candidate evaluation API.

The project setup script replaces the manual Harness checkout/build/link steps. In another WSL2 terminal, activate the Python environment and start the backend with `kernelbench serve`.

Open an Agnes Harness session with the planner route set to Agnes 3.0 Flash. The plugin exposes tools to create/read/replay runs, submit an Agnes 3.0 Flash candidate, evaluate it on the Colab T4, and record the reviewer decision. Mutating Harness tools ask for Harness approval; the separate kernel promotion decision is recorded in the KernelBench ledger.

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

Candidate files must define a callable `kernel(x)` that accepts and returns a CUDA tensor. The reference file in the run specification defines `reference(x)`. Both run on the T4 inside the Colab worker. The ngrok URL and shared token authenticate access, but the Colab worker is not a hardened sandbox: only evaluate candidates from trusted workflows. The evaluator checks random, zero, and large-magnitude inputs for each configured shape; benchmarks only candidates that pass all checks.

The local API binds to loopback by default. It exposes `GET /health`, `GET /ready`, `POST /runs`, `GET /runs/{id}`, `GET /runs/{id}/replay`, candidate submission/evaluation, planner-output recording, run completion, and `POST /runs/{id}/approval`. SQLite events are append-only; approval is refused unless the pre-compile gate passed, the latest candidate evaluation passed, and the median per-shape speedup exceeds 1.0x. Modal's Sandboxes provide an isolation boundary for generated code; continue to keep credentials in the trusted orchestrator and do not mount secrets or network access into the candidate sandbox.

After Dev runs, Agnes 3.0 Flash can propose Playbook rules with Dev evidence links. The backend rejects held-out evidence at proposal time. A candidate rule is injected into a run only when selected in `playbook_rule_ids`; validation requires paired, configuration-matched runs on at least two distinct held-out operators. The backend activates the rule only when aggregate speedup improves without per-shape or iteration regressions. Rule proposals and validation decisions are append-only.

## Current boundary

This foundation includes the single-run ledger/API/Colab T4 candidate evaluation path, the Agnes Harness multi-round Flash generation and Flash refinement loop, approval tools, Dev-only Playbook proposals, and paired held-out rule validation. The backend integration and Colab worker notebook are implemented; a live Colab session, ngrok URL, and shared token are required for GPU evaluations.

## Frontend preview

The AgnesAI landing page and sign-in preview are static files at the repository root. From the repository root, run `python -m http.server 4173` and open `http://127.0.0.1:4173/`. The sign-in page is a visual preview; provider authentication is not connected to the backend.
