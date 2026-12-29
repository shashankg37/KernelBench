from __future__ import annotations

import json
import inspect
from pathlib import Path
from unittest.mock import patch

import pytest
from psycopg.errors import RaiseException
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.database import connect
from kernelbench.config import Settings
from kernelbench.colab_runner import ColabT4Runner, _colab_cli_script, _source_registered_for_inspection
from kernelbench.colab_eval import _exec_source
from kernelbench.gate import check_candidate
from kernelbench.ledger import Ledger
from kernelbench.models import (
    ApprovalRequest,
    CandidateSubmission,
    PlaybookProposal,
    PlaybookRuleDraft,
    PlaybookValidation,
    RunSpec,
    RunFinish,
    ValidationPair,
)


def spec() -> RunSpec:
    return RunSpec.model_validate(
        {
            "operator_id": "demo",
            "reference_code": "def reference(x): return torch.relu(x * 2 + 1)",
            "shapes": [{"shape": [17], "seed": 4}],
        }
    )


def candidate_code() -> str:
    return """@triton.jit
def _kernel(x_ptr, y_ptr, n, BLOCK: tl.constexpr):
    i = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)
    mask = i < n
    x = tl.load(x_ptr + i, mask=mask, other=0.0)
    tl.store(y_ptr + i, x, mask=mask)

def kernel(x):
    return x
"""


def test_ledger_replay_is_reconstructed_from_append_only_events(database_url: str) -> None:
    ledger = Ledger(database_url)
    created = ledger.create_run(spec())
    run_id = created["run_id"]
    candidate = ledger.add_candidate(
        run_id,
        CandidateSubmission(code=candidate_code(), strategy_note="baseline"),
    )

    replay = ledger.replay(run_id)

    assert replay["replay"] is True
    assert replay["candidates"][0]["candidate_id"] == candidate["data"]["candidate_id"]
    assert replay["spec"]["model_roles"] == {
        "generator": "agnes-3.0-flash",
        "planner": "agnes-3.0-flash",
    }
    with connect(database_url) as db:
        with pytest.raises(RaiseException, match="append-only"):
            db.execute("UPDATE events SET event_type = 'edited' WHERE run_id = %s", (run_id,))


def test_only_verified_faster_candidate_can_be_approved(database_url: str) -> None:
    ledger = Ledger(database_url)
    run_id = ledger.create_run(spec())["run_id"]
    candidate_id = ledger.add_candidate(run_id, CandidateSubmission(code=candidate_code()))["data"]["candidate_id"]

    with pytest.raises(ValueError, match="passed verification"):
        ledger.record_approval(
            run_id,
            ApprovalRequest(decision="approve", candidate_id=candidate_id),
        )

    ledger.record_candidate_result(
        run_id,
        candidate_id,
        {
            "status": "passed",
            "results": [{"speedup": 1.2}, {"speedup": 1.1}, {"speedup": 1.3}],
        },
    )
    decision = ledger.record_approval(
        run_id,
        ApprovalRequest(decision="approve", candidate_id=candidate_id, reviewer="reviewer"),
    )
    assert decision["event_type"] == "approval.recorded"
    assert ledger.get_run(run_id)["status"] == "approved"


def test_api_records_colab_not_configured_failure_without_secrets(database_url: str) -> None:
    settings = Settings.for_database(
        database_url,
        api_host="127.0.0.1",
        api_port=8765,
        colab_worker_url="",
        colab_worker_token="",
        execution_timeout_seconds=30,
        generator_model="agnes-3.0-flash",
        planner_model="agnes-3.0-flash",
        generator_selector="test-account/agnes-3.0-flash",
            auth_enabled=False,
    )
    ledger = Ledger(settings.database_url)
    client = TestClient(create_app(settings, ledger))
    created = client.post("/runs", json=spec().model_dump(mode="json"))
    run_id = created.json()["run_id"]
    candidate = client.post(
        f"/runs/{run_id}/candidates",
        json={"code": candidate_code(), "source_model": "agnes-3.0-flash"},
    ).json()
    candidate_id = candidate["candidate_id"]

    result = client.post(f"/runs/{run_id}/candidates/{candidate_id}/evaluate")

    assert result.status_code == 503
    run = client.get(f"/runs/{run_id}").json()
    assert run["candidates"][0]["evaluations"][-1]["status"] == "not_configured"
    assert "secret" not in result.text.lower()


def test_evaluation_rechecks_current_gate_for_stale_candidates(database_url: str) -> None:
    settings = Settings.for_database(
        database_url,
        api_host="127.0.0.1",
        api_port=8765,
        colab_worker_url="",
        colab_worker_token="",
        execution_timeout_seconds=30,
        generator_model="agnes-3.0-flash",
        planner_model="agnes-3.0-flash",
        generator_selector="test-account/agnes-3.0-flash",
            auth_enabled=False,
    )
    ledger = Ledger(settings.database_url)
    client = TestClient(create_app(settings, ledger))
    run_id = client.post("/runs", json=spec().model_dump(mode="json")).json()["run_id"]
    stale_candidate = ledger.add_candidate(
        run_id,
        CandidateSubmission(
            code="""@triton.jit
def _kernel(x_ptr, y_ptr, n, BLOCK: tl.constexpr):
    i = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)
    mask = i < n
    x = tl.load(x_ptr + i, mask=mask, other=0.0)
    tl.store(y_ptr + i, x, mask=mask)

def kernel(x):
    out = torch.empty_like(x)
    n = x.numel()
    block = 128
    grid = (tl.cdiv(n, block),)
    _kernel[grid](x, out, n, BLOCK=block)
    return out
"""
        ),
    )
    candidate_id = stale_candidate["data"]["candidate_id"]
    ledger.append(
        run_id,
        "gate.decided",
        {"candidate_id": candidate_id, "gate": "legacy-ast-rules", "passed": True, "reasons": []},
    )

    result = client.post(f"/runs/{run_id}/candidates/{candidate_id}/evaluate")

    assert result.status_code == 409
    assert "tl.cdiv" in result.json()["detail"]["reasons"][0]


def test_colab_runner_posts_spec_with_bearer_token() -> None:
    class Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def read(self):
            return b'{"status":"passed","gpu_name":"Tesla T4","results":[]}'

    settings = Settings(
        database_url="postgresql://localhost/kernelbench",
        api_host="127.0.0.1",
        api_port=8765,
        colab_worker_url="https://worker.example",
        colab_worker_token="test-token",
        execution_timeout_seconds=30,
        generator_model="agnes-3.0-flash",
        planner_model="agnes-3.0-flash",
        generator_selector="test-account/agnes-3.0-flash",
    )
    with patch("kernelbench.colab_runner.urlopen", return_value=Response()) as open_url:
        result = ColabT4Runner(settings).evaluate("run-1", spec(), candidate_code(), "candidate-1")

    request = open_url.call_args.args[0]
    payload = json.loads(request.data)
    assert request.full_url == "https://worker.example/evaluate"
    assert request.get_header("Authorization") == "Bearer test-token"
    assert payload["spec"]["operator_id"] == "demo"
    assert payload["candidate_id"] == "candidate-1"
    assert result["execution_backend"] == "colab"
    assert result["gpu_target"] == "T4"


def test_readiness_requires_colab_t4_and_does_not_expose_token() -> None:
    class Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def read(self):
            return b'{"cuda_available":true,"gpu_name":"Tesla T4"}'

    settings = Settings(
        database_url="postgresql://localhost/kernelbench",
        api_host="127.0.0.1",
        api_port=8765,
        colab_worker_url="https://worker.example",
        colab_worker_token="private-test-token",
        execution_timeout_seconds=30,
        generator_model="agnes-3.0-flash",
        planner_model="agnes-3.0-flash",
        generator_selector="test-account/agnes-3.0-flash",
    )
    with patch("kernelbench.config.urlopen", return_value=Response()):
        readiness = settings.readiness()

    assert readiness["checks"]["colab_t4"]["configured"] is True
    assert readiness["checks"]["colab_t4"]["gpu"] == "Tesla T4"
    assert "private-test-token" not in json.dumps(readiness)


def test_dynamic_source_is_available_to_triton_inspection() -> None:
    namespace: dict[str, object] = {}
    _exec_source("def candidate():\n    return 17\n", "<candidate>", namespace)

    assert inspect.getsource(namespace["candidate"]) == "def candidate():\n    return 17\n"


def test_colab_runner_wrapper_registers_dynamic_source() -> None:
    namespace: dict[str, object] = {}
    source = "def candidate():\n    return 23\n"
    exec(_source_registered_for_inspection(source, "<candidate>"), namespace, namespace)

    assert inspect.getsource(namespace["candidate"]) == source


def test_colab_cli_script_decodes_job_once(capsys: pytest.CaptureFixture[str]) -> None:
    job = {
        "run_id": "run-1",
        "candidate_id": "candidate-1",
        "spec": {"shapes": [{"shape": [17], "seed": 4}], "reference_code": "def reference(x):\n    return x\n"},
        "candidate_code": "def kernel(x):\n    return x\n",
        "timeout_seconds": 30,
    }
    script = _colab_cli_script(
        "def evaluate(job):\n    return {'status': 'passed', 'job': job}",
        job,
    )

    exec(script, {})
    result = json.loads(capsys.readouterr().out)

    assert result["status"] == "passed"
    assert result["job"] == job


def test_model_roles_cannot_silently_change() -> None:
    with pytest.raises(ValueError, match="model_roles"):
        RunSpec.model_validate(
            {
                "operator_id": "demo",
                "reference_code": "def reference(x): return x",
                "shapes": [{"shape": [4]}],
                "model_roles": {"generator": "agnes-3.0-pro", "planner": "agnes-3.0-flash"},
            }
        )


def test_precompile_gate_rejects_unsafe_or_unmasked_candidates() -> None:
    result = check_candidate(
        """import socket
@triton.jit
def _kernel(ptr, offsets):
    x = tl.load(ptr + offsets)
    tl.store(ptr + offsets, x)
def kernel(x): return x
"""
    )
    assert result.passed is False
    assert any("import is not allowed" in reason for reason in result.reasons)
    assert any("tl.load" in reason and "mask" in reason for reason in result.reasons)
    assert any("tl.store" in reason and "mask" in reason for reason in result.reasons)


def test_precompile_gate_accepts_masked_triton_candidate() -> None:
    assert check_candidate(candidate_code()).passed is True


def test_precompile_gate_rejects_tl_cdiv_from_host_entrypoint() -> None:
    code = """@triton.jit
def _triton_relu(x_ptr, out_ptr, n, BLOCK: tl.constexpr):
    offsets = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)
    mask = offsets < n
    values = tl.load(x_ptr + offsets, mask=mask, other=0.0)
    tl.store(out_ptr + offsets, values, mask=mask)

def kernel(x):
    out = torch.empty_like(x)
    n = x.numel()
    block = 128
    grid = (tl.cdiv(n, block),)
    _triton_relu[grid](x, out, n, BLOCK=block)
    return out
"""
    result = check_candidate(code)
    assert not result.passed
    assert any("tl.cdiv" in reason and "plain Python entrypoint" in reason for reason in result.reasons)
    assert check_candidate(code.replace("tl.cdiv(n, block)", "triton.cdiv(n, block)")).passed


def test_precompile_gate_rejects_jit_decorated_python_entrypoint() -> None:
    code = candidate_code().replace("def kernel(x):", "@triton.jit\ndef kernel(x):")
    result = check_candidate(code)
    assert not result.passed
    assert any("plain Python function" in reason for reason in result.reasons)


def test_playbook_requires_dev_evidence_and_heldout_gain_without_regressions(database_url: str) -> None:
    ledger = Ledger(database_url)
    dev_id = ledger.create_run(spec().model_copy(update={"split": "dev"}))["run_id"]
    proposal = ledger.propose_playbook_rules(
        PlaybookProposal(
            evidence_run_ids=[dev_id],
            rules=[PlaybookRuleDraft(pattern="mask tail elements", applies_when="the block has a partial final tile")],
        )
    )
    rule_id = proposal["created"][0]["rule_id"]

    held_out_evidence = ledger.create_run(spec().model_copy(update={"split": "held_out"}))["run_id"]
    with pytest.raises(ValueError, match="Dev evidence only"):
        ledger.propose_playbook_rules(
            PlaybookProposal(
                evidence_run_ids=[held_out_evidence],
                rules=[PlaybookRuleDraft(pattern="do not learn this", applies_when="always")],
            )
        )

    pairs = []
    for operator_id in ("heldout_a", "heldout_b"):
        control = ledger.create_run(
            spec().model_copy(update={"operator_id": operator_id, "split": "held_out", "playbook_rule_ids": []})
        )
        enabled = ledger.create_run(
            spec().model_copy(update={"operator_id": operator_id, "split": "held_out", "playbook_rule_ids": [rule_id]})
        )
        control_candidate = ledger.add_candidate(control["run_id"], CandidateSubmission(code=candidate_code()))
        enabled_candidate = ledger.add_candidate(enabled["run_id"], CandidateSubmission(code=candidate_code()))
        ledger.record_candidate_result(
            control["run_id"],
            control_candidate["data"]["candidate_id"],
            {"status": "passed", "results": [{"shape": [17], "seed": 4, "passed": True, "speedup": 1.0}]},
        )
        ledger.record_candidate_result(
            enabled["run_id"],
            enabled_candidate["data"]["candidate_id"],
            {"status": "passed", "results": [{"shape": [17], "seed": 4, "passed": True, "speedup": 1.2}]},
        )
        ledger.finish_run(control["run_id"], RunFinish(stop_reason="iteration budget reached"))
        ledger.finish_run(enabled["run_id"], RunFinish(stop_reason="iteration budget reached"))
        pairs.append(ValidationPair(control_run_id=control["run_id"], playbook_run_id=enabled["run_id"]))

    result = ledger.validate_playbook_rule(PlaybookValidation(rule_id=rule_id, pairs=pairs))

    assert result["promoted"] is True
    assert ledger.get_playbook()["rules"][0]["status"] == "active"
