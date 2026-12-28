"""Check manual generation with the installed Harness and a temporary model account.

Run on Linux/WSL with the backend installed and --env-file .env. This uses the
local AGNES_API_KEY only to configure an isolated Harness account, makes real
model calls, and uses a temporary database/workspace without GPU execution.
"""
import argparse
from dataclasses import replace
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time

import httpx
import uvicorn


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-file")
    args = parser.parse_args()
    if args.env_file:
        from dotenv import dotenv_values
        for key, value in dotenv_values(args.env_file).items():
            if value is not None:
                os.environ.setdefault(key, value)
    root = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix="kernelbench-manual-harness-") as directory:
        workspace = Path(directory)
        os.environ["DATABASE_URL"] = ""
        os.environ["KERNELBENCH_DB"] = str(workspace / "bootstrap.sqlite")
        from kernelbench.api import create_app
        from kernelbench.config import Settings
        from kernelbench.harness import HarnessRunner
        settings = Settings.from_env()
        launcher = HarnessRunner(settings)
        harness_root = launcher.harness_root
        plugin = workspace / ".agh/plugins/optimization"
        shutil.copytree(root / ".agh/plugins/optimization", plugin,
                        ignore=shutil.ignore_patterns("node_modules", "dist"))
        subprocess.run(["bash", str(plugin / "scripts/link-harness-deps.sh"), str(harness_root)], check=True)
        # A clean temporary profile avoids loading an older globally registered
        # plugin. Configure its account through the supported API; no shared profile
        # or credential store is modified. This key configures Harness only.
        key = os.environ.get("AGNES_API_KEY")
        if not key:
            raise RuntimeError("The isolated smoke test needs AGNES_API_KEY to configure its temporary Harness account")
        private_home = workspace / "harness-home"
        private_home.mkdir(mode=0o700)
        os.environ["AGH_HOME"] = str(private_home)
        def cli(*args, payload=None):
            result = subprocess.run(launcher.command + list(args), cwd=workspace,
                input=None if payload is None else json.dumps(payload).encode(), capture_output=True, timeout=120)
            if result.returncode:
                raise RuntimeError("Temporary Harness profile setup failed: " +
                                   result.stderr.decode(errors="replace").replace(key, "[redacted]")[:1500])
            return result.stdout
        try:
            cli("plugins", "add", str(plugin), "--yes")
            snapshot = json.loads(cli("api", "_agnes/v1/config.get", "--json"))
            cli("api", "_agnes/v1/config.save", "--json", "--params", "-", payload={
                "providerId": "agnes-ai", "baseUrl": settings.generator_api_base_url, "apiKey": key,
                "accountId": settings.generator_selector.split("/")[0].removeprefix("account-"),
                "label": "Temporary manual generation check", "model": "agnes-3.0-flash",
                "expectedRevision": snapshot["revision"]})
        finally:
            # Setup APIs start a local daemon. The subsequent headless run is isolated.
            subprocess.run(launcher.command + ["daemon", "stop"], cwd=workspace,
                           capture_output=True, timeout=30)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        settings = replace(settings, database_path=workspace / "check.sqlite", harness_workspace=str(workspace),
                           api_port=port, auth_enabled=True, public_origin="", generator_api_key="",
                           execution_backend="colab", colab_worker_url="", colab_worker_token="")
        app = create_app(settings)
        app.state.harness_runner.check_ready()
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 10
            while not server.started and time.monotonic() < deadline:
                time.sleep(.1)
            with httpx.Client(base_url=f"http://127.0.0.1:{port}", timeout=settings.harness_timeout_seconds + 30) as client:
                client.post("/auth/register", json={"email": "manual-check@example.com",
                            "password": "temporary-smoke-password"}).raise_for_status()
                created = client.post("/runs", json={"operator_id": "manual-harness-check",
                    "reference_code": "import torch\n\ndef reference(x):\n    return torch.relu(x)\n",
                    "shapes": [{"shape": [1025]}], "iteration_budget": 1})
                created.raise_for_status()
                run_id = created.json()["run_id"]
                response = client.post(f"/runs/{run_id}/generate", json={"round_index": 0})
                if not response.is_success:
                    failed = client.get(f"/runs/{run_id}").json()
                    from kernelbench.generation import GenerationError, parse_candidates
                    batches = []
                    for event in failed["events"]:
                        if event["event_type"] == "model.call":
                            try:
                                batches.append({"valid_candidates": len(parse_candidates(event["data"]["output"]))})
                            except GenerationError:
                                batches.append({"valid_candidates": 0})
                    print(json.dumps({"event_types": [e["event_type"] for e in failed["events"]],
                                      "candidates": len(failed["candidates"]), "batches": batches}))
                    raise RuntimeError(f"Manual Harness generation failed: {response.status_code} {response.text}")
                run = response.json()
                events = run["events"]
                calls = [e for e in events if e["event_type"] == "model.call"]
                assert len(run["candidates"]) == 3 and calls
                assert any(e["event_type"] == "generation.completed" for e in events)
                assert not any(e["event_type"] in {"copilot.confirmed", "harness.claimed", "run.finished"} for e in events)
                assert all(not c.get("evaluations") for c in run["candidates"])
                assert not run["approvals"]
                print(json.dumps({"real_harness_generation": True, "candidates": len(run["candidates"]),
                    "model_calls": len(calls), "gates_passed": sum(c["gate"]["passed"] for c in run["candidates"]),
                    "gpu_evaluations": 0, "approvals": 0}))
        finally:
            server.should_exit = True
            thread.join(timeout=10)


if __name__ == "__main__":
    main()
