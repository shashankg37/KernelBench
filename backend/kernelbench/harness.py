"""Private, headless handoff to the installed Agnes Harness optimization loop."""
from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


class HarnessError(RuntimeError):
    pass


class HarnessRunner:
    def __init__(self, settings):
        self.settings = settings
        self.harness_root = Path(os.getenv("AGNES_HARNESS_ROOT", str(Path.home() / "src/agnes-harness")))
        self.command = list(settings.harness_command) or self._default_command()
        self.workspace = Path(settings.harness_workspace).expanduser() if settings.harness_workspace else None

    def _default_command(self):
        node = shutil.which("node") or "node"
        mise = shutil.which("mise") or str(Path.home() / ".local/bin/mise")
        if self.harness_root.is_dir() and Path(mise).is_file():
            try:
                result = subprocess.run([mise, "which", "node"], cwd=self.harness_root,
                                        capture_output=True, text=True, timeout=5)
                if result.returncode == 0 and Path(result.stdout.strip()).is_file():
                    node = result.stdout.strip()
            except (OSError, subprocess.TimeoutExpired):
                pass
        return [node, str(self.harness_root / "agnes.mjs")]

    def check_ready(self):
        if self.settings.harness_worker_url:
            if not self.settings.harness_worker_token:
                raise HarnessError("Set KERNELBENCH_HARNESS_WORKER_TOKEN when using the remote Harness worker.")
            if not self.settings.harness_api_url:
                raise HarnessError("Set KERNELBENCH_HARNESS_API_URL so the remote Harness worker can call the backend.")
            if not self.settings.harness_worker_url.startswith(("http://", "https://")):
                raise HarnessError("KERNELBENCH_HARNESS_WORKER_URL must be an HTTP(S) URL.")
            if not self.settings.generator_selector.endswith("/agnes-3.0-flash"):
                raise HarnessError("Set AGNES_GENERATOR_SELECTOR to the installed Harness Agnes 3.0 Flash route.")
            return
        if not self.workspace or not self.workspace.is_dir():
            raise HarnessError("Set KERNELBENCH_HARNESS_WORKSPACE to the trusted Harness workspace with the optimization plugin installed.")
        if not self.command or any(not isinstance(arg, str) or not arg for arg in self.command):
            raise HarnessError("KERNELBENCH_HARNESS_COMMAND must be a JSON array of executable arguments.")
        if not shutil.which(self.command[0]):
            raise HarnessError("The configured Agnes Harness executable is unavailable.")
        if not self.settings.harness_command and not (self.harness_root / "agnes.mjs").is_file():
            raise HarnessError("Set AGNES_HARNESS_ROOT or KERNELBENCH_HARNESS_COMMAND to the installed Harness CLI.")
        if not self.settings.generator_selector.endswith("/agnes-3.0-flash"):
            raise HarnessError("Set AGNES_GENERATOR_SELECTOR to the installed Harness Agnes 3.0 Flash route.")
        if not 30 <= self.settings.harness_timeout_seconds <= 86400:
            raise HarnessError("Harness timeout must be between 30 and 86400 seconds.")

    def execute(self, run_id: str, token: str):
        self._execute({"kernelbench_confirmed_run_id": run_id}, token)

    def generate(self, run_id: str, generation_id: str, round_index: int, token: str):
        self._execute({"kernelbench_generation": {"run_id": run_id,
                       "generation_id": generation_id, "round_index": round_index}}, token)

    def rank(self, run_id: str, token: str):
        self._execute({"kernelbench_ranking_run_id": run_id}, token)

    def _execute(self, input_data: dict, token: str):
        self.check_ready()
        if self.settings.harness_worker_url:
            self._execute_remote(input_data, token)
            return
        # `run` creates an isolated headless runtime, not a session on the shared
        # daemon. Only this runtime receives the run-scoped, non-approving token.
        command = self.command + [
            "run", "--bundle", str(Path(__file__).with_name("harness-bundle.json")),
            "--input", "-", "--json", "--loop", "kernelbench.optimization@0.1.0",
            "--model", "primary=" + self.settings.generator_selector,
            "--cwd", str(self.workspace),
        ]
        env = {key: value for key, value in os.environ.items()
               if not any(word in key.upper() for word in ("TOKEN", "SECRET", "PASSWORD", "API_KEY", "DATABASE_URL"))
               and not key.startswith("KERNELBENCH_LOGIN_")}
        env.update({"KERNELBENCH_API_TOKEN": token,
                    "KERNELBENCH_API_URL": f"http://127.0.0.1:{self.settings.api_port}",
                    "AGNES_GENERATOR_SELECTOR": self.settings.generator_selector,
                    "KERNELBENCH_SYS1_ENABLED": "true" if self.settings.sys1_enabled else "false"})
        # Provider credentials are loaded by Harness from its own credential store.
        # No key or token is placed in argv, model input, or the application ledger.
        with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as errors:
            process = subprocess.Popen(command, cwd=self.workspace, env=env, stdin=subprocess.PIPE,
                                       stdout=output, stderr=errors, start_new_session=os.name != "nt")
            try:
                process.communicate(json.dumps(input_data).encode(),
                                    timeout=self.settings.harness_timeout_seconds)
            except subprocess.TimeoutExpired as error:
                if os.name != "nt":
                    os.killpg(process.pid, signal.SIGTERM)
                else:
                    process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    if os.name != "nt":
                        os.killpg(process.pid, signal.SIGKILL)
                    else:
                        process.kill()
                    process.wait()
                raise HarnessError("Harness exceeded its workflow deadline. Inspect the ledger before creating a new plan.") from error
            if process.returncode:
                # CLI output can contain provider or credential diagnostics. It
                # stays private; model calls and GPU evidence are already logged.
                diagnostic_root = Path(__file__).resolve().parents[2] / '.run-logs'
                diagnostic_root.mkdir(exist_ok=True)
                diagnostic_path = diagnostic_root / f'harness-{process.pid}.log'
                output.seek(0)
                errors.seek(0)
                diagnostic_path.write_bytes(output.read()[-65536:] + b'\n--- stderr ---\n' + errors.read()[-65536:])
                raise HarnessError(f"Harness stopped with exit code {process.returncode}. Inspect the run ledger and Harness configuration; no automatic retry was made.")

    def _execute_remote(self, input_data: dict, workflow_token: str):
        request = Request(
            self.settings.harness_worker_url + "/run",
            data=json.dumps({
                "input": input_data,
                "workflow_token": workflow_token,
                "api_url": self.settings.harness_api_url,
                "generator_selector": self.settings.generator_selector,
                "sys1_enabled": self.settings.sys1_enabled,
                "timeout_seconds": self.settings.harness_timeout_seconds,
            }).encode(),
            headers={
                "Authorization": "Bearer " + self.settings.harness_worker_token,
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urlopen(request, timeout=self.settings.harness_timeout_seconds + 30) as response:
                if response.status != 200:
                    raise HarnessError(f"Remote Harness worker returned HTTP {response.status}.")
        except HTTPError as error:
            raise HarnessError(f"Remote Harness worker returned HTTP {error.code}.") from error
        except (URLError, OSError, TimeoutError) as error:
            raise HarnessError("Remote Harness worker could not be reached or timed out.") from error
