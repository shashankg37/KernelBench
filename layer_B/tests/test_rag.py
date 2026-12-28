"""Real HTTP adapter and baseline workflow contracts; no external credentials needed."""
import json
from datetime import timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from layer_B.integrations import IntegrationError, LocalIntelligence
from layer_B.models import Step, Trace, now
from layer_B.rag import (HttpRagAdapter, RagConfig, RagRegistration, RagOutput,
                         BenchmarkDataset, BaselineRequest, RagasScorer)
from layer_B.service import Service


class Scorer:
    def prepare(self, metrics):
        pass

    def score(self, sample, metrics):
        assert "private@example.com" not in json.dumps(sample)
        return {m: 0.75 for m in metrics}


@pytest.fixture
def service(layer_b_database_url):
    def respond(request):
        body = json.loads(request.content)
        assert "reference" not in body
        assert body["config"]["top_k"] == 3
        assert request.headers["X-Layer-B-Trace-Id"] == body["trace_id"]
        return httpx.Response(200, json={"config_version_id": body["config_version_id"],
            "response": "Contact private@example.com", "retrieved_contexts": ["private@example.com"],
            "tokens": 12, "cost": 0.01})
    adapter = HttpRagAdapter("https://agent.test/run", transport=httpx.MockTransport(respond))
    s = Service(layer_b_database_url, ai=LocalIntelligence(), offline=True,
                rag_adapter_factory=lambda key: adapter, rag_scorer_factory=Scorer)
    s.register_rag(RagRegistration(agent_id="real-rag", adapter_key="support",
                                  config=RagConfig(system_prompt="Use context", top_k=3)))
    yield s
    s.store.close()


def dataset(service, **case):
    return service.create_dataset(BenchmarkDataset(name="support", cases=[
        {"question": "Who should I contact?", **case}]))["id"]


def test_baseline_api_persists_version_dataset_outputs_and_trace_lineage(service, monkeypatch):
    import layer_B.api as api
    monkeypatch.setattr(api, "get_service", lambda: service)
    with TestClient(api.app) as client:
        ds = client.post("/datasets", json={"name": "support", "cases": [
            {"question": "Contact private@example.com", "reference": "Contact support"}]}).json()
        result = client.post("/rag/agents/real-rag/baseline", json={
            "dataset_id": ds["id"], "metrics": ["faithfulness", "context_recall"]})
        assert result.status_code == 200, result.text
        report = result.json()
        assert report["status"] == "completed"
        assert report["summary"]["metrics"]["faithfulness"]["mean"] == .75
        assert report["summary"]["usage"]["known_tokens"] == 12
        assert report["summary"]["avg_latency"] > 0
        assert "private@example.com" not in result.text
        row = report["cases"][0]
        trace = service.store.get("Trace", row["trace_id"])
        assert trace["config_version_id"] == report["config_version_id"]
        assert trace["evaluation_id"] == report["id"]
        assert trace["dataset_id"] == ds["id"]
        assert trace["steps"][0]["started_at"]
        assert client.get(f"/evaluations/{report['id']}").json()["cases"] == report["cases"]
        assert client.get("/evaluations").json()[0]["kind"] == "baseline"
        snapshot = client.get("/workspace").json()
        assert snapshot["agent_runs"]
        assert snapshot["baseline_evaluations"][0]["id"] == report["id"]
        assert snapshot["evaluations"] == []
        assert client.get(f"/datasets/{ds['id']}").status_code == 200
        links = list(service.store.db.execute("SELECT relation FROM links WHERE source=?", (row["run_id"],)))
        assert {r["relation"] for r in links} == {"evaluation", "trace", "configuration"}


def test_reference_preflight_and_demo_guard(service):
    ds = dataset(service)
    with pytest.raises(ValueError, match="reference"):
        service.baseline("real-rag", BaselineRequest(dataset_id=ds, metrics=["context_recall"]))
    assert not service.store.list("Evaluation")
    from layer_B.models import Config
    service.register("demo", Config())
    with pytest.raises(ValueError, match="RAG agent"):
        service.baseline("demo", BaselineRequest(metrics=["faithfulness"], dataset_id=ds))


@pytest.mark.parametrize("failure", ["execution", "scoring", "nan"])
def test_failed_execution_or_scoring_is_persisted_without_fake_scores(service, failure):
    ds = dataset(service)
    if failure == "execution":
        class Broken:
            def run(self, **kwargs):
                raise RuntimeError("password=private-secret")
        service.rag_adapter_factory = lambda _: Broken()
    else:
        class BrokenScorer(Scorer):
            def score(self, sample, metrics):
                if failure == "scoring":
                    raise RuntimeError("password=private-secret")
                return {m: float("nan") for m in metrics}
        service.rag_scorer_factory = BrokenScorer
    report = service.baseline("real-rag", BaselineRequest(metrics=["faithfulness"], dataset_id=ds))
    assert report["status"] == "failed"
    assert report["summary"]["metrics"]["faithfulness"] == {
        "mean": None, "scored_cases": 0, "total_cases": 1}
    assert "private-secret" not in json.dumps(report)
    assert service.traces()[0]["execution_status"] == ("failed" if failure == "execution" else "success")


def test_http_adapter_rejects_wrong_version_and_redirects():
    for response in [httpx.Response(200, json={"config_version_id": "other", "response": "Answer", "retrieved_contexts": []}),
                     httpx.Response(302, headers={"location": "https://other.test"})]:
        adapter = HttpRagAdapter("https://agent.test", transport=httpx.MockTransport(lambda _: response))
        with pytest.raises(IntegrationError):
            adapter.run(question="Question", config=RagConfig(system_prompt="Prompt"),
                        config_version_id="expected", trace_id="a" * 32)


def test_operator_endpoint_configuration_and_registration(service, monkeypatch):
    monkeypatch.setenv("LAYER_B_RAG_ENDPOINTS", json.dumps({"support": {
        "url": "https://agent.test/run", "api_key_env": "RAG_TEST_KEY"}}))
    monkeypatch.setenv("RAG_TEST_KEY", "endpoint-secret")
    assert HttpRagAdapter.from_key("support").api_key == "endpoint-secret"
    with pytest.raises(ValueError):
        HttpRagAdapter.from_key("unknown")
    with pytest.raises(ValueError, match="already exists"):
        service.register_rag(RagRegistration(agent_id="real-rag", adapter_key="support",
                                            config=RagConfig(system_prompt="Use context")))
    assert "endpoint-secret" not in json.dumps(service.store.list("Agent"))


def test_trace_export_retry_and_real_recorded_timings(service):
    from layer_B.rag_tracing import recorded_spans
    class Remote:
        available = False
        def write_trace(self, trace):
            if not self.available:
                raise RuntimeError("unavailable")
    service.lf = remote = Remote()
    report = service.baseline("real-rag", BaselineRequest(metrics=["faithfulness"], dataset_id=dataset(service)))
    trace = Trace.model_validate(service.store.get("Trace", report["cases"][0]["trace_id"]))
    start = trace.steps[0].started_at
    trace.steps.append(Step(step_type="retrieval", step_name="retrieve", latency=.001,
                            started_at=start, ended_at=start + timedelta(milliseconds=1)))
    spans = recorded_spans(trace)
    root = next(s for s in spans if s.name == "real-rag")
    child = next(s for s in spans if s.name == "retrieve")
    assert root.context.trace_id == int(trace.trace_id, 16)
    assert root.end_time > root.start_time
    assert child.parent.span_id == root.context.span_id
    assert child.end_time - child.start_time == pytest.approx(1_000_000, abs=500)
    assert [s.context.span_id for s in recorded_spans(trace)] == [s.context.span_id for s in spans]
    assert service.store.list("SyncEvent")[0]["status"] == "pending"
    remote.available = True
    assert service.retry_exports()["retried"] == 1


def test_ragas_real_metric_runs_with_local_test_llm(monkeypatch):
    monkeypatch.setenv("RAGAS_DO_NOT_TRACK", "true")
    from ragas.llms.base import InstructorBaseRagasLLM
    class TestLLM(InstructorBaseRagasLLM):
        def generate(self, prompt, response_model):
            outputs = {
                "StatementGeneratorOutput": {"statements": ["Returns last 30 days."]},
                "NLIStatementOutput": {"statements": [{"statement": "Returns last 30 days.", "reason": "Supported", "verdict": 1}]},
                "ContextPrecisionOutput": {"reason": "Supported", "verdict": 1},
                "ContextRecallOutput": {"classifications": [{"statement": "Returns last 30 days.", "reason": "Supported", "attributed": 1}]},
                "ClaimDecompositionOutput": {"claims": ["Returns last 30 days."]}}
            return response_model.model_validate(outputs[response_model.__name__])
        async def agenerate(self, prompt, response_model):
            return self.generate(prompt, response_model)
    scorer = RagasScorer(llm=TestLLM())
    metrics = ["faithfulness", "context_precision", "context_recall", "factual_correctness"]
    scorer.prepare(metrics)
    scores = scorer.score({"user_input": "How long can I return an item?", "response": "Returns last 30 days.",
                           "reference": "Returns last 30 days.",
                           "retrieved_contexts": ["Returns last 30 days."]}, metrics)
    assert all(value == pytest.approx(1.0) for value in scores.values()), scores


def test_ragas_requires_explicit_evaluator_model(monkeypatch):
    monkeypatch.delenv("AGNES_EVALUATOR_MODEL", raising=False)
    monkeypatch.delenv("AGNES_PLANNER_MODEL", raising=False)
    monkeypatch.delenv("RAGAS_MODEL", raising=False)
    with pytest.raises(ValueError, match="RAGAS_MODEL"):
        RagasScorer().prepare(["faithfulness"])


def test_ragas_evaluator_provider_contract_without_network(monkeypatch):
    import openai
    monkeypatch.setenv("RAGAS_DO_NOT_TRACK", "true")
    monkeypatch.setenv("RAGAS_API_KEY", "test-evaluator-key")
    monkeypatch.setenv("RAGAS_MODEL", "test-evaluator")
    monkeypatch.setenv("RAGAS_BASE_URL", "https://evaluator.test/v1")
    requests = []
    def respond(request):
        body = json.loads(request.content)
        requests.append(body)
        assert request.url.path == "/v1/chat/completions"
        assert request.headers["Authorization"] == "Bearer test-evaluator-key"
        assert body["response_format"]["type"] == "json_object"
        outputs = [
            {"statements": ["Returns last 30 days."]},
            {"statements": [{"statement": "Returns last 30 days.", "reason": "Supported", "verdict": 1}]}]
        return httpx.Response(200, json={"id": "completion-test", "object": "chat.completion",
            "created": 1, "model": body["model"], "choices": [{"index": 0, "finish_reason": "stop",
                "message": {"role": "assistant", "content": json.dumps(outputs[len(requests) - 1])}}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 10, "total_tokens": 20}})
    original_client = openai.AsyncOpenAI
    class TestClient(original_client):
        def __init__(self, **kwargs):
            super().__init__(**kwargs, http_client=httpx.AsyncClient(transport=httpx.MockTransport(respond)))
    monkeypatch.setattr(openai, "AsyncOpenAI", TestClient)
    scorer = RagasScorer()
    scorer.prepare(["faithfulness"])
    result = scorer.score({"user_input": "How long?", "response": "Returns last 30 days.",
                           "retrieved_contexts": ["Returns last 30 days."]}, ["faithfulness"])
    assert result == {"faithfulness": 1.0}
    assert len(requests) == 2
    assert all(request["model"] == "test-evaluator" for request in requests)


def test_mixed_case_coverage_and_unknown_usage(service):
    class PartialScorer(Scorer):
        calls = 0
        def score(self, sample, metrics):
            self.calls += 1
            return {m: .8 if self.calls == 1 else None for m in metrics}
    service.rag_scorer_factory = PartialScorer
    ds = service.create_dataset(BenchmarkDataset(name="mixed", cases=[
        {"question": "First"}, {"question": "Second"}]))["id"]
    report = service.baseline("real-rag", BaselineRequest(metrics=["faithfulness"], dataset_id=ds))
    assert report["status"] == "completed_with_errors"
    assert report["summary"]["metrics"]["faithfulness"] == {
        "mean": .8, "scored_cases": 1, "total_cases": 2}


def test_langfuse_otlp_failure_is_queued_by_existing_ingestion(service, monkeypatch):
    from layer_B import rag_tracing
    from layer_B.integrations import Langfuse
    from opentelemetry.sdk.trace.export import SpanExportResult
    exported = []
    class Exporter:
        def __init__(self, **kwargs):
            assert kwargs["endpoint"] == "https://langfuse.test/api/public/otel/v1/traces"
            assert kwargs["headers"]["x-langfuse-ingestion-version"] == "4"
        def export(self, spans):
            exported.extend(spans)
            return SpanExportResult.FAILURE
        def shutdown(self):
            pass
    monkeypatch.setattr(rag_tracing, "OTLPSpanExporter", Exporter)
    service.lf = Langfuse("https://langfuse.test", "public", "secret")
    report = service.baseline("real-rag", BaselineRequest(metrics=["faithfulness"], dataset_id=dataset(service)))
    assert report["status"] == "completed"
    assert len(exported) == 1
    assert service.store.list("SyncEvent")[0]["status"] == "pending"


def test_registration_api_and_dataset_validation(service, monkeypatch):
    import layer_B.api as api
    monkeypatch.setattr(api, "get_service", lambda: service)
    with TestClient(api.app) as client:
        body = {"agent_id": "second-rag", "adapter_key": "support", "config": {"system_prompt": "Use context"}}
        result = client.post("/rag/agents", json=body)
        assert result.status_code == 200
        assert result.json()["config_version_id"]
        assert client.post("/rag/agents", json=body).status_code == 409
        assert client.post("/datasets", json={"name": "invalid", "cases": [
            {"id": "duplicate", "question": "a"}, {"id": "duplicate", "question": "b"}]}).status_code == 422


def test_parent_execution_does_not_double_count_child_duration_and_cost(service):
    from layer_B.traces import cluster
    trace = Trace(agent_id="real-rag", execution_status="failed", steps=[
        Step(step_type="agent", step_name="rag.execute", latency=2, cost=.1),
        Step(step_type="tool", step_name="retrieve", latency=1.5, cost=.05, error="timeout")])
    service.ingest(trace, publish=False)
    assert not service.traces(slow=3)
    assert service.traces(slow=1)
    assert cluster([trace])[0]["cost"] == .1

def test_model_free_ragas_never_constructs_evaluator(monkeypatch):
    import openai
    monkeypatch.setattr(openai, 'AsyncOpenAI', lambda **kwargs: pytest.fail('No evaluator model allowed'))
    scorer = RagasScorer()
    scorer.prepare(['exact_match', 'string_presence'])
    assert scorer.score({'response':'hello world','reference':'hello'}, ['exact_match','string_presence']) == {'exact_match':0.0,'string_presence':1.0}
    assert scorer.describe()['mode'] == 'model_free'
    from layer_B.rag import BaselineRequest
    assert BaselineRequest(dataset_id='dataset').metrics == ['faithfulness']


def test_ragas_uses_agnes_evaluator_configuration(monkeypatch):
    for name in ("RAGAS_MODEL", "RAGAS_API_KEY", "RAGAS_BASE_URL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AGNES_API_KEY", "test-agnes-key")
    monkeypatch.setenv("AGNES_EVALUATOR_MODEL", "configured-agnes-route")
    monkeypatch.setenv("AGNES_API_BASE_URL", "https://agnes.test/v1")
    scorer = RagasScorer()
    scorer.prepare(["faithfulness", "context_recall"])
    assert scorer.model == "configured-agnes-route"
    assert scorer.client_settings["api_key"] == "test-agnes-key"
    assert scorer.client_settings["base_url"] == "https://agnes.test/v1"
    assert not scorer.model_free
