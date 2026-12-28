# Live Modal GPU stages

The Modal evaluation path now appends evaluation.progress events to the existing run ledger. Each evaluation receives its own attempt ID and each shape has distinct stage keys.

- Provisioning spans Modal application/image lookup, sandbox creation and readiness.
- Preparing spans copying evaluator files and job configuration into the sandbox.
- Compiling and first kernel launch spans the first candidate invocation and GPU synchronization for each shape. Triton uses lazy compilation, so this includes the first launch.
- Correctness spans output comparisons and the remaining verification inputs.
- Benchmarking spans cold-start preparation, warmups and measured baseline/candidate timings.
- Failed correctness checks skip benchmarking. Exceptions close unfinished stages as failed.

Worker stage durations use the worker's monotonic clock. Modal stdout uses line buffering and emits flushed structured progress records while execution is in flight. Final evaluation JSON and the existing POST body/response contracts remain compatible.

The frontend reads confirmed progress from the existing authenticated replay endpoint once per second while a GPU evaluation is active. It shows live elapsed time for running stages and measured durations for finished stages. Updates are scoped to the candidate and latest evaluation attempt. Temporary polling failures are reported without cancelling evaluation.

Detailed stage reporting is currently implemented for Modal. Other execution backends retain existing request status and results. There are no simulated internal stages.

Verification includes 89 backend tests, four frontend API/activity tests, CPU worker instrumentation tests, mocked Modal streaming tests and a browser test that releases provisioning, compilation, correctness and benchmarking records while the evaluation request remains pending. These tests do not provision a paid GPU.

Restart the backend to load the instrumentation. Evaluator files are uploaded to each new sandbox automatically. Refresh the workbench before starting a new evaluation.
