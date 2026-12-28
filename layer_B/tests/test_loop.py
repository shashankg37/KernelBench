import json
import pytest
from fastapi.testclient import TestClient
from layer_B.agent import FAULTS, SupportAgent, inject_fault, make_trace
from layer_B.demo import REQUESTS
from layer_B.integrations import LocalIntelligence, AgnesIntelligence
from layer_B.models import Config, Decision, ReplayRequest, Step, Trace
from layer_B.service import Service
from layer_B.traces import Redactor, cluster

@pytest.fixture
def service(layer_b_database_url):
    s = Service(database_url=layer_b_database_url, ai=LocalIntelligence(), offline=True)
    yield s
    s.store.close()

def draft(s, fault="vague_description"):
    cfg = inject_fault(fault)
    s.register("agent", cfg)
    request, kind = REQUESTS[fault]
    t = make_trace(SupportAgent(cfg).run(request, kind))
    t.agent_id = "agent"
    s.ingest(t)
    c = s.clusters()[0]
    d = s.diagnose(c["id"])
    return s.propose(d["id"])

@pytest.mark.parametrize("fault", FAULTS)
def test_faults_and_full_replay(service, fault):
    p = draft(service, fault)
    assert p["fault"] == fault
    assert p["diff"]
    result = service.replay(p["id"], ReplayRequest(judge=True))
    assert result["eligible"]
    assert result["failing"]["baseline"]["summary"]["pass_rate"]["mean"] == 0
    assert result["failing"]["proposed"]["summary"]["pass_rate"]["mean"] == 1
    assert result["sealed_passing"]["proposed"]["summary"]["pass_rate"]["mean"] == 1
    assert result["judge"]["relevance"] == 1
    assert all(result["gates"].values())
    for dataset in ("failing", "sealed_passing"):
        for version in ("baseline", "proposed"):
            summary = result[dataset][version]["summary"]["pass_rate"]
            assert summary["min"] <= summary["mean"] <= summary["max"]
            for seed in result[dataset][version]["per_seed"]:
                for check in seed["check_counts"].values():
                    assert check["pass"] + check["fail"] == check["total"]
                    assert check["total"] <= result[dataset]["case_count"]
    assert result["failing"]["proposed"]["summary"]["avg_latency"]["stddev"] > 0
    assert "expected_tool" in result["failing"]["proposed"]["per_seed"][0]["checks"]

def test_redaction_before_adapter_calls(service):
    class Spy(LocalIntelligence):
        def diagnose(self, evidence):
            assert "person@example.com" not in json.dumps(evidence)
            assert "sk-abcdefgh12345678" not in json.dumps(evidence)
            return super().diagnose(evidence)
        def propose(self, diagnosis, baseline):
            assert "person@example.com" not in baseline.system_prompt
            return super().propose(diagnosis, baseline)
    service.ai = Spy()
    cfg = inject_fault("missing_instruction")
    cfg.system_prompt += " person@example.com"
    service.register("agent", cfg)
    t = Trace(agent_id="agent", execution_status="failed", steps=[
        Step(step_type="response", step_name="respond", input={"email": "person@example.com",
             "notes": "sk-abcdefgh12345678"}, error="missing_fields")])
    tid = service.ingest(t)
    assert "person@example.com" not in json.dumps(service.store.get("Trace", tid))
    d = service.diagnose(service.clusters()[0]["id"])
    service.propose(d["id"])

def test_redaction_patterns_and_custom_fields():
    r = Redactor(["private_field"])
    clean = r.clean({"private_field": 123, "text": "a@example.com 123-45-6789 4111 1111 1111 1111 +1 212 555 1212 Bearer abc.def"})
    assert clean["private_field"] == "[REDACTED]"
    for value in ("a@example.com", "123-45-6789", "4111", "212", "abc.def"):
        assert value not in clean["text"]
    assert r.passes()

def test_cluster_ranking():
    def trace(error, cost):
        return Trace(execution_status="failed", steps=[Step(step_type="tool", step_name="x", error=error, cost=cost)])
    groups = cluster([trace("a", 1), trace("a", 1), trace("b", 3)])
    assert [g["error_type"] for g in groups] == ["a", "b"]
    assert groups[0]["score"] == 4

def test_sealed_cases_never_reach_model(service):
    class Spy(LocalIntelligence):
        def diagnose(self, evidence):
            assert "What is the return policy?" not in json.dumps(evidence)
            return super().diagnose(evidence)
        def propose(self, diagnosis, baseline):
            assert "What is the return policy?" not in baseline.model_dump_json()
            return super().propose(diagnosis, baseline)
        def judge(self, cases, config):
            assert all(c["request"] != "What is the return policy?" for c in cases)
            assert all(c["request"] != "Find the setup guide" for c in cases)
            return super().judge(cases, config)
    service.ai = Spy()
    p = draft(service, "malformed_arguments")
    service.replay(p["id"], ReplayRequest(judge=True))

def test_judge_cannot_override_gate(service):
    p = draft(service)
    c = Config.model_validate(p["original"])
    edited = service.edit(p["id"], c)
    result = service.replay(edited["id"], ReplayRequest(judge=True))
    assert result["judge"]["relevance"] == 1
    assert not result["eligible"]
    with pytest.raises(ValueError):
        service.decide(edited["id"], Decision(reviewer="human", action="approve"))

def test_edit_invalidates_and_rejection_never_activates(service):
    p = draft(service)
    with pytest.raises(ValueError):
        service.decide(p["id"], Decision(reviewer="human", action="approve"))
    service.replay(p["id"], ReplayRequest())
    q = service.edit(p["id"], Config.model_validate(p["modified"]))
    assert q["revision"] == 2
    with pytest.raises(ValueError):
        service.decide(q["id"], Decision(reviewer="human", action="approve"))
    service.decide(q["id"], Decision(reviewer="human", action="reject"))
    with pytest.raises(ValueError):
        service.decide(q["id"], Decision(reviewer="human", action="approve"))
    assert len(service.store.list("ConfigVersion")) == 1
    assert not service.store.list("Playbook")

def test_approval_writeback_and_playbook(service):
    class Remote:
        def __init__(self):
            self.prompts, self.scores = [], []
        def write_prompt(self, name, config):
            self.prompts.append((name, config))
            return {"version": 7}
        def write_score(self, *args):
            self.scores.append(args)
    p = draft(service)
    service.lf = Remote()
    service.replay(p["id"], ReplayRequest())
    decision = service.decide(p["id"], Decision(reviewer="human", action="approve"))
    version = service.store.get("ConfigVersion", decision["version_id"])
    assert version["sync"] == "synced" and version["remote_version"] == 7
    assert len(service.lf.prompts) == len(service.lf.scores) == 1
    assert len(service.store.list("Playbook")) == len(service.store.list("Score")) == 1
    assert service.store.get("Agent", "agent")["active_version"] == decision["version_id"]
    service.sync_version(decision["version_id"])
    assert len(service.lf.prompts) == 1

def test_sealed_regression_blocks_gate(service):
    p = draft(service, "missing_instruction")
    c = Config.model_validate(p["modified"])
    c.argument_mode = "malformed"
    # The FAQ is a sealed passing case and the policy failure is fixed.
    q = service.edit(p["id"], c)
    result = service.replay(q["id"], ReplayRequest())
    assert result["failing"]["proposed"]["summary"]["pass_rate"]["mean"] == 1
    assert not result["eligible"]

def test_invalid_config_and_seeds(service):
    p = draft(service)
    c = Config.model_validate(p["modified"])
    c.tool_descriptions.pop("search_knowledge_base")
    with pytest.raises(ValueError):
        service.edit(p["id"], c)
    with pytest.raises(ValueError):
        service.replay(p["id"], ReplayRequest(seeds=[1, 1]))

def test_agnes_http_redacts_and_validates():
    import httpx
    from layer_B.models import Diagnosis
    seen = []
    def respond(request):
        seen.append(request)
        assert b"person@example.com" not in request.content
        body = {"failure_description": "failure", "root_cause": "cause", "affected_step": "select",
                "fault_category": "vague_description", "evidence": ["selection"], "confidence": 0.8,
                "recommended_correction": "clarify"}
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(body)}}]})
    ai = AgnesIntelligence("https://example.test/v1", "test-key", "pro", "pro",
                           transport=httpx.MockTransport(respond))
    assert isinstance(ai.diagnose({"text": "person@example.com"}), Diagnosis)
    assert seen[0].url.path == "/v1/chat/completions"
    assert json.loads(seen[0].content)["model"] == "pro"

def test_api(service, monkeypatch):
    import layer_B.api as api
    monkeypatch.setattr(api, "get_service", lambda: service)
    with TestClient(api.app) as client:
        assert client.get("/health").status_code == 200
        assert client.post("/agents", json={"agent_id": "agent", "config": inject_fault("retry_loop").model_dump()}).status_code == 200
        req, kind = REQUESTS["retry_loop"]
        t = make_trace(SupportAgent(inject_fault("retry_loop")).run(req, kind))
        t.agent_id = "agent"
        assert client.post("/traces", json=t.model_dump(mode="json")).status_code == 200
        cluster_id = client.get("/clusters").json()[0]["id"]
        d = client.post(f"/clusters/{cluster_id}/diagnose").json()
        p = client.post(f"/diagnoses/{d['id']}/patch").json()
        assert client.post(f"/patches/{p['id']}/decide", json={"reviewer": "human", "action": "approve"}).status_code == 409
        assert client.post(f"/patches/{p['id']}/evaluate", json={}).json()["eligible"]
        assert client.get(f"/patches/{p['id']}").json()["diagnosis"]
        assert client.post(f"/patches/{p['id']}/decide", json={"reviewer": "human", "action": "approve"}).status_code == 200
        assert client.get("/playbook").json()
        assert client.get("/traces/unknown").status_code == 404

def test_mcp_schemas_and_behavior(service, monkeypatch):
    import asyncio
    import layer_B.mcp_server as server
    monkeypatch.setattr(server, "get_service", lambda: service)
    p = draft(service)
    tools = asyncio.run(server.mcp.list_tools())
    assert {t.name for t in tools} == {"list_failed_traces", "get_trace_tree", "cluster_failures",
        "get_prompt_versions", "write_prompt_version", "write_scores"}
    assert all(t.inputSchema["type"] == "object" for t in tools)
    assert server.list_failed_traces()
    assert server.get_prompt_versions("agent")["local"]
    with pytest.raises(ValueError):
        server.write_prompt_version(p["base_version"])

def test_remote_failures_are_recoverable(service):
    class Remote:
        available = False
        prompt_calls = 0
        def write_trace(self, trace):
            if not self.available:
                raise RuntimeError("unavailable")
        def write_prompt(self, name, config):
            self.prompt_calls += 1
            return {"version": 1}
        def write_score(self, *args):
            if not self.available:
                raise RuntimeError("unavailable")
    remote = Remote()
    service.lf = remote
    config = inject_fault("vague_description")
    service.register("agent", config)
    req, kind = REQUESTS["vague_description"]
    trace = make_trace(SupportAgent(config).run(req, kind))
    trace.agent_id = "agent"
    service.ingest(trace)
    assert service.store.list("SyncEvent")[0]["status"] == "pending"
    c = service.clusters(sync=False)[0]
    d = service.diagnose(c["id"])
    p = service.propose(d["id"])
    service.replay(p["id"], ReplayRequest())
    decision = service.decide(p["id"], Decision(reviewer="human", action="approve"))
    assert service.store.get("ConfigVersion", decision["version_id"])["sync"] == "prompt_written"
    remote.available = True
    assert service.retry_exports()["retried"] == 1
    assert service.sync_version(decision["version_id"])["sync"] == "synced"
    assert remote.prompt_calls == 1

def test_redaction_gate_and_judge_failure(service, monkeypatch):
    from layer_B.integrations import IntegrationError
    p = draft(service)
    def unavailable(*args):
        raise IntegrationError("unavailable")
    service.ai.judge = unavailable
    monkeypatch.setattr(Redactor, "passes", lambda self: False)
    result = service.replay(p["id"], ReplayRequest(judge=True))
    assert result["judge"]["status"] == "unavailable"
    assert not result["eligible"]
    with pytest.raises(ValueError):
        service.decide(p["id"], Decision(reviewer="human", action="approve"))

def test_requested_changes_require_new_verification(service):
    p = draft(service)
    service.replay(p["id"], ReplayRequest())
    service.decide(p["id"], Decision(reviewer="human", action="request_changes"))
    with pytest.raises(ValueError):
        service.decide(p["id"], Decision(reviewer="human", action="approve"))
    with pytest.raises(ValueError):
        service.replay(p["id"], ReplayRequest())
    q = service.edit(p["id"], Config.model_validate(p["modified"]))
    assert q["revision"] == 2
    assert service.replay(q["id"], ReplayRequest())["eligible"]

def test_remote_trace_normalization(service):
    class Remote:
        def list_traces(self, limit):
            return [{"id": "remote-trace"}]
        def trace_detail(self, id):
            return {"id": id, "name": "external", "timestamp": "2026-01-01T00:00:00Z",
                "observations": [{"name": "tool", "level": "ERROR", "statusMessage": "schema_validation",
                                  "input": {"email": "person@example.com"}, "latency": 2}]}
    service.lf = Remote()
    assert service.sync_traces()["imported"] == 1
    assert service.sync_traces()["imported"] == 0
    row = service.traces(failed=True, slow=1)[0]
    assert row["steps"][0]["input"]["email"] == "[REDACTED]"


