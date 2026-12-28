# KernelBench backend

## AGNES observability prototype

Run `npm ci` and `npm run build:agnes`, then `python server.py --port 4174`.
Open `http://127.0.0.1:4174/agnes/` for the nine-screen agent observability
prototype. The existing KernelBench workbench remains at `/workbench/`.

The interface reads persisted Layer B records. Follow Failure Analysis → Generate
diagnosis → Propose patch → Run replay → human review. A reviewer name and an
explicit confirmation are required for approval. Approved versions, reviewer
decisions, and Playbook entries are stored by the service and survive a reload.
Unmeasured timing, unmetered cost, and unavailable model judge scores are labeled
as unavailable. Run `npm run test:agnes` for the frontend model checks.

All nine Layer B screens share the KernelBench layout with warm dark surfaces
and gold accents from the supplied UI reference. Charts use persisted records:
daily execution volume (UTC, latest 14-day window), failure concentration,
agent outcomes and executed tool calls, proposal/version status, and replay seed
comparisons. Hover and keyboard focus highlight tiles and chart rows; failure
bars open their supporting investigation. Agent/date filters scope trace charts;
status charts show stored records for the selected agent. Missing measurements
are not plotted as zero.

Trace columns support sorting and error-category filtering. Overview includes
recent persisted activity with links to its diagnosis, patch, evaluation or
version. Settings can save distinct replay seeds and the judge preference in
this browser; these preferences do not change server-side privacy or approval
policies. Regenerating a proposal retains prior revisions and uses the agent's
current baseline.

For connected data, run the same-origin Layer B launcher:

```powershell
.\layer_B\.venv\Scripts\python.exe -m uvicorn layer_B.web:app --host 127.0.0.1 --port 4175
```

Open `http://127.0.0.1:4175/agnes/`, or `/agnes/` on port 4174 through its
same-origin proxy. The workspace supports diagnosis, immutable draft edits, replay, human review, version
comparison, and Langfuse write-back retries. No sample records are inserted into
the connected service automatically. Register/ingest through its API or synchronize
configured Langfuse traces. `LocalIntelligence` means deterministic local diagnosis;
`AgnesIntelligence` uses the configured provider. Replay runs the local LangGraph
agent; its seeded timing is synthetic. Langfuse writes occur only after an explicit
approval when that integration is configured. See `layer_B/README.md` for provider
settings. Model API keys and integration credentials stay in the backend process.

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

Sys1 ranking is optional in the Agnes Harness optimization loop. To enable it, set `KERNELBENCH_SYS1_ENABLED=true` and `AGNES_SYS1_ROUTE` to the granted Agnes Sys1 route in the Harness side-call catalog. The loop first applies the deterministic source gate and GPU correctness evaluation, then sends only candidates that passed both checks plus their measured per-shape evidence to Sys1 for ranking. Sys1 cannot override correctness or timing evidence. Decisions and model calls are recorded in the append-only run ledger and shown in the candidate review list. If Sys1 is unavailable or returns an invalid response, verified candidates fall back to ordering by measured median speedup. The standalone workbench generation flow continues to use its deterministic checks and measured speedup ordering; it does not call Sys1 directly.

The project setup script replaces the manual Harness checkout/build/link steps. In another WSL2 terminal, activate the Python environment and start the backend with `kernelbench serve`.

Open an Agnes Harness session with the planner route set to Agnes 3.0 Flash. The plugin exposes tools to create/read/replay runs, submit an Agnes 3.0 Flash candidate, evaluate it on the Colab T4, and record the reviewer decision. Mutating Harness tools ask for Harness approval; the separate kernel promotion decision is recorded in the KernelBench ledger.

## CLI

### Frontend model generation

`POST /runs/{id}/generate` accepts `{"round_index":0}` and calls Agnes 3.0 Flash through its [documented Chat Completions API](https://wiki.agnes-ai.com/en/docs/agnes-30-flash). Set `AGNES_API_KEY` in the backend environment; `AGNES_API_BASE_URL` defaults to `https://apihub.agnes-ai.com/v1`. This optional HTTP path is separate from the existing Harness account/route integration. A Harness selector does not authenticate this API.

Generation records the prompt, model, response, and latency in the ledger before validating the response. It requires exactly three distinct candidate sources, submits them through the pre-compile gate, and returns the updated run. Malformed model output creates no candidates; its recorded call remains available for inspection. Previously used rounds and rounds beyond the iteration budget are rejected. Generation does not execute code or approve candidates: evaluation and review remain separate API actions. `/ready` reports `checks.http_generation.configured` without exposing credentials.

The browser uses these actions in sequence: create a run with PyTorch input, generate candidates, inspect their code and gates, evaluate a passing candidate on the GPU runner, then record the reviewer decision. Existing Agnes Harness tools and loops remain available.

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

The KernelBench landing page and sign-in preview are static files at the repository root. From the repository root, run `python -m http.server 4173` and open `http://127.0.0.1:4173/`. The sign-in page is a visual preview; provider authentication is not connected to the backend.

Sign-in and all workbench pages use React for rendering, state, and interactions. The workbench root opens the optimization Overview; the former Home page has been removed from navigation. Edit their components in `frontend/` and run `npm ci` followed by `npm run build` to regenerate the pre-rendered HTML and `workbench/react-app.js`. The `.html` routes are kept for bookmarks and deep links. The Python servers serve the generated files directly. Use `server.py` when workbench views need the backend API. The build also compiles scoped Tailwind utilities for the Bklit charts and bundles Monaco with same-origin workers under `workbench/editor/`; no editor CDN is required. Code inputs use editable Monaco instances; recorded candidates and workspace evidence use read-only instances. Evaluation graphs compare measured latency and verified candidate speedups, using the latest fully passing evaluation for each candidate. Install chart source with `npx shadcn@latest add @bklit/line-chart`; registry configuration is in `components.json`, and chart source is in `frontend/components/charts/`.

## Connected frontend and model generation

This combined checkout now contains the connected workbench and Python API. Its `.env` is the configuration source; the original pre-Colab settings are preserved locally in `.env.before-colab`. Both files are excluded from Git. The model key stays in the backend process.

On this machine, Colab CLI 0.8.1 and KernelBench dependencies are installed in Ubuntu 24.04 WSL under the `agnes` user. Google ADC is stored in that user's Linux home. Start the backend from PowerShell:

```powershell
wsl -d Ubuntu-24.04 -u agnes -- bash /mnt/e/Hackathon/KernelBench-sync/scripts/serve-colab.sh /mnt/e/Hackathon/KernelBench-sync
```

Start the frontend from this repository root:

```powershell
python server.py --backend http://127.0.0.1:8766 --port 4174
```

Open `http://127.0.0.1:4174/workbench/`. Create a run from PyTorch source and shapes, generate three candidates, inspect their source and gates, evaluate a passing candidate, then review its correctness/timings and record approval. Replay reads the ledger without executing GPU work.

`POST /runs/{id}/generate` accepts `{"round_index":0}`. Set `AGNES_API_KEY` in `.env`; `AGNES_API_BASE_URL` defaults to `https://apihub.agnes-ai.com/v1`, the [documented Agnes 3.0 Flash API](https://wiki.agnes-ai.com/en/docs/agnes-30-flash). This direct HTTP path is separate from the existing Agnes Harness plugin and account selector. Each model call is recorded before response validation. Invalid batches trigger at most two corrective retries and create no candidates unless the complete batch validates. All candidates then pass through the same pre-compile gate; duplicate top-level function names are rejected to prevent a wrapper from shadowing its Triton device function. Generation never evaluates or approves source automatically.

Checks: `python -m pytest backend/tests -q` and `python -m unittest discover -s tests -q`. Set `KERNELBENCH_SOURCE` to this checkout's absolute path to include the real backend bridge contract check. These automated checks do not call model APIs or start GPU jobs.

The full frontend flow was also verified live with Agnes 3.0 Flash and a Tesla T4: an unmodified model-generated affine ReLU candidate passed nine correctness checks and achieved 1.950×, 1.770×, and 2.891× speedups across three shapes. Test approval, replay, and persistence after reload were verified. See [the results and evidence](artifacts/model-flow-results.md).

The platform-style dashboard is at `/workbench/dashboard.html`. It shows recent runs saved in this browser and refreshed from the backend. Open a run to see its source, candidate evidence, and event stream in `/workbench/studio.html?run=<id>`. The existing `/workbench/` run console handles creation, generation, evaluation, and approval. Use `python server.py --port 4174` with the backend running for connected data.
## Authentication

Email registration and sign-in issue a one-hour JWT in an HttpOnly, SameSite Strict cookie.
Passwords use Argon2. Logout revokes the session in SQLite.
Authentication is enabled by default. All accounts currently share the existing workspace and run ledger.
Open registration is available, so deploy only for users who should access that shared workspace.
For HTTPS set `KERNELBENCH_COOKIE_SECURE=true` and configure a random
`KERNELBENCH_JWT_SECRET` of at least 32 characters. Without that setting, a secret is
generated once in the database beside the ledger at `<database_path>.auth`.
Back up that database with the ledger. Registration and login allow 30 attempts per IP
per 15 minutes. Behind the frontend bridge this limit is shared by its clients.
API tools can use the session JWT as a Bearer token. `KERNELBENCH_AUTH_ENABLED=false`
explicitly disables API protection for isolated development workflows.
# Google sign-in

Create a Google OAuth client of type Web application and add `http://127.0.0.1:4174` and `http://localhost:4174` as authorized JavaScript origins. Set `KERNELBENCH_GOOGLE_CLIENT_ID` in the backend environment and restart the backend. No client secret is needed for this Google Identity Services flow. For deployment add the HTTPS frontend origin and enable secure cookies. Existing email accounts must continue signing in with email; Google identities are not automatically linked by email.

