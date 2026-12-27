"""Opt-in cross-language workflow test. No model or GPU calls are made."""
import json
import os
from pathlib import Path
import socket
import subprocess
import threading
import time

import pytest
import uvicorn

from kernelbench.api import create_app
from kernelbench.colab_runner import ColabT4Runner
from kernelbench.config import Settings
from kernelbench.ledger import Ledger


@pytest.mark.skipif(not os.getenv("KERNELBENCH_INTEGRATION_NODE"), reason="Requires Harness Node and plugin dependencies")
def test_plugin_api_ledger_round_trip(tmp_path, monkeypatch):
    def evaluate(self, run_id, spec, candidate_code, candidate_id):
        return {"run_id": run_id, "candidate_id": candidate_id, "status": "passed",
                "results": [{"shape": [17], "seed": 1, "passed": True, "speedup": 1.5}]}

    monkeypatch.setattr(ColabT4Runner, "evaluate", evaluate)
    settings = Settings(database_path=tmp_path / "integration.sqlite3", api_host="127.0.0.1", api_port=8765,
                        colab_worker_url="", colab_worker_token="", execution_timeout_seconds=30,
                        generator_model="agnes-3.0-flash", planner_model="agnes-3.0-flash", generator_selector="",
                        execution_backend="colab")
    ledger = Ledger(settings.database_path)
    server = uvicorn.Server(uvicorn.Config(create_app(settings, ledger), log_level="error"))
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        port = listener.getsockname()[1]
        thread = threading.Thread(target=server.run, kwargs={"sockets": [listener]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 10
            while not server.started and thread.is_alive() and time.monotonic() < deadline:
                time.sleep(0.05)
            assert server.started, "API did not start"
            root = Path(__file__).resolve().parents[2]
            driver = root / ".agh/plugins/optimization/scripts/integration-workflow.mjs"
            result = subprocess.run(
                [os.environ["KERNELBENCH_INTEGRATION_NODE"], "--import", "tsx", str(driver)],
                cwd=driver.parent.parent, env={**os.environ, "TSX_TSCONFIG_PATH": "tsconfig.test.json",
                                             "KERNELBENCH_INTEGRATION_API": f"http://127.0.0.1:{port}",
                                             "AGNES_GENERATOR_SELECTOR": "test/agnes-3.0-flash"},
                capture_output=True, text=True, timeout=30,
            )
            assert result.returncode == 0, result.stderr
            output = json.loads(result.stdout)
            run = ledger.get_run(output["run_id"])
            assert output["status"] == "awaiting_human_approval"
            assert run["status"] == "finished_with_candidate"
            assert len(run["candidates"]) == 3
            assert all(c["evaluations"][-1]["status"] == "passed" for c in run["candidates"])
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            assert not thread.is_alive(), "API did not stop"
