import pytest

from kernelbench.ledger import Ledger
from kernelbench.models import CandidateSubmission, DType, RunFinish, RunSpec


def test_rsi_memory_is_compatible_development_evidence_and_frozen(tmp_path):
    ledger = Ledger(tmp_path / "rsi.sqlite3")
    spec = RunSpec(operator_id="demo", split="dev", rsi_enabled=True,
                   reference_code="def reference(x): return x",
                   shapes=[{"shape": [17], "seed": 4}])
    code = "@triton.jit\ndef _k(x): pass\ndef kernel(x): return x"

    def complete(settings, speed):
        run_id = ledger.create_run(settings)["run_id"]
        candidate = ledger.add_candidate(run_id, CandidateSubmission(code=code))
        candidate_id = candidate["data"]["candidate_id"]
        assert ledger.get_run(run_id)["candidates"][0]["gate"]["passed"]
        ledger.record_candidate_result(run_id, candidate_id, {
            "status": "passed", "results": [{"shape": [17], "seed": 4, "passed": True, "speedup": speed}],
        })
        ledger.finish_run(run_id, RunFinish(stop_reason="done", best_candidate_id=candidate_id))
        return run_id, candidate_id

    source_id, candidate_id = complete(spec, 1.5)
    complete(spec.model_copy(update={"split": "held_out"}), 9.0)
    complete(spec.model_copy(update={"dtype": DType.FP16}), 8.0)
    target_id = ledger.create_run(spec)["run_id"]
    context = ledger.rsi_context(target_id)
    assert context["incumbent"]["run_id"] == source_id
    assert context["incumbent"]["candidate_id"] == candidate_id
    complete(spec, 2.0)
    assert ledger.rsi_context(target_id) == context
    assert sum(event["event_type"] == "rsi.context" for event in ledger.events(target_id)) == 1
    held_out = ledger.create_run(spec.model_copy(update={"split": "held_out"}))["run_id"]
    with pytest.raises(ValueError, match="development"):
        ledger.rsi_context(held_out)
