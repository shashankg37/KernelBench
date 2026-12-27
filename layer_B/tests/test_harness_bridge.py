import pytest
from fastapi.testclient import TestClient
from layer_B.agent import inject_fault, SupportAgent, make_trace
from layer_B.demo import REQUESTS
from layer_B.integrations import LocalIntelligence
from layer_B.models import Config
from layer_B.service import Service

def test_harness_bridge_redacted_context_and_stale_baseline(tmp_path, monkeypatch):
    import layer_B.harness_api as bridge
    from layer_B.api import app
    s = Service(path=tmp_path / "bridge.sqlite3", ai=LocalIntelligence(), offline=True)
    monkeypatch.setattr(bridge, "get_service", lambda: s)
    try:
        cfg = inject_fault("missing_instruction")
        s.register("agent", cfg)
        request, kind = REQUESTS["missing_instruction"]
        trace = make_trace(SupportAgent(cfg).run(request + " person@example.com", kind))
        trace.agent_id = "agent"
        s.ingest(trace)
        cluster = s.clusters()[0]
        with TestClient(app) as client:
            context = client.get(f"/harness/clusters/{cluster['id']}/context").json()
            assert "person@example.com" not in str(context)
            diagnosis = s.ai.diagnose(context)
            response = client.post(f"/harness/clusters/{cluster['id']}/diagnosis", json=diagnosis.model_dump())
            assert response.status_code == 200
            did = response.json()["id"]
            proposal_context = client.get(f"/harness/diagnoses/{did}/context").json()
            assert set(proposal_context) == {"diagnosis", "baseline", "base_version"}
            proposal = s.ai.propose(diagnosis, Config.model_validate(proposal_context["baseline"]))
            body = {"base_version": "stale", "proposal": proposal.model_dump()}
            assert client.post(f"/harness/diagnoses/{did}/proposal", json=body).status_code == 409
            body["base_version"] = proposal_context["base_version"]
            response = client.post(f"/harness/diagnoses/{did}/proposal", json=body)
            assert response.status_code == 200
            assert response.json()["status"] == "draft"
    finally:
        s.store.close()

