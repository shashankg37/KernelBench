# Frontend model-to-GPU verification

Verified on 10 December 2026 in the combined `KernelBench-sync` project.

[Open the verified run](http://127.0.0.1:4174/workbench/?run=run-8b9d866ab6e1).

The browser created the run from the PyTorch input below, called Agnes 3.0 Flash to generate Triton candidates, submitted the generated batch through the backend gates, started a real Colab CLI T4 evaluation, displayed the measured results, recorded test approval, loaded replay, and reloaded the URL to confirm persistence.

```python
import torch

def reference(x):
    return torch.relu(x * 1.5 + 0.25)
```

The approved source is [generated-kernel.py](generated-kernel.py). It was not hand-edited. Its exact source matches a candidate in the raw Agnes model response recorded at ledger event 25.

| Shape | PyTorch median (ms) | Generated Triton median (ms) | Speedup |
| --- | ---: | ---: | ---: |
| 1025 | 0.008104 | 0.004155 | 1.950× |
| 65536 | 0.010805 | 0.006104 | 1.770× |
| 1048576 | 0.111576 | 0.038597 | 2.891× |

All nine correctness checks passed: random, zero, and large-magnitude inputs on each shape. The non-power-of-two shape verifies tail handling. Maximum absolute error was `5.960464477539063e-08`, within the run's `rtol=1e-5` and `atol=1e-5`. Median per-shape speedup was 1.950×. Only the selected candidate was GPU-benchmarked; other generated candidates are not established as correct or faster.

Execution used a Tesla T4 with PyTorch `2.14.1+cu130`, CUDA `13.0`, Triton `3.8.0`, and Colab CLI `0.8.1` in Ubuntu 24.04 WSL. Backend elapsed time was 24.658 seconds, including provisioning and execution. Approval was recorded under reviewer `Frontend model-flow verification` for this integration-test fixture.

Run ID: `run-8b9d866ab6e1`
Candidate ID: `run-8b9d866ab6e1-candidate-a574c52e`
Model: `agnes-3.0-flash`
Provenance event ID: `25`

The test also exposed model-output edge cases. Empty batches were rejected; model-added JSON fences are handled consistently with the existing Harness parser; structurally invalid batches get at most two corrective retries. Duplicate top-level function names now fail the gate, and generation instructions explicitly require per-element tail masks. Earlier candidates with inadequate masks were not GPU-evaluated or approved. Their source and the unsuccessful generation responses remain in the append-only ledger rather than being rewritten.

Evidence:

- [Raw ledger replay](model-flow-run.json), containing model calls, source, gates, benchmark checks/timings, and approval.
- [Runtime summary](model-flow-summary.json).
- [Unmodified approved generated source](generated-kernel.py).

Assertions verified the exact generated-source provenance, nine passing GPU checks, median speedup above 1×, approval of the same candidate, matching replay event IDs/types, and absence of the API key from saved evidence. Automated verification passed 19 backend tests and five frontend bridge/contract tests. Desktop and narrow mobile layouts were inspected.

Configuration is loaded from this combined project's `.env`. `.env.before-colab` preserves its earlier settings. Both files are excluded from Git; model credentials were retained. The frontend uses a same-origin API bridge, and model credentials remain in the backend.

This result establishes the requested workflow for this operator and these shapes. It does not establish that arbitrary generated kernels are correct or faster, and it does not exercise the separate full Agnes Harness planning loop or Playbook validation.
