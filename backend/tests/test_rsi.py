from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.models import RunFinish, RunSpec
from kernelbench.rsi import PlaybookCampaigns


CODE = """@triton.jit
def _device(x_ptr, y_ptr, n, BLOCK: tl.constexpr):
    offsets = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)
    mask = offsets < n
    value = tl.load(x_ptr + offsets, mask=mask, other=0.0)
    tl.store(y_ptr + offsets, value, mask=mask)

def kernel(x):
    out = torch.empty_like(x)
    _device[(triton.cdiv(x.numel(), 256),)](x, out, x.numel(), BLOCK=256)
    return out
"""


@pytest.fixture
def setup(database_url):
    settings = replace(Settings.from_env(), database_url=database_url, auth_enabled=True,
                       execution_backend="colab", rsi_max_rules_per_run=1,
                       rsi_heldout_suite=Settings.__dataclass_fields__["rsi_heldout_suite"].default)
    app = create_app(settings)
    ledger = app.state.ledger
    source = ledger.create_run(RunSpec(operator_id="dev-affine", split="dev",
        reference_code="def reference(x): return x * 2 + 1", shapes=[{"shape": [17]}]))["run_id"]
    ledger.finish_run(source, RunFinish(stop_reason="iteration budget reached"))
    headers = {"Authorization": "Bearer " + app.state.issue_workflow_token(source)}
    with TestClient(app) as client:
        yield app, client, ledger, source, headers


def propose(client, source, headers):
    response = client.post("/playbook/proposals", headers=headers, json={
        "evidence_run_ids": [source], "rules": [{"pattern": "Mask tail tiles", "applies_when": "Partial blocks"}]})
    assert response.status_code == 201, response.text
    return response.json()["created"][0]["rule_id"]


def campaign(client, source, rule, headers):
    response = client.post(f"/runs/{source}/playbook/validation", headers=headers, json={"rule_id": rule})
    assert response.status_code == 201, response.text
    return response.json()


def execute_children(app, client, campaign, headers, monkeypatch, speedups=(1.2, 1.2), defect=None, enabled_round=0):
    def evaluate(self, run_id, spec, code, candidate_id):
        enabled = bool(spec.playbook_rule_ids)
        result = {"status": "passed", "results": [{
            "shape": case.shape, "seed": case.seed, "passed": True,
            "speedup": speedups[i] if enabled else 1.0,
        } for i, case in enumerate(spec.shapes)]}
        if defect and enabled:
            defect(result)
        return result

    monkeypatch.setattr("kernelbench.colab_runner.ColabT4Runner.evaluate", evaluate)
    for pair in campaign["pairs"]:
        for run_id in pair.values():
            assert client.post(f"/runs/{run_id}/harness/claim", headers=headers,
                               json={"session_id": "rsi-test"}).status_code == 200
            enabled = bool(app.state.ledger.get_run(run_id)["spec"]["playbook_rule_ids"])
            submitted = client.post(f"/runs/{run_id}/candidates", headers=headers,
                                    json={"code": CODE, "round_index": enabled_round if enabled else 0})
            assert submitted.status_code == 201, submitted.text
            candidate = submitted.json()
            assert candidate["gate"]["passed"], candidate
            evaluated = client.post(f"/runs/{run_id}/candidates/{candidate['candidate_id']}/evaluate", headers=headers)
            assert evaluated.status_code == 200, evaluated.text
            assert client.post(f"/runs/{run_id}/finish", headers=headers,
                               json={"stop_reason": "iteration budget reached"}).status_code == 201
            assert client.post(f"/runs/{run_id}/candidates", headers=headers, json={"code": CODE}).status_code == 409


@pytest.mark.parametrize("speedups,promoted", [((1.2, 1.2), True), ((1.0, 1.0), False),
                                               ((0.9, 0.9), False), ((1.5, 0.9), False)])
def test_scoped_campaign_runs_and_promotes_only_without_regressions(setup, monkeypatch, speedups, promoted):
    app, client, ledger, source, headers = setup
    rule = propose(client, source, headers)
    job = campaign(client, source, rule, headers)
    assert job["gpu_seconds_cap"] == 240
    assert campaign(client, source, rule, headers) == job
    assert len(ledger.list_runs()) == 5
    for pair in job["pairs"]:
        control = ledger.get_run(pair["control_run_id"])["spec"]
        enabled = ledger.get_run(pair["playbook_run_id"])["spec"]
        assert control["split"] == "held_out"
        assert control["playbook_rule_ids"] == []
        assert enabled == {**control, "playbook_rule_ids": [rule]}
    execute_children(app, client, job, headers, monkeypatch, speedups)
    path = f"/runs/{source}/playbook/validation/{rule}/complete"
    response = client.post(path, headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "completed"
    assert response.json()["promoted"] is promoted
    assert client.post(path, headers=headers).json() == response.json()
    rule_record = ledger.get_playbook()["rules"][0]
    assert rule_record["status"] == ("active" if promoted else "reverted")
    assert len([e for e in ledger.get_playbook()["events"] if e["event_type"] == "rule.validation"]) == 1
    assert len([e for e in ledger.events(source) if e["event_type"] == "rsi.validation_completed"]) == 1
    # The proposed rule can be reused by future generation only after activation.
    active = client.get("/playbook?include_inactive=false", headers=headers).json()["rules"]
    assert [r["rule_id"] for r in active] == ([rule] if promoted else [])


def test_proposal_authorization_and_validation_lineage(setup):
    app, client, ledger, source, headers = setup
    other = ledger.create_run(RunSpec(operator_id="other", split="dev",
        reference_code="def reference(x): return x", shapes=[{"shape": [17]}]))["run_id"]
    payload = {"evidence_run_ids": [other], "rules": [{"pattern": "test", "applies_when": "always"}]}
    assert client.post("/playbook/proposals", headers=headers, json=payload).status_code == 403
    payload["evidence_run_ids"] = [source]
    for token in (app.state.issue_workflow_token(source, generation_id="a" * 32),
                  app.state.issue_workflow_token(source, ranking_only=True)):
        assert client.post("/playbook/proposals", json=payload,
                           headers={"Authorization": "Bearer " + token}).status_code == 403
    rule = propose(client, source, headers)
    job = campaign(client, source, rule, headers)
    child = job["pairs"][0]["control_run_id"]
    assert client.get(f"/runs/{child}", headers=headers).status_code == 200
    assert client.get(f"/runs/{other}", headers=headers).status_code == 403
    assert client.post("/runs", headers=headers, json={}).status_code == 403
    assert client.post("/playbook/validate", headers=headers, json={}).status_code == 403
    assert client.post(f"/runs/{child}/approval", headers=headers, json={"decision": "approve"}).status_code == 403
    other_headers = {"Authorization": "Bearer " + app.state.issue_workflow_token(other)}
    assert client.get(f"/runs/{child}", headers=other_headers).status_code == 403
    assert client.post(f"/runs/{source}/playbook/validation", headers=other_headers,
                       json={"rule_id": rule}).status_code == 403
    child_headers = {"Authorization": "Bearer " + app.state.issue_workflow_token(child)}
    assert client.get(f"/runs/{source}", headers=child_headers).status_code == 403
    assert client.get(f"/runs/{job['pairs'][0]['playbook_run_id']}", headers=child_headers).status_code == 403
    assert client.post("/playbook/proposals", headers=child_headers, json={**payload,
                       "evidence_run_ids": [child]}).status_code == 409
    assert client.post(f"/runs/{child}/harness/claim", json={"session_id": "human"}).status_code == 401


def test_campaign_allocation_is_idempotent_and_bounded(setup):
    app, client, ledger, source, headers = setup
    rule = propose(client, source, headers)
    service = PlaybookCampaigns(ledger, app.state.settings)
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = list(pool.map(lambda _: service.start(source, rule), range(4)))
    assert all(job == jobs[0] for job in jobs)
    assert len(ledger.list_runs()) == 5
    second = propose(client, source, headers)
    response = client.post(f"/runs/{source}/playbook/validation", headers=headers, json={"rule_id": second})
    assert response.status_code == 409
    assert len(ledger.list_runs()) == 5
    assert client.post(f"/runs/{source}/playbook/validation/{rule}/complete", headers=headers).status_code == 409
    assert ledger.get_playbook()["rules"][0]["status"] == "candidate"


@pytest.mark.parametrize("defect", [
    lambda r: r["results"].pop(),
    lambda r: r["results"][0].update(seed=-1),
    lambda r: r["results"][0].update(passed=False),
    lambda r: r["results"][0].update(shape=[1]),
    lambda r: r["results"][0].update(speedup=0),
    lambda r: r.update(status="execution_error"),
])
def test_incomplete_or_invalid_evidence_cannot_promote(setup, monkeypatch, defect):
    app, client, ledger, source, headers = setup
    rule = propose(client, source, headers)
    job = campaign(client, source, rule, headers)
    execute_children(app, client, job, headers, monkeypatch, defect=defect)
    response = client.post(f"/runs/{source}/playbook/validation/{rule}/complete", headers=headers)
    # A failed correctness result is rejected as malformed when labelled 'passed';
    # infrastructure errors never count as performance evidence.
    assert response.status_code == 409, response.text
    assert ledger.get_playbook()["rules"][0]["status"] == "candidate"
    failed = client.post(f"/runs/{source}/playbook/validation/{rule}/failed", headers=headers,
                         json={"reason": "Invalid held-out measurements"})
    assert failed.json()["status"] == "failed"
    assert campaign(client, source, rule, headers)["status"] == "failed"


def test_suite_cannot_reuse_dev_evidence(setup):
    app, client, ledger, source, headers = setup
    import json
    from pathlib import Path
    leaked = RunSpec.model_validate(json.loads(Path(app.state.settings.rsi_heldout_suite).read_text())[0])
    ledger.create_run(leaked.model_copy(update={"split": "dev"}))
    rule = propose(client, source, headers)
    response = client.post(f"/runs/{source}/playbook/validation", headers=headers, json={"rule_id": rule})
    assert response.status_code == 409
    assert "overlaps" in response.json()["detail"]
    assert len(ledger.list_runs()) == 2


def test_iteration_regression_reverts_rule_despite_faster_timings(setup, monkeypatch):
    app, client, ledger, source, headers = setup
    rule = propose(client, source, headers)
    job = campaign(client, source, rule, headers)
    execute_children(app, client, job, headers, monkeypatch, enabled_round=1)
    response = client.post(f"/runs/{source}/playbook/validation/{rule}/complete", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["promoted"] is False
    assert ledger.get_playbook()["rules"][0]["status"] == "reverted"


def test_concurrent_completion_commits_one_decision(setup, monkeypatch):
    app, client, ledger, source, headers = setup
    rule = propose(client, source, headers)
    job = campaign(client, source, rule, headers)
    execute_children(app, client, job, headers, monkeypatch)
    service = PlaybookCampaigns(ledger, app.state.settings)
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: service.complete(source, rule), range(4)))
    assert all(r == results[0] for r in results)
    assert results[0]["promoted"] is True
    assert len([e for e in ledger.events(source) if e["event_type"] == "rsi.validation_completed"]) == 1
    assert len([e for e in ledger.get_playbook()["events"] if e["event_type"] == "rule.validation"]) == 1


def test_untimed_control_cannot_qualify_rule_for_promotion(setup):
    _, client, ledger, source, headers = setup
    rule = propose(client, source, headers)
    job = campaign(client, source, rule, headers)
    for pair in job["pairs"]:
        for run_id in pair.values():
            # No gate-passing, timed candidate exists in either arm.
            ledger.finish_run(run_id, RunFinish(stop_reason="All candidates rejected by gate"))
    response = client.post(f"/runs/{source}/playbook/validation/{rule}/complete", headers=headers)
    assert response.status_code == 409
    assert "control candidate" in response.json()["detail"]
    assert ledger.get_playbook()["rules"][0]["status"] == "candidate"


def test_first_rsi_request_uses_initialized_ledger(monkeypatch):
    from kernelbench.ledger import RunNotFoundError

    class MissingRunLedger:
        def get_run(self, run_id):
            raise RunNotFoundError(run_id)

    ledger = MissingRunLedger()
    monkeypatch.setattr("kernelbench.api.Ledger", lambda database_url: ledger)
    app = create_app(replace(Settings.from_env(), auth_enabled=False))
    with TestClient(app) as client:
        response = client.post("/runs/run-missing/playbook/validation", json={"rule_id": "pb-missing"})
        assert response.status_code == 404
        assert app.state.ledger is ledger
