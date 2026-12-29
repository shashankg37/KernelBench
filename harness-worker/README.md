# KernelBench EC2 Harness worker

The production worker runs directly on the EC2 host so Harness can use
Bubblewrap with user namespaces. GPU evaluation runs separately on Modal.
The host requires Node 24.10 or newer, Bubblewrap, the Harness runtime, and
the installed optimization plugin.

The current host service is `kernelbench-harness.service`. Its worker script is
`/opt/kernelbench-host/worker.mjs`; its environment file is
`/opt/kernelbench-host/worker.env` with mode `0600`. It sets these values:

```text
AGNES_HARNESS_PROFILE=local-dev
AGNES_HARNESS_ROOT=/opt/agnes-harness
AGH_HOME=/opt/kernelbench/agh
NODE=/opt/kernelbench-host/node
KERNELBENCH_HARNESS_WORKSPACE=/opt/kernelbench/workspace
KERNELBENCH_HARNESS_BUNDLE=/opt/kernelbench/harness-bundle.json
KERNELBENCH_HARNESS_WORKER_TOKEN=<shared secret>
```

Use physical directories for `AGH_HOME` and the workspace. The service runs
`/opt/kernelbench-host/node /opt/kernelbench-host/worker.mjs` and starts on boot.
The EC2 security group permits port `8080` only from the backend security group.

Configure the Harness model account through `config.save` using provider
`openai-compatible`, account ID `kernelbench-flash`, the Agnes endpoint
`https://apihub.agnes-ai.com/v1`, and model `agnes-3.0-flash`. This adapter supports
declaring the model tariff required by Harness side-call spend accounting.
Use the provider's published USD-per-million list rates: input `0.05`, output
`0.15`, cached input `0.005`. The cache-write estimate uses the input rate `0.05`.
Source: https://www.agnes-ai.com/en/docs/agnes-30-flash (checked 2026-12-29).
The API key is stored in `kernelbench/harness-provider` in Secrets Manager and
in Harness's credential store after configuration.

The backend uses `AGNES_GENERATOR_SELECTOR=account-kernelbench-flash/agnes-3.0-flash`,
`KERNELBENCH_EXECUTION_BACKEND=modal`, and `KERNELBENCH_MODAL_IMAGE=kernelbench-gpu`.
Verify the model account with `agh doctor provider --probe --json`, then verify
generation through the backend `POST /runs/{run_id}/generate` endpoint.

The bundled Harness build also needs a bounded cleanup retry. Its headless
runtime can finish successfully while a model-request writer is still closing,
causing `fs.rm` to fail with `ENOTEMPTY`. Apply the version-checked patch after
installing this Harness build:

```bash
python3 harness-worker/patch-harness-runtime.py /opt/agnes-harness
```

This uses Node's `fs.rm` retries for the two temporary-runtime cleanup paths.
It preserves cleanup errors after ten retries.

## Container build

The image remains available for environments that support the required
Bubblewrap boundary. The default Docker isolation on the EC2 host blocked
user namespaces, so production uses the host service above.

Build from the repository root:

```powershell
docker build -f harness-worker/Dockerfile -t kernelbench-harness-worker:latest .
```

The container exposes port `8080`. It accepts one authenticated `POST /run` at a
time and starts the Agnes Harness CLI with the KernelBench optimization loop.
Keep the port private and allow inbound traffic only from the backend task
security group. Configure the same random worker token in the backend and the
worker through AWS Secrets Manager or Parameter Store.

The worker image includes the KernelBench plugin source and the Harness CLI. The
EC2 deployment must also provide the configured Agnes Harness profile and its
provider credentials at `/root/.agh`, plus a persistent workspace at `/workspace`.
Install and enable the copied plugin for that profile before routing jobs to the
worker. Keep those profile credentials out of the image and source repository.

Set these backend values:

```text
KERNELBENCH_HARNESS_WORKER_URL=http://<private-worker-address>:8080
KERNELBENCH_HARNESS_WORKER_TOKEN=<same-secret-as-worker>
KERNELBENCH_HARNESS_API_URL=http://<backend-address-reachable-from-EC2>:8765
AGNES_GENERATOR_SELECTOR=<granted-route-ending-in-/agnes-3.0-flash>
```

The worker passes a run-scoped workflow credential to the Harness process. That
credential remains restricted by the backend to the current run and workflow.
The worker's shared token only authorizes the backend to submit a job.
