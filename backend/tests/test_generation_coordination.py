import json
from concurrent.futures import ThreadPoolExecutor
from threading import Event

from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.models import ModelCall


def test_concurrent_generation_only_runs_once(tmp_path, monkeypatch):
    started, release = Event(), Event()
    calls = []

    def generate(settings, spec, round_index, previous, rules):
        calls.append(round_index)
        started.set()
        assert release.wait(5)
        return ModelCall(role="generator", model="agnes-3.0-flash", selector="test/agnes-3.0-flash",
                         prompt="test", output=json.dumps({"candidates": [{"code": f"candidate {i}"} for i in range(3)]}),
                         latency_ms=1)

    monkeypatch.setattr("kernelbench.api.generate", generate)
    settings = Settings(database_path=tmp_path / "api.sqlite3", api_host="127.0.0.1", api_port=8765,
                        colab_worker_url="", colab_worker_token="", execution_timeout_seconds=30,
                        generator_model="agnes-3.0-flash", planner_model="agnes-3.0-flash", generator_selector="")
    with TestClient(create_app(settings)) as client, ThreadPoolExecutor(max_workers=1) as pool:
        run_id = client.post("/runs", json={"operator_id": "demo", "reference_code": "def reference(x): return x",
                                             "shapes": [{"shape": [17], "seed": 1}]}).json()["run_id"]
        path = f"/runs/{run_id}/generate"
        first = pool.submit(client.post, path, json={"round_index": 0})
        try:
            assert started.wait(5)
            assert client.post(path, json={"round_index": 0}).status_code == 409
        finally:
            release.set()
        response = first.result(timeout=5)
        assert response.status_code == 201
        assert len(response.json()["candidates"]) == 3
        assert calls == [0]
        assert client.post(path, json={"round_index": 0}).status_code == 409


def test_candidate_batch_is_validated_before_commit(tmp_path):
    settings = Settings(database_path=tmp_path / "api.sqlite3", api_host="127.0.0.1", api_port=8765,
                        colab_worker_url="", colab_worker_token="", execution_timeout_seconds=30,
                        generator_model="agnes-3.0-flash", planner_model="agnes-3.0-flash", generator_selector="")
    with TestClient(create_app(settings)) as client:
        run_id = client.post("/runs", json={"operator_id": "demo", "reference_code": "def reference(x): return x",
                                             "shapes": [{"shape": [17], "seed": 1}]}).json()["run_id"]
        path = f"/runs/{run_id}/candidate-batches"
        duplicate = {"candidates": [{"code": "same", "round_index": 0}] * 3}
        assert client.post(path, json=duplicate).status_code == 422
        assert client.get(f"/runs/{run_id}").json()["candidates"] == []
        mixed = {"candidates": [{"code": f"candidate {i}", "round_index": i % 2} for i in range(3)]}
        assert client.post(path, json=mixed).status_code == 422
        batch = {"candidates": [{"code": f"candidate {i}", "round_index": 0} for i in range(3)]}
        assert client.post(path, json=batch).status_code == 201
        assert client.post(path, json=batch).status_code == 409
        assert len(client.get(f"/runs/{run_id}").json()["candidates"]) == 3
