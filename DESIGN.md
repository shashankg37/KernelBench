# AgnesAI frontend

AgnesAI is a GPU kernel optimization workbench for PyTorch operators. The landing page explains how the workbench drafts Triton candidates, verifies them against PyTorch, benchmarks passing candidates on a GPU, and records human approval decisions. The sample RMSNorm run uses illustrative values.

The frontend is a static site. Run `python -m http.server 4173 --bind 127.0.0.1` from the repository root and open [the landing page](http://127.0.0.1:4173/).

- `/` presents the benchmark example and optimization workflow.
- `/sign-in/` is an email form preview. It validates input locally and sends no requests.
