"""The connected RAG page consumes these API records across one agent's run."""
from fastapi.testclient import TestClient

from layer_B import api
from layer_B.integrations import LocalIntelligence
from layer_B.rag import RagOutput
from layer_B.service import Service


class Adapter:
    def run(self, *, question, config, config_version_id, trace_id):
        changed = config.system_prompt != "Original"
        answer = "good" if (changed or question == "passing") else "bad"
        return RagOutput(config_version_id=config_version_id, response=answer,
                         retrieved_contexts=["context"]), .1


class Scorer:
    def prepare(self, metrics):
        pass

    def score(self, sample, metrics):
        return {metric: 1 if sample["response"] == "good" else .2 for metric in metrics}


def test_rag_page_api_contract(tmp_path, monkeypatch):
    service = Service(tmp_path / "frontend.sqlite3", ai=LocalIntelligence(), offline=True,
                      rag_adapter_factory=lambda _: Adapter(), rag_scorer_factory=Scorer)
    monkeypatch.setattr(api, "get_service", lambda: service)
    client = TestClient(api.app)

    def post(path, body):
        response = client.post(path, json=body)
        assert response.status_code == 200, response.text
        return response.json()

    try:
        registration = post("/rag/agents", {"agent_id": "given-agent", "adapter_key": "configured",
            "config": {"system_prompt": "Original", "top_k": 5, "filters": {}}})
        dataset = post("/datasets", {"name": "cases", "cases": [
            {"question": "failing", "reference": "good"},
            {"question": "passing", "reference": "good"}]})
        baseline = post("/rag/agents/given-agent/baseline", {"dataset_id": dataset["id"], "metrics": ["exact_match"]})
        workspace = client.get("/workspace").json()
        assert workspace["agents"][0]["active_version"] == registration["config_version_id"]
        assert workspace["baseline_evaluations"][0]["id"] == baseline["id"]
        assert {row["evaluation_id"] for row in workspace["agent_runs"]} == {baseline["id"]}
        assert {row["evaluation_id"] for row in workspace["traces"]} == {baseline["id"]}
        report = client.get(f"/evaluations/{baseline['id']}").json()
        assert report["summary"]["metrics"]["exact_match"]["scored_cases"] == 2

        analysis = post(f"/evaluations/{baseline['id']}/bottlenecks", {"trace_source": "local"})
        assert analysis["findings"]
        assert client.get(f"/bottlenecks/{analysis['id']}/evidence").status_code == 200
        plan = post(f"/bottlenecks/{analysis['id']}/strategies", {})
        strategy = next(row for row in plan["strategies"] if row["proposed_config"])
        candidate = post(f"/strategies/{plan['id']}/candidates", {"strategy_id": strategy["id"]})
        comparison = post(f"/candidates/{candidate['id']}/evaluate", {})
        assert comparison["eligible"]
        assert comparison["candidate_id"] == candidate["id"]
        assert client.get(f"/comparisons/{comparison['id']}").json()["gates"] == comparison["gates"]

        workspace = client.get("/workspace").json()
        assert workspace["bottlenecks"][0]["evaluation_id"] == baseline["id"]
        assert workspace["strategies"][0]["analysis_id"] == analysis["id"]
        assert workspace["candidates"][0]["plan_id"] == plan["id"]
        assert workspace["candidates"][0]["comparison_id"] == comparison["id"]
        assert workspace["candidate_evaluations"][0]["id"] == comparison["candidate_evaluation_id"]
        assert workspace["agents"][0]["active_version"] == registration["config_version_id"]

        decision = post(f"/candidates/{candidate['id']}/decide", {
            "action": "approve", "reviewer": "reviewer", "comment": "Measured improvement"})
        assert decision["version_id"] == candidate["config_version_id"]
        assert client.get("/workspace").json()["agents"][0]["active_version"] == candidate["config_version_id"]
    finally:
        service.store.close()
