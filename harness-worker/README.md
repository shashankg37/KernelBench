# KernelBench EC2 Harness worker image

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
