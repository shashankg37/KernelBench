import pytest

from kernelbench.ledger import Ledger
from kernelbench.models import ApprovalRequest, CandidateSubmission, RunFinish, RunSpec


def run_with_results(results):
    return {
        "spec": {"shapes": [{"shape": [4], "seed": 1}, {"shape": [8], "seed": 2}]},
        "candidates": [{"gate": {"passed": True}, "round_index": 0,
                        "evaluations": [{"status": "passed", "results": results}]}],
    }


def result(shape, seed, speedup):
    return {"shape": shape, "seed": seed, "speedup": speedup, "passed": True}


@pytest.mark.parametrize("results", [
    [],
    [result([4], 1, 1.2)],
    [result([4], 1, 1.2), result([4], 1, 1.3)],
    [result([4], 1, 1.2), result([8], 2, float("nan"))],
    [result([4], 1, 1.2), result([8], 3, 1.3)],
    [result([4], 1, 1.2), {**result([8], 2, 1.3), "passed": False}],
])
def test_incomplete_heldout_results_cannot_promote(results):
    with pytest.raises(ValueError, match="complete finite results"):
        Ledger._run_metrics(run_with_results(results))


def test_complete_heldout_results_are_matched_by_shape_and_seed():
    speed, iteration, shapes = Ledger._run_metrics(run_with_results([result([8], 2, 1.4), result([4], 1, 1.2)]))
    assert speed == pytest.approx(1.3)
    assert iteration == 1
    assert shapes == {"[4]@1": 1.2, "[8]@2": 1.4}


def test_incomplete_results_cannot_be_approved_or_finished(tmp_path):
    ledger = Ledger(tmp_path / "ledger.sqlite3")
    spec = RunSpec(operator_id="demo", reference_code="def reference(x): return x",
                   shapes=[{"shape": [4], "seed": 1}, {"shape": [8], "seed": 2}])
    run_id = ledger.create_run(spec)["run_id"]
    candidate = ledger.add_candidate(run_id, CandidateSubmission(
        code="@triton.jit\ndef _k(x): pass\ndef kernel(x): return x"))["data"]["candidate_id"]
    ledger.record_candidate_result(run_id, candidate, {"status": "passed", "results": [result([4], 1, 2)]})
    with pytest.raises(ValueError, match="complete finite results"):
        ledger.record_approval(run_id, ApprovalRequest(decision="approve", candidate_id=candidate))
    with pytest.raises(ValueError, match="complete finite results"):
        ledger.finish_run(run_id, RunFinish(stop_reason="done", best_candidate_id=candidate))


def test_duplicate_shape_seed_pairs_are_rejected():
    with pytest.raises(ValueError, match="unique"):
        RunSpec(operator_id="demo", reference_code="def reference(x): return x",
                shapes=[{"shape": [4], "seed": 1}, {"shape": [4], "seed": 1}])
