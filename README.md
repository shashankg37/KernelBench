# KernelBench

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

See [production verification](docs/production-verification.md) for local checks
and deployment acceptance steps.

KernelBench coordinates Agnes Harness, the Python optimization ledger and GPU evaluation workers.

## Local workbench

Run the entire stack inside WSL2 Linux. Keep the Harness checkout and build output on the Linux filesystem.

From the repository in WSL:

```bash
bash scripts/setup-harness-wsl.sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]'
cp -n .env.example .env
```

Configure the Agnes account and primary/child Flash routes in your Harness profile. Set AGNES_GENERATOR_SELECTOR in .env to the granted route. The launcher defaults to the local-dev profile; set KERNELBENCH_HARNESS_PROFILE to use another profile. Configure the selected GPU backend in .env. Keep credentials out of version control.

Start the stack from the repository in WSL.

```bash
KERNELBENCH_PYTHON="$PWD/.venv/bin/python" bash scripts/setup-harness-wsl.sh run
```

Open http://127.0.0.1:4174/workbench/. The launcher starts the API, waits for health, starts the frontend, activates the local plugin and opens the Harness session. Ctrl+C stops the processes it started. Harness manages its daemon separately. Existing listeners cause startup to fail without stopping them.

Useful launcher options include `--backend-only`, `--services-only`, `--without-frontend`, `--frontend-port 4174` and `--activate-only`. Pass options after `run`. KERNELBENCH_API_PORT in .env controls the API port. The launcher passes the same address to the frontend and plugin. The generated plugin runtime.json contains the API address and model route identifiers and is ignored by Git.

The bootstrap pins the Harness revision. To use another checkout, set AGNES_HARNESS_ROOT and AGNES_HARNESS_REVISION explicitly. The setup script leaves existing checkouts unchanged.

The notebook worker, Colab CLI and Modal are selectable through KERNELBENCH_EXECUTION_BACKEND. See .env.example for settings. Colab sessions require an active worker or CLI account as appropriate. Modal requires a published GPU image.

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

The KernelBench landing page and sign-in preview are static files at the repository root. From the repository root, run `python -m http.server 4173` and open `http://127.0.0.1:4173/`. The sign-in page is a visual preview; provider authentication is not connected to the backend.

Sign-in and all workbench pages use React for rendering, state, and interactions. The workbench root opens the optimization Overview; the former Home page has been removed from navigation. Edit their components in `frontend/` and run `npm ci` followed by `npm run build` to regenerate the pre-rendered HTML and `workbench/react-app.js`. The `.html` routes are kept for bookmarks and deep links. The Python servers serve the generated files directly. Use `server.py` when workbench views need the backend API. The build also compiles scoped Tailwind utilities for the Bklit charts and bundles Monaco with same-origin workers under `workbench/editor/`; no editor CDN is required. Code inputs use editable Monaco instances; recorded candidates and workspace evidence use read-only instances. Evaluation graphs compare measured latency and verified candidate speedups, using the latest fully passing evaluation for each candidate. Install chart source with `npx shadcn@latest add @bklit/line-chart`; registry configuration is in `components.json`, and chart source is in `frontend/components/charts/`.

## Connected frontend and model generation

Use the local workbench launcher above to start the connected frontend and API together.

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
