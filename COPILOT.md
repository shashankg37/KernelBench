# Embedded AI copilot

The assistant is a collapsed launcher in the bottom-right corner of the existing workbench. It opens a compact panel and does not replace any application screens. It is served by the existing frontend at **http://127.0.0.1:4174/workbench/** and uses the existing API port **8765**. The discarded standalone preview on port 5180 is not used.

The reference-led visual skin is in `frontend/copilot-reference.css`: a black-to-purple atmospheric gradient, a softly lit purple orb, a two-line greeting, and a rounded composer with Attach and Send pills. The compact logo still minimizes the panel. Voice input is not advertised because no voice feature is connected.

## Start the existing application

```powershell
.\scripts\start-copilot.ps1
```

Sign in through the existing sign-in page and open **Copilot**. It automatically attaches the current Python editor, the selected run, or your saved New optimization draft. A fresh workspace starts with the existing ReLU example, labeled in the composer and shown in the workspace editor, so you can try optimization without pasting code. Setup drafts persist across pages in this browser tab. Files can also be attached directly in the panel and take precedence over workspace context. Code sharing can be switched off for a message.

When the assistant prepares a plan, inspect or edit its shapes, precision, tolerances, rounds and GPU time budget. Check the GPU budget confirmation and click **Run optimization**. The existing Harness workflow generates candidates, applies gates, verifies correctness, benchmarks on the configured GPU, and queues eligible improvements for human review. After confirmation, the assistant follows recorded progress through Workspace, Candidates, and Evaluation & Benchmarks. The panel stays open across those page changes and displays the active workflow stage. Workspace, Candidates, and Evaluation pages also show a Working indicator for the backend workflow, even when chat is closed or the page is refreshed. It remains active through candidate generation and GPU evaluation, clears on completion or failure, and falls back to polling when the progress stream disconnects. Duplicate generation and evaluation actions are disabled while Copilot owns the running workflow. Direct generation and evaluation requests also appear as activity in chat. It never approves kernels automatically.

## Implementation

- `frontend/Copilot.jsx` and `frontend/copilot.css`: small non-modal corner widget, accessible controls, code attachments, plan editing, confirmation, live progress and results link.
- `frontend/copilot-context.js` and the existing `CodeEditor.jsx`: publish the current editor's source and focus to the assistant. On a run page, the backend reads that run's specification and evidence. Optimization uses the run's reference operator even when a candidate is being discussed.
- `backend/kernelbench/copilot_chat.py`: authenticated conversational endpoint using the existing configured model account. The model can prepare an optimization plan or read current-run evidence. The original copilot confirmation/execution path remains responsible for starting work.
- Conversations, code context, replies and tool audit events persist in the existing SQLite event ledger. Conversation reads and writes check the signed-in user. The browser keeps only the current conversation ID in session storage, so it can restore the conversation across existing workbench pages.
- `server.py` relays SSE incrementally on the existing same-origin `/api` proxy. The widget falls back to polling if its progress stream disconnects.

## Windows / WSL execution

This installation has its trusted Harness runtime in Ubuntu WSL. `scripts/harness-wsl.py` forwards run input and the run-scoped workflow token to that installed runtime. Model credentials remain in Harness's own credential store. `scripts/serve-copilot-backend.py` binds the existing API port to localhost and the private WSL virtual interface, so the WSL workflow can reach it; it does not open another port or bind all LAN interfaces.

`scripts/setup-copilot-harness.py` configures this local installation's existing model account and backend adapter. It refuses to replace a different Harness account. The sandbox dependency `bubblewrap` is installed inside WSL; OS isolation remains enabled. The trusted optimization plugin is installed in `/home/agnes/workspaces/kernelbench-copilot`.

## Verification

```powershell
python -m pytest backend/tests -q
node frontend/build.mjs
python scripts/frontend-qa/copilot-widget.py
python scripts/frontend-qa/copilot-context.py
python scripts/frontend-qa/copilot-follow.py
```

`copilot-context.py` checks starter code, draft persistence, selected-run context, attachments and the context opt-out against API fixtures without creating accounts or calling a model. `copilot-follow.py` checks confirmed-run navigation, persistent page loading, refresh recovery, disabled duplicate actions, and completion/failure cleanup with chat closed against API fixtures. `copilot-widget.py` checks plan controls against fixtures after creating a local test account. `copilot-live.py` verifies real chat, follow-up context and planning without executing a GPU run. `copilot-browser-run.py` starts a **real** bounded GPU optimization by clicking the widget on port 4174, waits for completion and opens the existing results page. The latter makes real model calls and uses GPU time; do not run it as an ordinary unit test.

Saved evidence is in `artifacts/copilot/`. Fixture captures are identified separately from real execution evidence.
