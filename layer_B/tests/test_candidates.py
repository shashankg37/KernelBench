import pytest
from layer_B.service import Service
from layer_B.integrations import LocalIntelligence
from layer_B.rag import RagConfig, RagRegistration, RagOutput, BenchmarkDataset, BaselineRequest
from layer_B.models import Decision
from layer_B.analysis_models import AnalysisRequest, StrategyRequest
from layer_B.patch_agent import CandidateRequest


@pytest.mark.parametrize("regress", [False, True])
def test_candidate_comparison_controls_approval(layer_b_database_url, regress):
    class Adapter:
        def run(self, *, question, config, config_version_id, trace_id):
            changed = config.system_prompt != "Original"
            answer = "good" if (changed and not (regress and question == "passing")) or (not changed and question == "passing") else "bad"
            return RagOutput(config_version_id=config_version_id, response=answer, retrieved_contexts=["context"]), .1
    class Scorer:
        def prepare(self, metrics): pass
        def score(self, sample, metrics): return {m: 1 if sample["response"] == "good" else .2 for m in metrics}
    service = Service(layer_b_database_url, ai=LocalIntelligence(), offline=True,
                      rag_adapter_factory=lambda _: Adapter(), rag_scorer_factory=Scorer)
    try:
        registration = service.register_rag(RagRegistration(agent_id="rag", adapter_key="key", config=RagConfig(system_prompt="Original")))
        dataset = service.create_dataset(BenchmarkDataset(name="cases", cases=[{"question": "failing"}, {"question": "passing"}]))
        baseline = service.baseline("rag", BaselineRequest(metrics=["faithfulness"], dataset_id=dataset["id"]))
        analysis = service.analyze_bottlenecks(baseline["id"], AnalysisRequest(trace_source="local"))
        plan = service.plan_strategies(analysis["id"], StrategyRequest(max_strategies=20))
        selected = next(s for s in plan["strategies"] if s["proposed_config"])
        candidate = service.create_candidate(plan["id"], CandidateRequest(strategy_id=selected["id"]))
        assert candidate["diff"]
        decision = Decision(action="approve", reviewer="reviewer")
        with pytest.raises(ValueError): service.decide_candidate(candidate["id"], decision)
        comparison = service.evaluate_candidate(candidate["id"])
        assert comparison["eligible"] is (not regress)
        assert service.store.get("Agent", "rag")["active_version"] == registration["config_version_id"]
        if regress:
            with pytest.raises(ValueError): service.decide_candidate(candidate["id"], decision)
        else:
            service.decide_candidate(candidate["id"], decision)
            assert service.store.get("Agent", "rag")["active_version"] == candidate["config_version_id"]
            with pytest.raises(ValueError): service.evaluate_candidate(candidate["id"])
    finally:
        service.store.close()

@pytest.mark.parametrize("mode", ["operational", "stale", "retry", "missing_scores", "external"])
def test_candidate_operational_and_failure_gates(layer_b_database_url, mode):
    runtimes = set()
    class Adapter:
        def apply_strategy(self, *, strategy, base_version, candidate_version, config):
            assert base_version not in runtimes
            runtimes.add(candidate_version)
            return {"candidate_version": candidate_version, "applied": True, "activated": False}
        def run(self, *, question, config, config_version_id, trace_id):
            changed = config.system_prompt != "Original" or config_version_id in runtimes
            return RagOutput(config_version_id=config_version_id, response="good", retrieved_contexts=["context"]), 1 if changed else 6
    class Scorer:
        broken = False
        def prepare(self, metrics):
            if self.broken and mode == "retry": raise ValueError("unavailable")
        def score(self, sample, metrics): return {m: None if self.broken else 1 for m in metrics}
    scorer = Scorer()
    service = Service(layer_b_database_url, ai=LocalIntelligence(), offline=True,
                      rag_adapter_factory=lambda _: Adapter(), rag_scorer_factory=lambda: scorer)
    try:
        registration = service.register_rag(RagRegistration(agent_id="rag", adapter_key="key", config=RagConfig(system_prompt="Original")))
        dataset = service.create_dataset(BenchmarkDataset(name="cases", cases=[{"question": "question"}]))
        baseline = service.baseline("rag", BaselineRequest(metrics=["faithfulness"], dataset_id=dataset["id"]))
        with service.store.transaction():
            plan_id = service.store.put("StrategyPlan", {"status":"proposed", "agent_id":"rag",
                "config_version_id": registration["config_version_id"], "evaluation_id": baseline["id"],
                "dataset_id": dataset["id"], "strategies":[{"id":"s1", "change_scope":"agent_code" if mode == "external" else "configuration",
                "proposed_config": None if mode == "external" else RagConfig(system_prompt="Faster").model_dump(),
                "acceptance_criteria":[{"metric":"avg_latency", "operator":"lte", "target":2}]}]})
        candidate = service.create_candidate(plan_id, CandidateRequest(strategy_id="s1"))
        if mode in ("retry", "missing_scores"):
            scorer.broken = True
            if mode == "retry":
                with pytest.raises(ValueError): service.evaluate_candidate(candidate["id"])
                assert service.store.get("RagCandidate", candidate["id"])["status"] == "draft"
            else:
                assert not service.evaluate_candidate(candidate["id"])["eligible"]
            scorer.broken = False
        comparison = service.evaluate_candidate(candidate["id"])
        assert comparison["eligible"]
        assert all(d["delta"] == 0 for d in comparison["deltas"])
        if mode == "stale":
            with service.store.transaction():
                agent = service.store.get("Agent", "rag")
                agent["active_version"] = "different-version"
                service.store.update("Agent", "rag", agent)
            with pytest.raises(ValueError, match="current"):
                service.decide_candidate(candidate["id"], Decision(action="approve", reviewer="reviewer"))
        else:
            service.decide_candidate(candidate["id"], Decision(action="approve", reviewer="reviewer"))
    finally:
        service.store.close()

@pytest.mark.parametrize("activated", [False, True])
def test_isolated_http_patch_receipt(activated):
    import httpx
    import json
    from layer_B.rag import HttpRagAdapter
    from layer_B.integrations import IntegrationError
    def respond(request):
        body = json.loads(request.content)
        assert body["activate"] is False
        assert body["base_version"] == "baseline"
        return httpx.Response(200, json={"candidate_version": body["candidate_version"], "applied": True, "activated": activated})
    adapter = HttpRagAdapter("https://agent.test/run", patch_url="https://agent.test/patch", transport=httpx.MockTransport(respond))
    kwargs = dict(strategy={"change_scope":"agent_code", "actions":["Fix repeated retrieval"]},
                  base_version="baseline", candidate_version="candidate", config=RagConfig(system_prompt="Prompt"))
    if activated:
        with pytest.raises(IntegrationError): adapter.apply_strategy(**kwargs)
    else:
        assert adapter.apply_strategy(**kwargs)["candidate_version"] == "candidate"
