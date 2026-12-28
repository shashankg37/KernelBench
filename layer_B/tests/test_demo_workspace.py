from fastapi.testclient import TestClient

from layer_B.integrations import LocalIntelligence
from layer_B.service import Service


def test_demo_executions_appear_in_connected_workspace(layer_b_database_url, monkeypatch):
    import layer_B.api as api
    from layer_B.web import app

    service = Service(database_url=layer_b_database_url, ai=LocalIntelligence(), offline=True)
    monkeypatch.setattr(api, "get_service", lambda: service)
    try:
        with TestClient(app) as client:
            assert client.get("/agnes/").status_code == 200
            assert client.get("/layer-b/workspace").json()["agents"] == []
            response = client.post("/layer-b/demo/observe")
            assert response.status_code == 200, response.text
            workspace = client.get("/layer-b/workspace").json()
            assert len(workspace["agents"]) == 4
            assert len(workspace["traces"]) == 12
            assert workspace["clusters"]
            cluster = workspace["clusters"][0]
            diagnosis = client.post(f"/layer-b/clusters/{cluster['id']}/diagnose")
            assert diagnosis.status_code == 200
            proposal = client.post(f"/layer-b/diagnoses/{diagnosis.json()['id']}/patch")
            assert proposal.status_code == 200
            patch_id = proposal.json()["id"]
            evaluation = client.post(f"/layer-b/patches/{patch_id}/evaluate",
                                     json={"seeds": [11, 22, 33]})
            assert evaluation.status_code == 200 and evaluation.json()["eligible"]
            decision = client.post(f"/layer-b/patches/{patch_id}/decide",
                                   json={"reviewer": "tester", "action": "approve"})
            assert decision.status_code == 200
            workspace = client.get("/layer-b/workspace").json()
            assert any(v["id"] == decision.json()["version_id"] for v in workspace["versions"])
    finally:
        service.store.close()
