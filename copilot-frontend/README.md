# KernelBench AI copilot frontend

React + TypeScript workspace styled from the supplied copilot reference.

```powershell
npm install
npm run dev
```

Open http://127.0.0.1:5180. Build with `npm run build`.

The repository's root `vercel.json` installs and builds this directory and
publishes `copilot-frontend/dist`. The production root and legacy `/workbench/`
links open this app. Requests under `/api` proxy to the AWS backend before the
SPA fallback, and `?run=...` links restore the saved run after sign-in.

Run `node scripts/verify.mjs` with the dev server running and Microsoft Edge installed to exercise the frontend against isolated API fixtures. This covers desktop and 390px mobile rendering, account sign-in, generation, evaluation, source persistence and invalid input validation. It does not execute a GPU workload or create live backend records.

## Backend connection

Development requests to `/api` proxy to the existing local frontend/API service at `http://127.0.0.1:4174`. Set `KERNELBENCH_PROXY_TARGET` in `.env` to change that proxy. This target must accept `/api/*` paths. If connecting directly to FastAPI, change the Vite proxy to strip `/api`, or use a deployed same-origin reverse proxy. `VITE_API_BASE_URL` can override the browser's API base URL (CORS must permit the frontend origin for cross-origin targets).

The client uses the existing `/health`, `/overview`, `/runs`, `/runs/{id}`, `/runs/{id}/generate`, and candidate `/evaluate` endpoints. Cookies accompany requests. No API keys belong in the frontend. No backend files were modified or copied.

The reference operator is stored in localStorage. Run history and candidate data come from the backend. Generation creates a real backend run; evaluation executes the selected kernel on the backend's configured GPU. The UI labels active GPU/model configuration as unverified, because it has not queried a runtime configuration endpoint. Prompt text is kept in the current conversation; the backend generation endpoint accepts only a round index and generates using reference code and run configuration. No fabricated model replies or benchmark data are presented. Stopping a generation stops waiting locally; it cannot cancel work already accepted by the server.

The provided sample is a starting source file, not a claim of backend execution support. Adapt its entrypoint/inputs to your backend evaluator before benchmarking.

## Live end-to-end verification

The backend checkout for this installation is `E:\Hackathon\KernelBench__`.
Its frontend bridge listens on 4174 and forwards `/api/*` to the API on 8765.
This workspace's `.env` connects Vite on 5180 to that bridge. Start the existing
services with `E:\Hackathon\KernelBench__\scripts\start-copilot.ps1`, then run
`npm run dev` here.

With the services running, `npm run verify:live` uses Microsoft Edge to create
a test account, query authenticated runtime readiness, generate three real
Harness candidates for a small ReLU operator, and verify/benchmark the first
candidate across shapes 128, 1024 and 513 on the configured GPU. This makes
real model/GPU calls and persists a smoke-test account and run. It writes
`artifacts/live-e2e.json` and `artifacts/live-e2e.png`; it exits nonzero on failure.
Override `KERNELBENCH_FRONTEND_URL` to test another frontend address.

`npm run verify` is the separate fixture-based UI check; it does not prove
backend, Harness, or GPU availability. `npm run build` checks the production build.
