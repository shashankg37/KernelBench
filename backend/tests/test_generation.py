import json
from dataclasses import replace
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

import pytest
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.generation import GenerationError, generate, parse_candidates
from kernelbench.gate import check_candidate
from kernelbench.ledger import Ledger
from kernelbench.models import ModelCall, RunSpec


def run_spec():
    return RunSpec(operator_id="relu", reference_code="def reference(x): return torch.relu(x)", shapes=[{"shape": [1025]}], iteration_budget=1)


def output():
    return json.dumps({"candidates": [{"code": f"import triton\n@triton.jit\ndef compute_{n}():\n    pass\ndef kernel(x):\n    return x", "strategy_note": f"strategy {n}"} for n in range(3)]})


@pytest.fixture
def manual(database_url):
    ledger = Ledger(database_url)
    run = ledger.create_run(run_spec())
    settings = replace(Settings.from_env(), database_url=database_url, generator_api_key="", auth_enabled=False)
    app = create_app(settings, ledger)
    client = TestClient(app)
    class FixtureHarness:
        def check_ready(self): pass
        def generate(self, run_id, generation_id, round_index, token):
            headers = {"Authorization": "Bearer " + token}
            call = ModelCall(role="generator", model="agnes-3.0-flash", selector="account/agnes-3.0-flash",
                             prompt="Generate candidates", output=output(), latency_ms=15)
            response = client.post(f'/runs/{run_id}/generation/{generation_id}/model-calls',
                                   json=call.model_dump(), headers=headers)
            assert response.status_code == 201, response.text
    app.state.harness_runner = FixtureHarness()
    return client, ledger, run, app


def test_generate_records_provenance_and_gates_without_executing_code(manual):
    client, ledger, run, app = manual
    path = f'/runs/{run["run_id"]}/generate'
    with patch("kernelbench.generation.build_opener", side_effect=AssertionError("Direct HTTP generation is forbidden")):
        response = client.post(path, json={})
    assert response.status_code == 201, response.text
    saved = response.json()
    assert len(saved["candidates"]) == 3
    assert all(candidate["gate"]["passed"] for candidate in saved["candidates"])
    assert all(not candidate.get("evaluations") for candidate in saved["candidates"])
    recorded = next(event for event in saved["events"] if event["event_type"] == "model.call")["data"]
    assert recorded["output"] == output() and recorded["generation_id"]
    assert any(e["event_type"] == "generation.completed" for e in saved["events"])
    assert not any(e["event_type"] in {"copilot.confirmed", "harness.claimed", "run.finished"} for e in saved["events"])
    assert client.post(path, json={}).status_code == 409
    assert client.post(path, json={"round_index": 1}).status_code == 409
    assert client.post('/runs/missing/generate', json={}).status_code == 404


def test_invalid_model_output_preserves_call_but_creates_no_candidates(manual):
    client, ledger, run, app = manual
    with patch(__name__ + '.output', return_value='{"candidates":[]}'):
        assert client.post(f'/runs/{run["run_id"]}/generate', json={}).status_code == 502
    saved = ledger.get_run(run["run_id"])
    assert saved["candidates"] == []
    assert any(event["event_type"] == "model.call" for event in saved["events"])
    assert saved["events"][-1]["event_type"] == "generation.failed"
    # A failed attempt releases the round; an explicit retry can succeed.
    assert client.post(f'/runs/{run["run_id"]}/generate', json={}).status_code == 201
    with pytest.raises(GenerationError):
        parse_candidates(json.dumps({"candidates": [{"code": "same"}] * 3}))


def test_harness_failure_and_missing_output_never_create_candidates(manual):
    from kernelbench.harness import HarnessError
    client, ledger, run, app = manual
    path = f'/runs/{run["run_id"]}/generate'
    with patch.object(app.state.harness_runner, 'check_ready', side_effect=HarnessError('Harness unavailable')):
        assert client.post(path, json={}).status_code == 503
    assert len(ledger.events(run['run_id'])) == 1
    for error in [HarnessError('deadline exceeded'), None]:
        with patch.object(app.state.harness_runner, 'generate', side_effect=error):
            assert client.post(path, json={}).status_code == 502
        assert not ledger.get_run(run['run_id'])['candidates']


def test_manual_generation_credential_is_limited_and_expires_with_attempt(manual):
    client, ledger, run, app = manual
    other = ledger.create_run(run_spec())
    rid = run['run_id']
    gid = ledger.begin_generation(rid, 0)
    headers = {'Authorization': 'Bearer ' + app.state.issue_workflow_token(rid, generation_id=gid)}
    assert client.get(f'/runs/{rid}', headers=headers).status_code == 200
    assert client.get('/playbook', headers=headers).status_code == 200
    for path in [f'/runs/{other["run_id"]}', '/overview', '/auth/me']:
        assert client.get(path, headers=headers).status_code == 403
    for suffix in ['/generate', '/candidates', '/finish', '/approval', '/harness/claim', '/model-calls', '/candidates/fake/evaluate']:
        assert client.post(f'/runs/{rid}' + suffix, json={}, headers=headers).status_code == 403
    call = ModelCall(role='generator', model='agnes-3.0-flash', selector='test', prompt='test', output=output(), latency_ms=1)
    path = f'/runs/{rid}/generation/{gid}/model-calls'
    assert client.post(path, json=call.model_dump()).status_code == 403
    assert client.post(path, json=call.model_dump(), headers=headers).status_code == 201
    ledger.fail_generation(rid, gid, 'test ended')
    assert client.post(path, json=call.model_dump(), headers=headers).status_code == 409


def test_concurrent_generate_starts_only_one_harness(manual):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    client, ledger, run, app = manual
    entered, release = Event(), Event()
    original = app.state.harness_runner.generate
    def generate_once(*args):
        entered.set()
        assert release.wait(10)
        original(*args)
    path = f'/runs/{run["run_id"]}/generate'
    with patch.object(app.state.harness_runner, 'generate', side_effect=generate_once) as harness:
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(client.post, path, json={})
            try:
                assert entered.wait(10)
                assert client.post(path, json={}).status_code == 409
                assert client.post(f'/runs/{run["run_id"]}/candidates', json={'code': 'def kernel(x): return x'}).status_code == 409
            finally:
                release.set()
            assert first.result().status_code == 201
        assert harness.call_count == 1


def test_http_generation_uses_flash_and_hides_provider_error_body():
    settings = replace(Settings.from_env(), generator_api_key="private-test-key", generator_api_base_url="https://apihub.agnes-ai.com/v1")
    opener = MagicMock()
    opener.open.return_value.__enter__.return_value.read.return_value = json.dumps({"choices": [{"message": {"content": output()}}]}).encode()
    with patch("kernelbench.generation.build_opener", return_value=opener):
        call = generate(settings, run_spec(), 0, [], [])
    request = opener.open.call_args.args[0]
    assert json.loads(request.data)["model"] == "agnes-3.0-flash"
    assert json.loads(request.data)["chat_template_kwargs"]["enable_thinking"] is False
    assert "private-test-key" not in call.model_dump_json()
    assert len(parse_candidates(call.output)) == 3
    opener.open.side_effect = HTTPError(request.full_url, 401, "private-test-key", {}, None)
    with patch("kernelbench.generation.build_opener", return_value=opener):
        with pytest.raises(GenerationError, match="HTTP 401") as error:
            generate(settings, run_spec(), 0, [], [])
    assert "private-test-key" not in str(error.value)


def test_generation_readiness_requires_harness_not_direct_api_key(tmp_path):
    settings = replace(Settings.from_env(), generator_api_key="private-test-key", generator_selector="", harness_workspace="")
    readiness = settings.readiness()
    assert readiness["checks"]["harness_generation"]["configured"] is False
    assert readiness["checks"]["agnes_generator_model"]["configured"] is False
    settings = replace(settings, generator_selector="account/agnes-3.0-flash", harness_workspace=str(tmp_path),
                       harness_command=(__import__('sys').executable,))
    assert settings.readiness()["checks"]["harness_generation"]["configured"] is True
    assert "private-test-key" not in json.dumps(readiness)


def test_gate_rejects_model_shadowing_its_triton_function():
    code = "import triton\n@triton.jit\ndef kernel(X):\n    pass\ndef kernel(x):\n    kernel[(1,)](x)\n    return x"
    result = check_candidate(code)
    assert result.passed is False
    assert "top-level function names must be unique: kernel" in result.reasons


def test_model_added_json_fences_preserve_valid_candidate_source():
    expected = parse_candidates(output())
    assert parse_candidates("```json\n" + output()) == expected
    assert parse_candidates("```JSON\n" + output() + "\n```") == expected
    with pytest.raises(GenerationError):
        parse_candidates("```json\n{\"candidates\": [")
