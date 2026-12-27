import os
from pathlib import Path
import socket
import subprocess
import threading
import time

import pytest
import uvicorn

from layer_B.integrations import LocalIntelligence
from layer_B.service import Service


@pytest.mark.skipif(not os.getenv("KERNELBENCH_INTEGRATION_NODE"), reason="Requires Harness Node and plugin dependencies")
def test_harness_workflow_against_api(tmp_path, monkeypatch):
    import layer_B.api as api
    import layer_B.harness_api as bridge

    service = Service(path=tmp_path / "layer-b.sqlite3", ai=LocalIntelligence(), offline=True)
    monkeypatch.setattr(api, "get_service", lambda: service)
    monkeypatch.setattr(bridge, "get_service", lambda: service)
    server = uvicorn.Server(uvicorn.Config(api.app, log_level="error"))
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
            assert server.started
            root = Path(__file__).resolve().parents[1] / "harness"
            result = subprocess.run(
                [os.environ["KERNELBENCH_INTEGRATION_NODE"], "--import", "tsx", "--test", "test/bridge.test.ts"],
                cwd=root, env={**os.environ, "LAYER_B_INTEGRATION": "1", "LAYER_B_INTEGRATION_API": f"http://127.0.0.1:{port}"},
                capture_output=True, text=True, timeout=30,
            )
            assert result.returncode == 0, result.stdout + result.stderr
            assert len(service.store.list("Patch")) == 4
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            service.store.close()
