# Local runtime verification

Verified on 2026-12-27 in `C:\Users\Aman\OneDrive\Desktop\KernalBench`.

## Runtime map

- Frontend: `server.py` on `http://127.0.0.1:4174`. React assets are compiled by `npm run build`; the Python server serves them and proxies `/api/*` to the backend and `/layer-b/*` to Layer B.
- KernelBench backend: `kernelbench.api:app` in Ubuntu WSL on port 8767. Owns authentication, run specifications, source gates, model calls, evaluations, approval rules and append-only ledger events. This local session uses `/home/aman/.local/share/kernelbench/kernelbench.sqlite3`, copied using SQLite backup from the initial Windows demo database. The WSL launch uses Uvicorn's `--env-file .env`.
- Layer B: `layer_B.web:app` on port 4175. An independent LangGraph trace diagnosis, patch, replay and review service. Its `/agnes/` frontend is distinct from the Agnes Harness runtime. It does not load the root `.env` automatically.
- Harness checkout: `/home/aman/src/agnes-harness` in Ubuntu WSL, commit `90b6dc622`, with Web on port 4177. Uses Node 24.20.0 through mise and pinned pnpm 10.34.5. Its plugin is copied from `.agh/plugins/optimization` to the Linux demo workspace `/home/aman/workspaces/kernelbench-demo`, linked to the checkout's runtime dependencies. The Windows-mounted workspace failed the Harness workspace isolation probe; the Linux demo workspace passed without weakening isolation. Build output and temporary files stay on the Linux filesystem.

## Harness workflow

The plugin registers nine tools and the `kernelbench.optimization` loop. Planning and generation require Agnes 3.0 Flash. The planner creates a run specification; the child model generates three candidates per round; the backend gates source, dispatches GPU evaluation, and records results. Refinement uses previous evidence. Optional Sys1 ranking follows correctness checks. Human review and promotion remain separate actions.

Harness needs its own saved model account and exact route selector in `AGNES_GENERATOR_SELECTOR`. Workbench HTTP generation instead uses backend `AGNES_API_KEY`. These settings are distinct. The example profile must select the actual route as primary and child model and select `kernelbench.optimization` as loop provider.

Backend authentication is enabled. The plugin and CLI now accept `KERNELBENCH_API_TOKEN` containing a valid KernelBench session JWT, sent as a Bearer token. Sessions expire after one hour. Model API keys do not authenticate the local backend.

## Modal execution path

`ModalSandboxRunner.evaluate` requires the SDK, local Modal authentication and `KERNELBENCH_MODAL_IMAGE`. It looks up the configured Modal app and named image, creates a fresh sandbox with the selected GPU, CPU, memory and timeout, blocks network access, and passes no Modal secrets. It copies the job JSON and `modal_entry.py` through the SDK filesystem API and executes the evaluator. A `finally` block terminates the sandbox after evaluation; an idle sandbox is not expected between jobs.

The image Dockerfile pins PyTorch 2.6.0 / CUDA 12.4 and Triton 3.2.0. The evaluator runs random, zero and large-magnitude inputs for each shape and benchmarks only passing shapes. It returns GPU/runtime metadata and timing samples. The trusted backend attaches sandbox ID and execution settings and persists the evaluation.

Installed Modal SDK 1.7.1 exposes `Image.from_name`, `Sandbox.filesystem` and `Sandbox.wait_until_ready`, which this implementation uses. SDK compatibility checks do not prove a live GPU execution.

## Evidence collected

- `npm run build`: passed.
- `npm run test:agnes`: 32 passed.
- Backend tests with explicit local SQLite configuration: 26 passed, 1 PostgreSQL integration test skipped because no `TEST_DATABASE_URL` was supplied.
- Layer B tests: 25 passed.
- Bridge tests with the actual backend contract enabled: 6 passed.
- Layer B offline demo: all four fault scenarios improved from 0 to 1 pass rate; four simulated demo approvals. This is deterministic offline evidence, not live model evidence.
- Backend health returned `status=ok`; frontend, backend and Layer B listeners were observed on 4174, 8765 and 4175.
- Authenticated CLI read of the saved run passed using a session Bearer token.
- Browser login, connected overview and candidate details were verified in the side preview.
- Demo run `run-4c10c05bce62`: manually supplied identity candidate passed the source gate. Evaluation returned HTTP 503 with an explicit missing Modal image message. Replay returned its recorded evidence. Details: `artifacts/local-demo-result.json`.

## Live end-to-end results

After the user configured Modal authentication and the Agnes API key, both live paths passed:

- Workbench API run `run-2b7329ecf6f6`: Agnes generated three source-gate-passing candidates. The first was evaluated on a Tesla T4 in Modal sandbox `sb-nqAmRtkxHOQYQ1pwfuSTyG`. All nine correctness checks passed for shapes 1025, 65537 and 1048576. Speedups were 2.737x, 1.717x and 3.023x. The result and replay are saved in `live-modal-evaluation.json` and `live-modal-replay.json`; the benchmark page was verified in the side preview.
- Harness loop run `run-79ab54ef6a8c`: session `agnes:local:local-dev:cli:loop:4497b3c7-0ba2-482b-9c82-8f38e18e016b` completed with exit code 0. Planning, generation, source gates, three Modal GPU evaluations and run completion were recorded in the backend ledger. All three candidates passed on shapes 1025 and 65537. The best candidate was `run-79ab54ef6a8c-candidate-c9e0d2f4`, with median speedup 2.348543x (per-shape 3.041457x and 1.655629x). Total recorded evaluation elapsed time was 43.887 seconds. No human approvals were recorded. The loop stopped awaiting review. See `harness-loop-result.txt`, `harness-modal-run.json` and `harness-modal-replay.json`.
- The named image `kernelbench-gpu:latest` was published as `im-rD1n6wNO92b2tOYONxoakH`, with PyTorch 2.6.0+cu124 and Triton 3.2.0. The Windows image CLI raised a console encoding error after publication; the named-image listing and successful sandbox evaluation independently confirmed publication.
- The first single-step Harness attempt ended before run creation. Its resume was refused as an unknown workflow outcome. The session export and backend ledger were inspected to establish that it had created no backend run before a fresh attempt was started with a sufficient step allowance.

The ignored `.env` now selects Modal and `kernelbench-gpu`, and records `AGNES_GENERATOR_SELECTOR=account-kernelbench-agnes/agnes-3.0-flash` plus `KERNELBENCH_API_URL=http://127.0.0.1:8767`. The Harness account was configured through its supported configuration API using the user's local Agnes key. The key remains in local credential storage and is not included in this report. `scripts/configure-harness-account.py` provides that setup for a fresh account and refuses to overwrite existing accounts. `scripts/serve-harness-local.py` logs into the backend using process-provided `KERNELBENCH_LOGIN_EMAIL` and `KERNELBENCH_LOGIN_PASSWORD`, retains the session token only in process memory, links the Linux plugin and starts Harness. Restart the daemon after refreshing its one-hour session token.

## Changes made during this verification

- Normalized the two Harness shell scripts to LF and added `*.sh text eol=lf` to `.gitattributes` to prevent WSL `pipefail` failures.
- Added optional session Bearer authentication to the Harness plugin and CLI, with a plugin request contract assertion.
- Added `scripts/local-demo-check.py` to exercise authenticated run creation, candidate submission, evaluation and replay through the frontend bridge. It records configuration failures without presenting them as successful GPU work.
- Installed the repository dependencies and WSL build prerequisites. Existing unrelated worktree changes were preserved.

## WSL runtime follow-up

Windows-to-WSL backend reachability was verified on port 8767; WSL loopback cannot reach the former Windows backend on port 8765. The frontend bridge now targets 8767 and the original Windows backend has been stopped. SQLite files on the Windows mount produced a disk I/O error in WSL, so the ledger and auth databases were copied using SQLite backup into the WSL Linux filesystem. Authenticated login and the existing demo run were verified after migration. Future writes go to that WSL copy.

Restart the WSL backend after credential edits. It points `MODAL_CONFIG_PATH` at `/mnt/c/Users/Aman/.modal.toml`, allowing Modal setup from Windows. `KERNELBENCH_API_URL=http://127.0.0.1:8767` and the backend session token were loaded into the Harness daemon process for the successful loop.

Harness `npm run check`: TypeScript build and request contract test passed, including session Bearer header forwarding.

## Restart commands for this machine

From PowerShell, start the frontend with `.venv\Scripts\python.exe server.py --backend http://127.0.0.1:8767 --port 4174` and Layer B with `layer_B\.venv\Scripts\python.exe -m uvicorn layer_B.web:app --host 127.0.0.1 --port 4175`.

For the backend, enter Ubuntu with `wsl -d Ubuntu` and run:

```bash
cd /mnt/c/Users/Aman/OneDrive/Desktop/KernalBench
DATABASE_URL= \
KERNELBENCH_DB=/home/aman/.local/share/kernelbench/kernelbench.sqlite3 \
MODAL_CONFIG_PATH=/mnt/c/Users/Aman/.modal.toml \
/home/aman/.venvs/kernelbench/bin/python -m uvicorn kernelbench.api:app \
  --env-file .env --host 127.0.0.1 --port 8767
```

For Harness, use a second Ubuntu shell, set `KERNELBENCH_LOGIN_EMAIL` and `KERNELBENCH_LOGIN_PASSWORD` in that process to your local KernelBench login, then run:

```bash
/home/aman/.venvs/kernelbench/bin/python \
  /mnt/c/Users/Aman/OneDrive/Desktop/KernalBench/scripts/serve-harness-local.py
```

The launcher uses the Linux demo workspace by default; set `KERNELBENCH_HARNESS_WORKSPACE` to another Linux workspace if desired. It copies the current optimization plugin there and links its Harness dependencies. Stop the existing Harness Web launcher and daemon before relaunching to refresh the session token. It does not copy the full application checkout; the plugin communicates with the backend ledger through the loopback API.

The final Harness diagnostics returned `ok` for all eleven checks, including accounts and command isolation. All four evaluation sandboxes were polled after completion and returned terminal exit code 137 following the runner's explicit termination. Modal GPU jobs are created on demand and do not remain idle between evaluations. The final Harness launcher was refreshed after the waiting interval to renew its one-hour backend session.
