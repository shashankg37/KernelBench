from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any

from .config import Settings
from .models import RunSpec


class ModalNotConfiguredError(RuntimeError):
    pass


class ModalExecutionError(RuntimeError):
    pass


class ModalSandboxRunner:
    """Run reference and candidate code in a network-isolated Modal GPU Sandbox."""

    def __init__(self, settings: Settings):
        self.settings = settings

    def evaluate(self, run_id: str, spec: RunSpec, candidate_code: str, candidate_id: str, progress=None) -> dict[str, Any]:
        if not self.settings.modal_image:
            raise ModalNotConfiguredError("Set KERNELBENCH_MODAL_IMAGE to a built, pinned PyTorch/CUDA/Triton image.")
        modal_config = Path(os.getenv("MODAL_CONFIG_PATH", str(Path.home() / ".modal.toml")))
        if not ((os.getenv("MODAL_TOKEN_ID") and os.getenv("MODAL_TOKEN_SECRET")) or modal_config.is_file()):
            raise ModalNotConfiguredError("Modal credentials are missing; run `modal setup` in this environment.")
        try:
            import modal
        except ImportError as error:
            raise ModalNotConfiguredError("Install the Modal extra with `pip install -e '.[modal]'`.") from error

        report = progress or (lambda *args, **kwargs: None)
        report("provisioning", "running")
        app = modal.App.lookup(self.settings.modal_app_name, create_if_missing=True)
        sandbox = None
        with tempfile.TemporaryDirectory(prefix="kernelbench-job-") as temp_dir:
            job_path = Path(temp_dir) / "job.json"
            job_path.write_text(
                json.dumps(
                    {
                        "run_id": run_id,
                        "candidate_id": candidate_id,
                        "spec": spec.model_dump(mode="json"),
                        "candidate_code": candidate_code,
                    }
                ),
                encoding="utf-8",
            )
            try:
                image = modal.Image.from_name(self.settings.modal_image)
                sandbox = modal.Sandbox.create(
                    app=app,
                    image=image,
                    gpu=self.settings.modal_gpu,
                    timeout=self.settings.sandbox_timeout_seconds,
                    cpu=self.settings.sandbox_cpu_cores,
                    memory=self.settings.sandbox_memory_mib,
                    block_network=True,
                    env={"PYTHONUNBUFFERED": "1"},
                )
                sandbox.wait_until_ready(timeout=30)
                report("provisioning", "completed")
                report("preparing", "running")
                runner_path = Path(__file__).with_name("modal_entry.py")
                sandbox.filesystem.copy_from_local(runner_path, "/tmp/kernelbench_modal_entry.py")
                sandbox.filesystem.copy_from_local(runner_path.with_name("colab_eval.py"), "/tmp/colab_eval.py")
                sandbox.filesystem.copy_from_local(job_path, "/tmp/kernelbench-job.json")
                report("preparing", "completed")
                process = sandbox.exec(
                    "python",
                    "/tmp/kernelbench_modal_entry.py",
                    "/tmp/kernelbench-job.json",
                    timeout=self.settings.sandbox_timeout_seconds,
                    bufsize=1,
                )
                output_lines = []
                stream = process.stdout
                lines = stream if hasattr(stream, "__iter__") else stream.read().splitlines()
                for line in lines:
                    try:
                        payload = json.loads(line)
                    except (ValueError, TypeError):
                        output_lines.append(line)
                        continue
                    event = payload.get("kernelbench_progress") if isinstance(payload, dict) else None
                    if isinstance(event, dict):
                        report(event.get("stage"), event.get("state"), key=event.get("key"), shape=event.get("shape"), elapsed_seconds=event.get("elapsed_seconds"))
                    else:
                        output_lines.append(line)
                stdout = "\n".join(output_lines)
                stderr = process.stderr.read()
                exit_code = process.wait()
                if exit_code != 0:
                    raise ModalExecutionError(
                        f"Modal candidate execution failed (exit {exit_code}): {stderr[-4000:]}"
                    )
                try:
                    result = json.loads(stdout.strip().splitlines()[-1])
                    result["run_id"] = run_id
                    result["candidate_id"] = candidate_id
                    result["sandbox_id"] = sandbox.object_id
                    result["modal_gpu_requested"] = self.settings.modal_gpu
                    result["modal_image"] = self.settings.modal_image
                    result["execution_backend"] = "modal"
                    result["gpu_target"] = self.settings.modal_gpu
                    return result
                except (IndexError, json.JSONDecodeError) as error:
                    raise ModalExecutionError("Modal runner returned no valid JSON result.") from error
            finally:
                if sandbox is not None:
                    try:
                        sandbox.terminate()
                    except Exception:
                        # Preserve the original execution error; Modal reports already-finished sandboxes here.
                        pass
