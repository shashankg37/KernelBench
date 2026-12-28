"""API contract checks use an in-process client, with no network or model calls."""
from fastapi.testclient import TestClient
from layer_B.web import app
from layer_B.service import Service
from layer_B.models import Config
from layer_B.integrations import LocalIntelligence

def test_standalone_workspace_serves_shared_assets_without_exposing_repository():
    with TestClient(app) as client:
        for path in ['/kernelbench-logo.svg','/sign-in/mark.svg','/_astro/inter-latin-variable.Dx4kXJAl.woff2']:
            response = client.get(path)
            assert response.status_code == 200
            assert response.content
        for path in ['/server.py','/.env','/layer_B/service.py','/data/agnes-browser-ui-80792680.sqlite3']:
            assert client.get(path).status_code == 404
        response=client.get('/workbench/',follow_redirects=False)
        assert response.status_code == 307
        assert response.headers['location']=='http://127.0.0.1:4174/workbench/'

def test_workspace_snapshot_preserves_config_and_lineage_without_provider_sync(layer_b_database_url, monkeypatch):
    service = Service(layer_b_database_url, ai=LocalIntelligence(), offline=True)
    service.register("support", Config())
    import layer_B.api as routes
    monkeypatch.setattr(routes, "get_service", lambda: service)
    try:
        with TestClient(app) as client:
            response = client.get("/layer-b/workspace")
            assert response.status_code == 200
            snapshot = response.json()
            assert snapshot["agents"][0]["id"] == "support"
            assert snapshot["agents"][0]["created_at"]
            assert snapshot["versions"][0]["config"]["system_prompt"] == Config().system_prompt
            assert snapshot["health"]["langfuse"] == "local"
            assert snapshot["traces"] == []
            assert snapshot["links"][0]["relation"] == "baseline"
    finally:
        service.store.close()

def test_snapshot_redaction_keeps_generated_ids_and_dates_but_removes_payload_secrets(layer_b_database_url, monkeypatch):
    from layer_B.models import Trace, Step
    import layer_B.api as routes
    service = Service(layer_b_database_url, ai=LocalIntelligence(), offline=True)
    service.register("support", Config())
    identifier = "12345678-1234-1234-1234-123456789012"
    service.ingest(Trace(trace_id=identifier, execution_status="success", steps=[
        Step(step_type="tool", step_name="search_knowledge_base", input={"email":"private@example.com"})]), publish=False)
    monkeypatch.setattr(routes, "get_service", lambda: service)
    try:
        with TestClient(app) as client:
            response = client.get("/layer-b/workspace")
            trace = response.json()["traces"][0]
            assert trace["id"] == trace["trace_id"] == identifier
            assert "REDACTED" not in trace["created_at"]
            assert trace["steps"][0]["input"]["email"] == "[REDACTED]"
            assert "private@example.com" not in response.text
    finally:
        service.store.close()

def test_connected_api_journey_and_partial_writeback_retry(layer_b_database_url, monkeypatch):
    from layer_B.agent import SupportAgent, inject_fault, make_trace
    from layer_B.demo import REQUESTS
    import layer_B.api as routes

    class Provider:
        prompts = 0
        scores = 0
        def write_prompt(self, name, config):
            self.prompts += 1
            return {"version": 7}
        def write_score(self, *args):
            self.scores += 1
            if self.scores == 1:
                raise RuntimeError("simulated score write outage")

    service = Service(layer_b_database_url, ai=LocalIntelligence(), offline=True)
    cfg = inject_fault("vague_description")
    service.register("support", cfg)
    text, kind = REQUESTS["vague_description"]
    trace = make_trace(SupportAgent(cfg).run(text, kind))
    trace.agent_id = "support"
    service.ingest(trace, publish=False)
    service.lf = provider = Provider()
    monkeypatch.setattr(routes, "get_service", lambda: service)
    try:
        with TestClient(app) as client:
            snapshot = client.get("/layer-b/workspace").json()
            cluster = snapshot["clusters"][0]
            assert cluster["frequency"] == 1
            assert cluster["created_at"]
            diagnosis = client.post(f"/layer-b/clusters/{cluster['id']}/diagnose").json()
            patch = client.post(f"/layer-b/diagnoses/{diagnosis['id']}/patch").json()
            result = client.post(f"/layer-b/patches/{patch['id']}/evaluate",
                                 json={"seeds": [101, 202, 303], "judge": True})
            assert result.status_code == 200
            assert result.json()["eligible"]
            evaluation = client.get(f"/layer-b/evaluations/{result.json()['id']}").json()
            assert evaluation["failing"]["proposed"]["summary"]["pass_rate"]["mean"] == 1
            decision = client.post(f"/layer-b/patches/{patch['id']}/decide",
                                   json={"reviewer": "Test reviewer", "action": "approve"})
            assert decision.status_code == 200
            vid = decision.json()["version_id"]
            after = client.get("/layer-b/workspace").json()
            version = next(v for v in after["versions"] if v["id"] == vid)
            assert version["sync"] == "prompt_written"
            assert after["playbook"] and after["approvals"]
            assert client.post(f"/layer-b/versions/{vid}/sync").json()["sync"] == "synced"
            assert provider.prompts == 1
            assert provider.scores == 2
    finally:
        service.store.close()
