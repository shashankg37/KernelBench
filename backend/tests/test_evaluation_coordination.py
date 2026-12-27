from concurrent.futures import ThreadPoolExecutor
from threading import Event

from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.colab_runner import ColabT4Runner
from kernelbench.config import Settings


def test_concurrent_evaluations_share_a_reservation(tmp_path, monkeypatch):
    started, release = Event(), Event()
    calls = []

    def evaluate(self, run_id, spec, code, candidate_id):
        calls.append(candidate_id)
        started.set()
        assert release.wait(5)
        return {"status": "passed", "results": [{"speedup": 1.5}]}

    monkeypatch.setattr(ColabT4Runner, "evaluate", evaluate)
    settings = Settings(database_path=tmp_path / "api.sqlite3", api_host="127.0.0.1", api_port=8765,
                        colab_worker_url="", colab_worker_token="", execution_timeout_seconds=30,
                        generator_model="agnes-3.0-flash", planner_model="agnes-3.0-flash", generator_selector="",
                        execution_backend="colab")
    code = """@triton.jit
def _kernel(x_ptr, y_ptr, n, BLOCK: tl.constexpr):
    i = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)
    mask = i < n
    x = tl.load(x_ptr + i, mask=mask, other=0.0)
    tl.store(y_ptr + i, x, mask=mask)
def kernel(x):
    return x + 0 * 0
"""
    with TestClient(create_app(settings)) as client, ThreadPoolExecutor(max_workers=1) as pool:
        run_id = client.post("/runs", json={"operator_id": "demo", "reference_code": "def reference(x): return x",
                                             "shapes": [{"shape": [17], "seed": 1}]}).json()["run_id"]
        candidate = client.post(f"/runs/{run_id}/candidates", json={"code": code}).json()
        assert candidate["gate"]["passed"]
        path = f"/runs/{run_id}/candidates/{candidate['candidate_id']}/evaluate"
        first = pool.submit(client.post, path)
        try:
            assert started.wait(5)
            assert client.post(path).status_code == 409
        finally:
            release.set()
        assert first.result(timeout=5).status_code == 200
        assert calls == [candidate["candidate_id"]]


def test_evaluation_budget_counts_previous_attempts(tmp_path, monkeypatch):
    calls = []

    def evaluate(self, run_id, spec, code, candidate_id):
        calls.append(self.settings.execution_timeout_seconds)
        return {"status": "passed", "results": [{"speedup": 1.5}]}

    monkeypatch.setattr(ColabT4Runner, "evaluate", evaluate)
    settings = Settings(database_path=tmp_path / "api.sqlite3", api_host="127.0.0.1", api_port=8765,
                        colab_worker_url="", colab_worker_token="", execution_timeout_seconds=30,
                        generator_model="agnes-3.0-flash", planner_model="agnes-3.0-flash", generator_selector="",
                        execution_backend="colab")
    code = """@triton.jit
def _kernel(x_ptr, y_ptr, n, BLOCK: tl.constexpr):
    i = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)
    x = tl.load(x_ptr + i, mask=i < n, other=0.0)
    tl.store(y_ptr + i, x, mask=i < n)
def kernel(x):
    return x
"""
    with TestClient(create_app(settings)) as client:
        run_id = client.post("/runs", json={"operator_id": "demo", "reference_code": "def reference(x): return x",
                                            "shapes": [{"shape": [17]}], "gpu_time_budget_seconds": 2}).json()["run_id"]
        candidate = client.post(f"/runs/{run_id}/candidates", json={"code": code}).json()
        path = f"/runs/{run_id}/candidates/{candidate['candidate_id']}/evaluate"
        assert client.post(path).status_code == 200
        assert calls == [2]
        client.app.state.ledger.record_candidate_result(run_id, candidate["candidate_id"],
                                                        {"status": "execution_error", "elapsed_seconds": 2})
        assert client.post(path).status_code == 409
        assert calls == [2]
