from __future__ import annotations

import json
import platform
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from .config import Settings
from .models import RunSpec


class ColabNotConfiguredError(RuntimeError):
    pass


class ColabExecutionError(RuntimeError):
    pass


def _source_registered_for_inspection(source: str, filename: str) -> str:
    """Wrap submitted source so dynamic JIT decorators can recover it via inspect."""
    return "\n".join((
        "import linecache as _kernelbench_linecache",
        f"_kernelbench_source = {source!r}",
        f"_kernelbench_filename = {filename!r}",
        "_kernelbench_linecache.cache[_kernelbench_filename] = (",
        "    len(_kernelbench_source), None, _kernelbench_source.splitlines(keepends=True), _kernelbench_filename",
        ")",
        "exec(compile(_kernelbench_source, _kernelbench_filename, 'exec'), globals(), globals())",
    ))


def _colab_cli_script(evaluator_source: str, job: dict[str, Any]) -> str:
    """Build the single file transmitted to `colab run`."""
    return "\n".join([
        "import json, sys",
        f"_evaluator_source = {evaluator_source!r}",
        "_namespace = {'__name__': 'kernelbench_colab_eval'}",
        "exec(compile(_evaluator_source, '<kernelbench-colab-eval>', 'exec'), _namespace)",
        f"_job = json.loads({json.dumps(job, separators=(',', ':'))!r})",
        "print(json.dumps(_namespace['evaluate'](_job), separators=(',', ':')))",
    ])


class ColabT4Runner:
    """Submit an evaluation to the authenticated, user-hosted Colab worker."""

    def __init__(self, settings: Settings):
        self.settings = settings

    def evaluate(self, run_id: str, spec: RunSpec, candidate_code: str, candidate_id: str) -> dict[str, Any]:
        if not self.settings.colab_worker_url or not self.settings.colab_worker_token:
            raise ColabNotConfiguredError(
                "Start the KernelBench Colab worker and set KERNELBENCH_COLAB_WORKER_URL and KERNELBENCH_COLAB_WORKER_TOKEN."
            )
        if urlparse(self.settings.colab_worker_url).scheme != "https":
            raise ColabNotConfiguredError("KERNELBENCH_COLAB_WORKER_URL must use HTTPS.")
        payload = {
            "run_id": run_id,
            "candidate_id": candidate_id,
            "spec": spec.model_dump(mode="json"),
            "candidate_code": _source_registered_for_inspection(candidate_code, "<candidate>"),
            "timeout_seconds": self.settings.execution_timeout_seconds,
        }
        payload["spec"]["reference_code"] = _source_registered_for_inspection(
            spec.reference_code, "<reference>"
        )
        payload = json.dumps(payload).encode("utf-8")
        request = Request(
            self.settings.colab_worker_url + "/evaluate",
            data=payload,
            method="POST",
            headers={
                "Authorization": f"Bearer {self.settings.colab_worker_token}",
                "Content-Type": "application/json",
            },
        )
        try:
            with urlopen(request, timeout=self.settings.execution_timeout_seconds + 20) as response:
                result = json.loads(response.read())
        except HTTPError as error:
            detail = error.read(2000).decode("utf-8", errors="replace")
            if error.code in {401, 403, 404, 503}:
                raise ColabNotConfiguredError(f"Colab worker is unavailable or rejected the request (HTTP {error.code}): {detail}") from error
            raise ColabExecutionError(f"Colab worker returned HTTP {error.code}: {detail}") from error
        except (URLError, TimeoutError, OSError) as error:
            raise ColabNotConfiguredError(f"Could not reach the Colab GPU worker: {type(error).__name__}") from error
        except (json.JSONDecodeError, UnicodeDecodeError) as error:
            raise ColabExecutionError("Colab worker returned invalid JSON.") from error
        if not isinstance(result, dict) or "status" not in result:
            raise ColabExecutionError("Colab worker returned an invalid evaluation result.")
        result.update({"run_id": run_id, "candidate_id": candidate_id, "execution_backend": "colab", "gpu_target": "T4"})
        return result


class ColabCliT4Runner:
    """Execute each evaluation as an ephemeral T4 job through Google's Colab CLI."""

    def __init__(self, settings: Settings):
        self.settings = settings

    def evaluate(self, run_id: str, spec: RunSpec, candidate_code: str, candidate_id: str) -> dict[str, Any]:
        executable = shutil.which(self.settings.colab_cli_executable)
        if not executable:
            raise ColabNotConfiguredError(
                f"Colab CLI was not found ({self.settings.colab_cli_executable!r}); install google-colab-cli and authenticate it."
            )
        if platform.system() not in {"Linux", "Darwin"}:
            raise ColabNotConfiguredError("Google Colab CLI currently requires Linux or macOS.")

        evaluator_path = Path(__file__).with_name("colab_eval.py")
        evaluator_source = evaluator_path.read_text(encoding="utf-8")
        job = {
            "run_id": run_id,
            "candidate_id": candidate_id,
            "spec": spec.model_dump(mode="json"),
            "candidate_code": candidate_code,
            "timeout_seconds": self.settings.execution_timeout_seconds,
        }
        # `colab run` transmits a single local script; embed the trusted evaluator
        # module and JSON job so no separate upload or shell interpolation is needed.
        script = _colab_cli_script(evaluator_source, job)
        with tempfile.TemporaryDirectory(prefix="kernelbench-colab-") as temp_dir:
            script_path = Path(temp_dir) / "evaluate.py"
            script_path.write_text(script, encoding="utf-8")
            try:
                completed = subprocess.run(
                    [executable, "--auth", self.settings.colab_cli_auth, "run", "--gpu", "T4", "--timeout", str(self.settings.execution_timeout_seconds), str(script_path)],
                    capture_output=True,
                    text=True,
                    timeout=self.settings.execution_timeout_seconds + 180,
                    check=False,
                )
            except subprocess.TimeoutExpired as error:
                raise ColabExecutionError("Colab CLI evaluation exceeded its execution timeout.") from error
            except OSError as error:
                raise ColabNotConfiguredError(f"Could not start Colab CLI: {type(error).__name__}") from error
        if completed.returncode:
            detail = (completed.stderr or completed.stdout)[-2000:]
            raise ColabExecutionError(f"Colab CLI evaluation failed (exit {completed.returncode}): {detail.strip()}")
        try:
            # CLI progress messages may precede the evaluator's final JSON line.
            result = json.loads(next(line for line in reversed(completed.stdout.splitlines()) if line.strip().startswith("{")))
        except (StopIteration, json.JSONDecodeError) as error:
            raise ColabExecutionError("Colab CLI returned no valid evaluator result.") from error
        if not isinstance(result, dict) or "status" not in result:
            raise ColabExecutionError("Colab CLI returned an invalid evaluation result.")
        result.update({"run_id": run_id, "candidate_id": candidate_id, "execution_backend": "colab_cli", "gpu_target": "T4"})
        return result
