from dataclasses import replace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.harness import HarnessError
from kernelbench.ledger import Ledger
from kernelbench.models import CandidateSubmission
from test_backend import candidate_code, spec


@pytest.fixture
def ranking(database_url):
    ledger = Ledger(database_url)
    rid = ledger.create_run(spec())["run_id"]
    ids = [ledger.add_candidate(rid, CandidateSubmission(code=candidate_code(), round_index=i))["data"]["candidate_id"]
           for i in range(2)]
    settings = replace(Settings.from_env(), database_url=database_url, auth_enabled=False, sys1_enabled=True, execution_backend="modal")
    app = create_app(settings, ledger)
    return app, TestClient(app), ledger, rid, ids


def evidence(speed=1.2, passed=True):
    return {"status": "passed" if passed else "failed", "results": [
        {"shape": [17], "passed": passed, "speedup": speed}]}


def decisions(ids):
    return [{"candidate_id": cid, "rank_score": (i + 1) / len(ids), "risk_score": 0.1,
             "reason": "Measured stability", "action": "compile"} for i, cid in enumerate(ids)]


def test_manual_evaluation_runs_ranking_after_gpu_with_non_approving_credential(ranking):
    app, client, ledger, rid, ids = ranking
    ledger.record_candidate_result(rid, ids[0], evidence(2))
    class Ranker:
        def rank(self, run_id, token):
            headers = {"Authorization": "Bearer " + token}
            snapshot = client.get(f"/runs/{run_id}", headers=headers).json()
            assert all(c["evaluations"][-1]["status"] == "passed" for c in snapshot["candidates"])
            for path in ["approval", "candidates", "finish", f"candidates/{ids[0]}/evaluate", "rank"]:
                assert client.post(f"/runs/{run_id}/{path}", json={}, headers=headers).status_code == 403
            assert client.get("/runs/other", headers=headers).status_code == 403
            assert client.post(f"/runs/{run_id}/sys1-decisions", headers=headers,
                               json={"decisions": decisions(ids)}).status_code == 201
    app.state.harness_runner = Ranker()
    with patch("kernelbench.api.ModalSandboxRunner.evaluate", return_value=evidence(1.1)):
        response = client.post(f"/runs/{rid}/candidates/{ids[1]}/evaluate")
    assert response.status_code == 200
    run = ledger.get_run(rid)
    assert run["approvals"] == [] and run["status"] != "approved"
    assert all(c["sys1"]["model"] == "agnes-sys1-1.0" for c in run["candidates"])
    assert run["events"][-1]["event_type"] == "sys1.ranked"
    assert run["candidates"][0]["evaluations"][-1]["results"][0]["speedup"] == 2


def test_ranker_failure_falls_back_to_measured_order(ranking):
    app, client, ledger, rid, ids = ranking
    ledger.record_candidate_result(rid, ids[0], evidence(2))
    class Unavailable:
        def rank(self, *_): raise HarnessError("unavailable")
    app.state.harness_runner = Unavailable()
    with patch("kernelbench.api.ModalSandboxRunner.evaluate", return_value=evidence(1.1)):
        assert client.post(f"/runs/{rid}/candidates/{ids[1]}/evaluate").status_code == 200
    run = ledger.get_run(rid)
    assert run["candidates"][0]["sys1"]["rank_score"] > run["candidates"][1]["sys1"]["rank_score"]
    assert all(c["sys1"]["model"] == "rule-fallback" for c in run["candidates"])
    assert run["approvals"] == []


@pytest.mark.parametrize("result", [{"status": "passed", "results": []}, evidence(passed=False),
                                   {"status": "passed", "results": [{"shape": [99], "passed": True, "speedup": 2}]}])
def test_only_complete_verified_evidence_can_be_ranked(ranking, result):
    _, _, ledger, rid, ids = ranking
    ledger.record_candidate_result(rid, ids[0], result)
    with pytest.raises(ValueError):
        ledger.record_sys1_decisions(rid, decisions(ids[:1]))


def test_reevaluation_invalidates_rankings_and_replay(ranking):
    _, _, ledger, rid, ids = ranking
    for cid in ids: ledger.record_candidate_result(rid, cid, evidence())
    ledger.record_sys1_decisions(rid, decisions(ids))
    ledger.record_candidate_result(rid, ids[1], evidence(passed=False))
    assert all("sys1" not in c for c in ledger.get_run(rid)["candidates"])
    assert all("sys1" not in c for c in ledger.replay(rid)["candidates"])


def test_disabled_sys1_does_not_invoke_ranker(ranking):
    app, _, ledger, rid, ids = ranking
    app = create_app(replace(app.state.settings, sys1_enabled=False), ledger)
    class Unexpected:
        def rank(self, *_): pytest.fail("Disabled ranker invoked")
    app.state.harness_runner = Unexpected()
    with patch("kernelbench.api.ModalSandboxRunner.evaluate", return_value=evidence()):
        assert TestClient(app).post(f"/runs/{rid}/candidates/{ids[0]}/evaluate").status_code == 200
    assert "sys1" not in ledger.get_run(rid)["candidates"][0]
