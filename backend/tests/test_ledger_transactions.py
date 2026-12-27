import pytest
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.ledger import OperationInProgressError, Ledger
from kernelbench.models import RunFailure, RunFinish, RunSpec


def test_related_events_commit_together(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    events = ledger.append_batch("run-test", [("first", {"value": 1}), ("second", {"value": 2})])
    assert [event["event_type"] for event in events] == ["first", "second"]
    assert [event["event_type"] for event in ledger.events("run-test")] == ["first", "second"]


def test_failed_batch_leaves_no_partial_events(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    with pytest.raises(TypeError):
        ledger.append_batch("run-test", [("first", {}), ("second", {"value": object()})])
    assert ledger.events("run-test") == []


def test_failure_is_idempotent_and_prevents_finish(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    spec = RunSpec(operator_id="demo", reference_code="def reference(x): return x",
                   shapes=[{"shape": [8], "seed": 1}])
    run_id = ledger.create_run(spec)["run_id"]
    assert ledger.fail_run(run_id, RunFailure(reason="Workflow cancelled"))["status"] == "failed"
    assert ledger.fail_run(run_id, RunFailure(reason="Retry"))["status"] == "already_terminal"
    assert ledger.get_run(run_id)["status"] == "failed"
    with pytest.raises(ValueError, match="already terminal"):
        ledger.finish_run(run_id, RunFinish(stop_reason="done"))


def test_late_failure_preserves_finished_run(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    spec = RunSpec(operator_id="demo", reference_code="def reference(x): return x",
                   shapes=[{"shape": [8], "seed": 1}])
    run_id = ledger.create_run(spec)["run_id"]
    ledger.finish_run(run_id, RunFinish(stop_reason="done"))
    assert ledger.fail_run(run_id, RunFailure(reason="late"))["status"] == "already_terminal"
    assert ledger.get_run(run_id)["status"] == "finished"


def test_failure_endpoint_persists_status(tmp_path):
    settings = Settings(database_path=tmp_path / "api.sqlite3", api_host="127.0.0.1", api_port=8765,
                        colab_worker_url="", colab_worker_token="", execution_timeout_seconds=30,
                        generator_model="agnes-3.0-flash", planner_model="agnes-3.0-flash", generator_selector="")
    with TestClient(create_app(settings)) as client:
        created = client.post("/runs", json={"operator_id": "demo", "reference_code": "def reference(x): return x",
                                             "shapes": [{"shape": [8], "seed": 1}]})
        run_id = created.json()["run_id"]
        assert client.post(f"/runs/{run_id}/fail", json={"reason": "Workflow cancelled"}).json()["status"] == "failed"
        assert client.get(f"/runs/{run_id}").json()["status"] == "failed"
        assert client.post("/runs/missing/fail", json={"reason": "cancelled"}).status_code == 404


def test_playbook_transition_is_atomic_and_single_use(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    ledger._append_playbook("pb-test", 1, "rule.proposed", {"pattern": "example"})
    with pytest.raises(TypeError):
        ledger._append_playbook_batch([
            ("pb-test", 1, "rule.validation", {}),
            ("pb-test", 1, "rule.status", {"status": object()}),
        ], require_candidate="pb-test")
    assert len(ledger.get_playbook()["events"]) == 1
    entries = [("pb-test", 1, "rule.status", {"status": "active"})]
    ledger._append_playbook_batch(entries, require_candidate="pb-test")
    with pytest.raises(ValueError, match="candidate"):
        ledger._append_playbook_batch(entries, require_candidate="pb-test")


def test_operation_lease_is_shared_and_released_on_error(tmp_path):
    path = tmp_path / "ledger.sqlite3"
    first, second = Ledger(path), Ledger(path)
    with pytest.raises(RuntimeError, match="evaluation failed"):
        with first.operation_lease("run", "candidate", 30):
            with pytest.raises(OperationInProgressError):
                with second.operation_lease("run", "candidate", 30):
                    pass
            with second.operation_lease("run", "other", 30):
                pass
            raise RuntimeError("evaluation failed")
    with second.operation_lease("run", "candidate", 30):
        pass


def test_expired_lease_can_be_reclaimed_without_old_owner_releasing_it(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    with ledger.operation_lease("run", "candidate", 30):
        with ledger._connect() as db:
            db.execute("UPDATE operation_leases SET expires_at = 0")
        replacement = ledger.operation_lease("run", "candidate", 30)
        replacement.__enter__()
    try:
        with pytest.raises(OperationInProgressError):
            with ledger.operation_lease("run", "candidate", 30):
                pass
    finally:
        replacement.__exit__(None, None, None)
