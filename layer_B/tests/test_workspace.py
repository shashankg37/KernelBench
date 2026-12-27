from fastapi.testclient import TestClient

from layer_B.integrations import LocalIntelligence
from layer_B.service import Service


def test_connected_workspace_journey(tmp_path, monkeypatch):
    import layer_B.api as api
    import layer_B.harness_api as harness
    from layer_B.web import app

    service = Service(path=tmp_path / "workspace.sqlite3", ai=LocalIntelligence(), offline=True)
    monkeypatch.setattr(api, "get_service", lambda: service)
    monkeypatch.setattr(harness, "get_service", lambda: service)
    try:
        with TestClient(app) as client:
            assert client.get("/agnes/").status_code == 200
            assert client.get("/layer-b/workspace").json()["agents"] == []
            assert client.post("/layer-b/harness/demo/observe").status_code == 200
            workspace = client.get("/layer-b/workspace").json()
            assert len(workspace["agents"]) == 4
            assert workspace["traces"] and workspace["clusters"]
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
            assert workspace["approvals"] and workspace["playbook"]
            assert any(v["id"] == decision.json()["version_id"] for v in workspace["versions"])
            assert client.get(f"/layer-b/evaluations/{evaluation.json()['id']}").status_code == 200
            assert workspace["links"]
    finally:
        service.store.close()
