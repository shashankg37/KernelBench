from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.gate import check_candidate
from kernelbench.ledger import Ledger
from kernelbench.models import (
    ApprovalRequest,
    CandidateSubmission,
    PlaybookProposal,
    PlaybookRuleDraft,
    PlaybookValidation,
    RunSpec,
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


def test_ledger_replay_is_reconstructed_from_append_only_events(tmp_path: Path) -> None:
    ledger = Ledger(tmp_path / "runs.sqlite3")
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
        "planner": "agnes-3.0-pro",
    }
    with sqlite3.connect(ledger.path) as db:
        with pytest.raises(sqlite3.IntegrityError, match="append-only"):
            db.execute("UPDATE events SET event_type = 'edited' WHERE run_id = ?", (run_id,))


def test_only_verified_faster_candidate_can_be_approved(tmp_path: Path) -> None:
    ledger = Ledger(tmp_path / "runs.sqlite3")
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


def test_api_records_modal_not_configured_failure_without_secrets(tmp_path: Path) -> None:
    settings = Settings(
        database_path=tmp_path / "api.sqlite3",
        api_host="127.0.0.1",
        api_port=8765,
        modal_app_name="test",
        modal_image=None,
        modal_gpu="T4",
        sandbox_timeout_seconds=30,
        sandbox_memory_mib=1024,
        sandbox_cpu_cores=1,
        generator_model="agnes-3.0-flash",
        planner_model="agnes-3.0-pro",
        generator_selector="test-account/agnes-3.0-flash",
    )
    ledger = Ledger(settings.database_path)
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


def test_model_roles_cannot_silently_change() -> None:
    with pytest.raises(ValueError, match="model_roles"):
        RunSpec.model_validate(
            {
                "operator_id": "demo",
                "reference_code": "def reference(x): return x",
                "shapes": [{"shape": [4]}],
                "model_roles": {"generator": "agnes-3.0-pro", "planner": "agnes-3.0-pro"},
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


def test_playbook_requires_dev_evidence_and_heldout_gain_without_regressions(tmp_path: Path) -> None:
    ledger = Ledger(tmp_path / "playbook.sqlite3")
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
            {"status": "passed", "results": [{"speedup": 1.0}]},
        )
        ledger.record_candidate_result(
            enabled["run_id"],
            enabled_candidate["data"]["candidate_id"],
            {"status": "passed", "results": [{"speedup": 1.2}]},
        )
        pairs.append(ValidationPair(control_run_id=control["run_id"], playbook_run_id=enabled["run_id"]))

    result = ledger.validate_playbook_rule(PlaybookValidation(rule_id=rule_id, pairs=pairs))

    assert result["promoted"] is True
    assert ledger.get_playbook()["rules"][0]["status"] == "active"
