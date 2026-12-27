from __future__ import annotations

from dataclasses import replace
from pathlib import Path
from time import monotonic
from typing import Any

from fastapi import FastAPI, HTTPException

from .config import Settings
from .auth import install_auth
from .ledger import OperationInProgressError, Ledger, RunNotFoundError
from .overview import summarize
from .generation import GenerationError, GenerationNotConfigured, generate, parse_candidates
from .colab_runner import ColabCliT4Runner, ColabExecutionError, ColabNotConfiguredError, ColabT4Runner
from .modal_runner import ModalExecutionError, ModalNotConfiguredError, ModalSandboxRunner
from .models import (
    ApprovalRequest,
    CandidateBatch,
    CandidateSubmission,
    GenerationRequest,
    ModelCall,
    PlaybookProposal,
    PlaybookValidation,
    PlannerOutput,
    RunFinish,
    RunFailure,
    RunSpec,
)

TERMINAL_RUN_STATUSES = frozenset({
    "finished", "finished_with_candidate", "failed", "approved", "rejected", "revision_requested",
})


def create_app(settings: Settings | None = None, ledger: Ledger | None = None) -> FastAPI:
    active_settings = settings or Settings.from_env()
    active_ledger = ledger or Ledger(active_settings.database_path)
    if active_settings.execution_backend not in {"colab_cli", "colab", "modal"}:
        raise ValueError("KERNELBENCH_EXECUTION_BACKEND must be 'colab', 'colab_cli', or 'modal'.")
    app = FastAPI(title="KernelBench backend", version="0.1.0")
    app.state.settings = active_settings
    app.state.ledger = active_ledger
    install_auth(app, active_settings)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/ready")
    def ready() -> dict[str, object]:
        return active_settings.readiness()

    @app.get("/overview")
    def get_overview() -> dict[str, Any]:
        return summarize(active_ledger.list_runs(), active_ledger.get_playbook())

    @app.post("/runs", status_code=201)
    def create_run(spec: RunSpec) -> dict[str, Any]:
        usable_rules = {
            item["rule_id"]
            for item in active_ledger.get_playbook()["rules"]
            if item["status"] in {"active", "candidate"}
        }
        unavailable = set(spec.playbook_rule_ids) - usable_rules
        if unavailable:
            raise HTTPException(status_code=409, detail=f"Unknown or inactive Playbook rules: {sorted(unavailable)}")
        return active_ledger.create_run(spec)

    @app.get("/runs/{run_id}")
    def get_run(run_id: str) -> dict[str, Any]:
        try:
            return active_ledger.get_run(run_id)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error

    @app.get("/runs/{run_id}/replay")
    def replay_run(run_id: str) -> dict[str, Any]:
        try:
            return active_ledger.replay(run_id)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error

    @app.post("/runs/{run_id}/rsi-context")
    def capture_rsi_context(run_id: str) -> dict[str, Any]:
        try:
            return active_ledger.rsi_context(run_id)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except OperationInProgressError as error:
            raise HTTPException(status_code=409, detail="RSI context capture is already in progress") from error
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error

    @app.post("/runs/{run_id}/candidates", status_code=201)
    def submit_candidate(run_id: str, submission: CandidateSubmission) -> dict[str, Any]:
        try:
            with active_ledger.operation_lease(run_id, "workflow", 30):
                run = active_ledger.get_run(run_id)
                if run["status"] in TERMINAL_RUN_STATUSES:
                    raise HTTPException(status_code=409, detail="Run is already terminal")
                if submission.round_index >= run["spec"]["iteration_budget"]:
                    raise HTTPException(status_code=409, detail="Round exceeds this run's iteration budget")
                event = active_ledger.add_candidate(run_id, submission)
                candidate_id = event["data"]["candidate_id"]
                return next(item for item in active_ledger.get_run(run_id)["candidates"] if item["candidate_id"] == candidate_id)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except OperationInProgressError as error:
            raise HTTPException(status_code=409, detail="Generation for this round is already in progress") from error

    @app.post("/runs/{run_id}/candidate-batches", status_code=201)
    def submit_batch(run_id: str, batch: CandidateBatch) -> dict[str, Any]:
        round_index = batch.candidates[0].round_index
        try:
            with active_ledger.operation_lease(run_id, "workflow", 30):
                run = active_ledger.get_run(run_id)
                if run["status"] in TERMINAL_RUN_STATUSES:
                    raise HTTPException(status_code=409, detail="Run is already terminal")
                if round_index >= run["spec"]["iteration_budget"]:
                    raise HTTPException(status_code=409, detail="Round exceeds this run's iteration budget")
                if any(item["round_index"] == round_index for item in run["candidates"]):
                    raise HTTPException(status_code=409, detail="This round already has candidates")
                events = active_ledger.add_candidates(run_id, batch.candidates)
                ids = {event["data"]["candidate_id"] for event in events}
                return {"candidates": [item for item in active_ledger.get_run(run_id)["candidates"] if item["candidate_id"] in ids]}
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except OperationInProgressError as error:
            raise HTTPException(status_code=409, detail="Generation for this round is already in progress") from error

    @app.post("/runs/{run_id}/generate", status_code=201)
    def generate_candidates(run_id: str, request: GenerationRequest) -> dict[str, Any]:
        def perform_generation() -> dict[str, Any]:
            try:
                run = active_ledger.get_run(run_id)
            except RunNotFoundError as error:
                raise HTTPException(status_code=404, detail="Run not found") from error
            if run["status"] in TERMINAL_RUN_STATUSES:
                raise HTTPException(status_code=409, detail="Run is already terminal")
            spec = RunSpec.model_validate(run["spec"])
            if request.round_index >= spec.iteration_budget:
                raise HTTPException(status_code=409, detail="Generation round exceeds this run's iteration budget")
            if any(item["round_index"] == request.round_index for item in run["candidates"]):
                raise HTTPException(status_code=409, detail="This round already has candidates; refresh the run and use the next round")
            previous = [{key: item.get(key) for key in ("candidate_id", "round_index", "strategy_note", "gate", "evaluations")} for item in run["candidates"]]
            rules = [rule for rule in active_ledger.get_playbook()["rules"] if rule["rule_id"] in spec.playbook_rule_ids]
            try:
                for attempt in range(3):
                    call = generate(active_settings, spec, request.round_index, previous, rules)
                    active_ledger.record_model_call(run_id, call)
                    try:
                        candidates = parse_candidates(call.output)
                        break
                    except GenerationError as error:
                        if attempt == 2:
                            raise
                        previous = previous + [{"generation_retry": attempt + 1, "validation_error": str(error), "requirement": "Return exactly three nonempty, distinct, complete candidate implementations."}]
            except GenerationNotConfigured as error:
                raise HTTPException(status_code=503, detail=str(error)) from error
            except GenerationError as error:
                raise HTTPException(status_code=502, detail=str(error)) from error
            active_ledger.add_candidates(run_id, [CandidateSubmission(**candidate.model_dump(), round_index=request.round_index) for candidate in candidates])
            return active_ledger.get_run(run_id)

        try:
            with active_ledger.operation_lease(run_id, "workflow", 600):
                return perform_generation()
        except OperationInProgressError as error:
            raise HTTPException(status_code=409, detail="Generation for this round is already in progress") from error

    @app.post("/runs/{run_id}/candidates/{candidate_id}/evaluate")
    def evaluate_candidate(run_id: str, candidate_id: str) -> dict[str, Any]:
        try:
            run = active_ledger.get_run(run_id)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        candidate = next(
            (item for item in run["candidates"] if item["candidate_id"] == candidate_id), None
        )
        if candidate is None:
            raise HTTPException(status_code=404, detail="Candidate not found")
        if not candidate.get("gate", {}).get("passed", False):
            raise HTTPException(
                status_code=409,
                detail={
                    "message": "Candidate was rejected by the pre-compile gate",
                    "reasons": candidate.get("gate", {}).get("reasons", []),
                },
            )
        def execute_evaluation() -> dict[str, Any]:
            try:
                started = monotonic()
                result = runner.evaluate(
                    run_id,
                    RunSpec.model_validate(run["spec"]),
                    candidate["code"],
                    candidate_id,
                )
                result["elapsed_seconds"] = monotonic() - started
            except (ColabNotConfiguredError, ModalNotConfiguredError) as error:
                active_ledger.record_candidate_result(
                    run_id,
                    candidate_id,
                    {"status": "not_configured", "reason": str(error), "elapsed_seconds": monotonic() - started},
                )
                raise HTTPException(status_code=503, detail=str(error)) from error
            except (ColabExecutionError, ModalExecutionError) as error:
                active_ledger.record_candidate_result(
                    run_id,
                    candidate_id,
                    {"status": "execution_error", "reason": str(error), "elapsed_seconds": monotonic() - started},
                )
                raise HTTPException(status_code=502, detail=str(error)) from error
            except Exception as error:
                active_ledger.record_candidate_result(
                    run_id,
                    candidate_id,
                    {
                        "status": "execution_error",
                        "reason": f"{type(error).__name__}: GPU execution failed",
                        "elapsed_seconds": monotonic() - started,
                    },
                )
                raise HTTPException(status_code=502, detail="GPU execution failed; see the run ledger for a safe error summary") from error
            active_ledger.record_candidate_result(run_id, candidate_id, result)
            return result

        try:
            duration = max(active_settings.execution_timeout_seconds, active_settings.sandbox_timeout_seconds) * 2 + 240
            with active_ledger.operation_lease(run_id, "workflow", duration):
                # Charge elapsed runner time, including failed attempts and startup overhead.
                # Re-read under the lease so concurrent candidates cannot spend the same budget.
                run = active_ledger.get_run(run_id)
                if run["status"] in TERMINAL_RUN_STATUSES:
                    raise HTTPException(status_code=409, detail="Run is already terminal")
                spent = sum(
                    max(0, float(evaluation.get("elapsed_seconds", 0)))
                    for item in run["candidates"]
                    for evaluation in item.get("evaluations", [])
                    if evaluation.get("status") != "not_configured"
                )
                remaining = int(run["spec"]["gpu_time_budget_seconds"] - spent)
                if remaining < 1:
                    raise HTTPException(status_code=409, detail="Run execution time budget is exhausted")
                bounded = replace(
                    active_settings,
                    execution_timeout_seconds=min(active_settings.execution_timeout_seconds, remaining),
                    sandbox_timeout_seconds=min(active_settings.sandbox_timeout_seconds, remaining),
                )
                if active_settings.execution_backend == "colab_cli":
                    runner = ColabCliT4Runner(bounded)
                elif active_settings.execution_backend == "colab":
                    runner = ColabT4Runner(bounded)
                else:
                    runner = ModalSandboxRunner(bounded)
                return execute_evaluation()
        except OperationInProgressError as error:
            raise HTTPException(status_code=409, detail="Candidate evaluation is already in progress") from error

    @app.post("/runs/{run_id}/approval", status_code=201)
    def approve_run(run_id: str, approval: ApprovalRequest) -> dict[str, Any]:
        try:
            with active_ledger.operation_lease(run_id, "workflow", 30):
                return active_ledger.record_approval(run_id, approval)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        except OperationInProgressError as error:
            raise HTTPException(status_code=409, detail="Run workflow is in progress") from error

    @app.post("/runs/{run_id}/planner-output", status_code=201)
    def record_planner_output(run_id: str, planner_output: PlannerOutput) -> dict[str, Any]:
        try:
            return active_ledger.record_planner_output(run_id, planner_output)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error

    @app.post("/runs/{run_id}/model-calls", status_code=201)
    def record_model_call(run_id: str, model_call: ModelCall) -> dict[str, Any]:
        try:
            return active_ledger.record_model_call(run_id, model_call)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error

    @app.post("/runs/{run_id}/sys1-decisions", status_code=201)
    def record_sys1_decisions(run_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            decisions = payload.get("decisions")
            if not isinstance(decisions, list):
                raise ValueError("decisions must be an array")
            return active_ledger.record_sys1_decisions(run_id, decisions, str(payload.get("model", "agnes-sys1-1.0")))
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except (ValueError, KeyError, TypeError) as error:
            raise HTTPException(status_code=422, detail=str(error)) from error

    @app.post("/runs/{run_id}/finish", status_code=201)
    def finish_run(run_id: str, finish: RunFinish) -> dict[str, Any]:
        try:
            with active_ledger.operation_lease(run_id, "workflow", 30):
                return active_ledger.finish_run(run_id, finish)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
        except OperationInProgressError as error:
            raise HTTPException(status_code=409, detail="Run workflow is in progress") from error

    @app.post("/runs/{run_id}/fail")
    def fail_run(run_id: str, failure: RunFailure) -> dict[str, Any]:
        try:
            with active_ledger.operation_lease(run_id, "workflow", 30):
                return active_ledger.fail_run(run_id, failure)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except OperationInProgressError as error:
            raise HTTPException(status_code=409, detail="Run workflow is in progress") from error

    @app.get("/playbook")
    def get_playbook(include_inactive: bool = True) -> dict[str, Any]:
        return active_ledger.get_playbook(include_inactive=include_inactive)

    @app.post("/playbook/proposals", status_code=201)
    def propose_playbook(proposal: PlaybookProposal) -> dict[str, Any]:
        try:
            return active_ledger.propose_playbook_rules(proposal)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Evidence run not found") from error
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error

    @app.post("/playbook/validate", status_code=201)
    def validate_playbook(validation: PlaybookValidation) -> dict[str, Any]:
        try:
            return active_ledger.validate_playbook_rule(validation)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Validation run not found") from error
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error

    return app


app = create_app()
