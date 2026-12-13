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


def test_generate_records_provenance_and_gates_without_executing_code(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    run = ledger.create_run(run_spec())
    settings = replace(Settings.from_env(), generator_api_key="", execution_backend="colab", auth_enabled=False)
    client = TestClient(create_app(settings, ledger))
    path = f'/runs/{run["run_id"]}/generate'
    assert client.post(path, json={}).status_code == 503
    call = ModelCall(role="generator", model="agnes-3.0-flash", selector="https://apihub.agnes-ai.com/v1/agnes-3.0-flash", prompt="Generate candidates", output=output(), latency_ms=15)
    with patch("kernelbench.api.generate", return_value=call):
        response = client.post(path, json={})
    assert response.status_code == 201
    saved = response.json()
    assert len(saved["candidates"]) == 3
    assert all(candidate["gate"]["passed"] for candidate in saved["candidates"])
    assert all(not candidate.get("evaluations") for candidate in saved["candidates"])
    recorded = next(event for event in saved["events"] if event["event_type"] == "model.call")["data"]
    assert recorded["output"] == call.output and recorded["model"] == "agnes-3.0-flash"
    assert client.post(path, json={}).status_code == 409
    assert client.post(path, json={"round_index": 1}).status_code == 409
    assert client.post('/runs/missing/generate', json={}).status_code == 404


def test_invalid_model_output_preserves_call_but_creates_no_candidates(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    run = ledger.create_run(run_spec())
    client = TestClient(create_app(replace(Settings.from_env(), execution_backend="colab", auth_enabled=False), ledger))
    call = ModelCall(role="generator", model="agnes-3.0-flash", selector="test", prompt="test", output='{"candidates":[]}', latency_ms=1)
    with patch("kernelbench.api.generate", return_value=call) as model:
        assert client.post(f'/runs/{run["run_id"]}/generate', json={}).status_code == 502
    assert model.call_count == 3
    saved = ledger.get_run(run["run_id"])
    assert saved["candidates"] == []
    assert any(event["event_type"] == "model.call" for event in saved["events"])
    with pytest.raises(GenerationError):
        parse_candidates(json.dumps({"candidates": [{"code": "same"}] * 3}))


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


def test_direct_generation_readiness_does_not_require_harness_selector():
    settings = replace(Settings.from_env(), generator_api_key="private-test-key", generator_selector="", colab_worker_url="", colab_worker_token="")
    readiness = settings.readiness()
    assert readiness["checks"]["http_generation"]["configured"] is True
    assert readiness["checks"]["agnes_generator_model"]["configured"] is True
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
