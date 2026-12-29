from __future__ import annotations

import threading
import asyncio
import json
from pathlib import Path
from dataclasses import replace
from time import monotonic
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from .progress import EvaluationProgress
from .config import Settings
from .auth import install_auth
from .copilot import install_copilot
from .ledger import Ledger, RunNotFoundError, MANAGED_EVENTS
from .rsi import install_rsi, validation_child
from .overview import summarize
from .generation import GenerationError
from .harness import HarnessError
from .colab_runner import ColabCliT4Runner, ColabExecutionError, ColabNotConfiguredError, ColabT4Runner
from .modal_runner import ModalExecutionError, ModalNotConfiguredError, ModalSandboxRunner
from .models import (
    ApprovalRequest,
    CandidateSubmission,
    GenerationRequest,
    GenerationProgress,
    HarnessClaim,
    ModelCall,
    PlaybookProposal,
    PlaybookValidation,
    PlannerOutput,
    RunFinish,
    RunSpec,
)


def create_app(settings: Settings | None = None, ledger: Ledger | None = None) -> FastAPI:
    active_settings = settings or Settings.from_env()
    active_ledger = ledger
    if active_settings.execution_backend == "colab_cli":
        runner = ColabCliT4Runner(active_settings)
    elif active_settings.execution_backend == "colab":
        runner = ColabT4Runner(active_settings)
    elif active_settings.execution_backend == "modal":
        runner = ModalSandboxRunner(active_settings)
    else:
        raise ValueError("KERNELBENCH_EXECUTION_BACKEND must be 'colab', 'colab_cli', or 'modal'.")
    app = FastAPI(title="KernelBench backend", version="0.1.0")
    app.state.settings = active_settings
    app.state.ledger = active_ledger
    install_auth(app, active_settings)
    database_lock = threading.Lock()

    def resolve_ledger():
        nonlocal active_ledger
        if active_ledger is None:
            with database_lock:
                if active_ledger is None:
                    active_ledger = Ledger(active_settings.database_url)
                    app.state.ledger = active_ledger
        return active_ledger

    app.state.resolve_ledger = resolve_ledger

    @app.middleware("http")
    async def lazy_ledger(request: Request, call_next):
        if request.url.path != "/health":
            await run_in_threadpool(resolve_ledger)
        return await call_next(request)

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

    @app.get("/runs/{run_id}/stream")
    async def stream_run(run_id: str, request: Request):
        await run_in_threadpool(get_run, run_id)

        async def events():
            previous = None
            while not await request.is_disconnected():
                snapshot = await run_in_threadpool(active_ledger.get_run, run_id)
                last = snapshot["events"][-1]["event_id"]
                if last != previous:
                    yield "data: " + json.dumps(snapshot) + "\n\n"
                    previous = last
                else:
                    yield ": heartbeat\n\n"
                await asyncio.sleep(0.2)

        return StreamingResponse(events(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    @app.post("/runs/{run_id}/generation-progress", status_code=201)
    def generation_progress(run_id: str, payload: GenerationProgress, request: Request):
        workflow = getattr(request.state, "workflow", {})
        if not workflow or workflow.get("ranking_only"):
            raise HTTPException(403, "A matching Harness workflow credential is required")
        if workflow.get("generation_id") != payload.generation_id:
            raise HTTPException(403, "Generation credential does not match this attempt")
        guard_copilot_run(run_id, request)
        try:
            return active_ledger.record_generation_progress(run_id, payload)
        except RunNotFoundError as error:
            raise HTTPException(404, "Run not found") from error
        except ValueError as error:
            raise HTTPException(409, str(error)) from error

    @app.post("/runs/{run_id}/candidates", status_code=201)
    def submit_candidate(run_id: str, submission: CandidateSubmission, request: Request) -> dict[str, Any]:
        guard_copilot_run(run_id, request)
        try:
            event = active_ledger.add_candidate(run_id, submission)
            candidate_id = event["data"]["candidate_id"]
            return next(item for item in active_ledger.get_run(run_id)["candidates"] if item["candidate_id"] == candidate_id)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error

    @app.post("/runs/{run_id}/generate", status_code=201)
    def generate_candidates_route(run_id: str, payload: GenerationRequest, request: Request) -> dict[str, Any]:
        guard_copilot_run(run_id, request)
        return generate_candidates(run_id, payload)

    def guard_copilot_run(run_id: str, request: Request):
        events = active_ledger.events(run_id)
        if any(e["event_type"] in MANAGED_EVENTS for e in events):
            workflow = getattr(request.state, "workflow", {})
            target = workflow.get("run_id")
            is_validation = any(e["event_type"] == "rsi.validation_run" for e in events)
            if target != run_id and not (is_validation and (target == "*" or (
                target and validation_child(active_ledger, target, run_id)
            ))):
                raise HTTPException(409, "Copilot runs execute only through their run-scoped Harness workflow.")
            return True
        return False

    @app.post("/runs/{run_id}/harness/claim")
    def claim_harness_run(run_id: str, payload: HarnessClaim, request: Request):
        if not guard_copilot_run(run_id, request):
            raise HTTPException(409, "Only a confirmed copilot run can be claimed")
        pinned_gpu = active_settings.modal_gpu if active_settings.execution_backend == "modal" else "T4"
        confirmed = next(e["data"] for e in active_ledger.events(run_id) if e["event_type"] in MANAGED_EVENTS)
        if confirmed["gpu"] != pinned_gpu:
            raise HTTPException(409, "Pinned GPU changed; create and confirm a new plan")
        try:
            return active_ledger.claim_harness_run(run_id, payload.session_id)
        except ValueError as error:
            raise HTTPException(409, detail=str(error)) from error

    def generate_candidates(run_id: str, request: GenerationRequest) -> dict[str, Any]:
        try:
            active_ledger.require_run(run_id)
            app.state.harness_runner.check_ready()
            generation_id = active_ledger.begin_generation(run_id, request.round_index)
        except RunNotFoundError as error:
            raise HTTPException(404, "Run not found") from error
        except HarnessError as error:
            raise HTTPException(503, str(error)) from error
        except ValueError as error:
            raise HTTPException(409, str(error)) from error
        try:
            token = app.state.issue_workflow_token(run_id, generation_id=generation_id)
            app.state.harness_runner.generate(run_id, generation_id, request.round_index, token)
            active_ledger.complete_generation(run_id, generation_id)
        except Exception as error:
            reason = str(error) if isinstance(error, (HarnessError, GenerationError, ValueError)) else "Harness generation stopped unexpectedly; inspect the run ledger before retrying."
            active_ledger.fail_generation(run_id, generation_id, reason)
            raise HTTPException(502, reason) from error
        return active_ledger.get_run(run_id)

    @app.post("/runs/{run_id}/generation/{generation_id}/model-calls", status_code=201)
    def record_generation_call(run_id: str, generation_id: str, payload: ModelCall, request: Request):
        workflow = getattr(request.state, "workflow", {})
        if workflow.get("run_id") != run_id or workflow.get("generation_id") != generation_id:
            raise HTTPException(403, "A matching Harness generation credential is required")
        try:
            return active_ledger.record_generation_call(run_id, generation_id, payload)
        except ValueError as error:
            raise HTTPException(409, str(error)) from error

    @app.post("/runs/{run_id}/candidates/{candidate_id}/evaluate")
    def evaluate_candidate_route(run_id: str, candidate_id: str, request: Request) -> dict[str, Any]:
        managed = guard_copilot_run(run_id, request)
        return evaluate_candidate(run_id, candidate_id, managed=managed,
                                  rank_manual=not bool(getattr(request.state, "workflow", None)))

    def evaluate_candidate(run_id: str, candidate_id: str, managed: bool = False, rank_manual: bool = True) -> dict[str, Any]:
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
        timeout = None
        if managed:
            try:
                timeout = active_ledger.reserve_copilot_evaluation(run_id, candidate_id)
            except ValueError as error:
                raise HTTPException(409, detail=str(error)) from error
        progress = EvaluationProgress(active_ledger, run_id, candidate_id)
        try:
            started = monotonic()
            active_runner = runner if timeout is None else type(runner)(replace(
                active_settings, execution_timeout_seconds=timeout, sandbox_timeout_seconds=timeout))
            result = active_runner.evaluate(
                run_id,
                RunSpec.model_validate(run["spec"]),
                candidate["code"],
                candidate_id,
                **({"progress": progress.emit} if isinstance(active_runner, ModalSandboxRunner) else {}),
            )
            result["elapsed_seconds"] = monotonic() - started
        except (ColabNotConfiguredError, ModalNotConfiguredError) as error:
            progress.finish(failed=True)
            active_ledger.record_candidate_result(
                run_id,
                candidate_id,
                {"status": "not_configured", "reason": str(error), "elapsed_seconds": monotonic() - started},
            )
            raise HTTPException(status_code=503, detail=str(error)) from error
        except (ColabExecutionError, ModalExecutionError) as error:
            progress.finish(failed=True)
            active_ledger.record_candidate_result(
                run_id,
                candidate_id,
                {"status": "execution_error", "reason": str(error), "elapsed_seconds": monotonic() - started},
            )
            raise HTTPException(status_code=502, detail=str(error)) from error
        except Exception as error:
            progress.finish(failed=True)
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
        progress.finish(failed=result.get("status") != "passed")
        active_ledger.record_candidate_result(run_id, candidate_id, result)
        # The full Harness loop ranks its own batches. Manual evaluation gets a
        # separate ranking-only runtime with no candidate or approval permissions.
        if rank_manual and not managed and active_settings.sys1_enabled:
            verified = active_ledger.ranking_candidates(run_id)
            if verified:
                try:
                    token = app.state.issue_workflow_token(run_id, ranking_only=True)
                    app.state.harness_runner.rank(run_id, token)
                    if any(not item.get("sys1") for item in active_ledger.ranking_candidates(run_id)):
                        active_ledger.record_ranking_fallback(run_id)
                except Exception:
                    active_ledger.record_ranking_fallback(run_id)
        return result

    @app.post("/runs/{run_id}/approval", status_code=201)
    def approve_run(run_id: str, approval: ApprovalRequest, request: Request) -> dict[str, Any]:
        reviewer = app.state.require_human(request)
        try:
            return active_ledger.record_approval(run_id, approval.model_copy(update={"reviewer": reviewer["email"]}))
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error

    @app.post("/runs/{run_id}/planner-output", status_code=201)
    def record_planner_output(run_id: str, planner_output: PlannerOutput, request: Request) -> dict[str, Any]:
        guard_copilot_run(run_id, request)
        try:
            return active_ledger.record_planner_output(run_id, planner_output)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error

    @app.post("/runs/{run_id}/model-calls", status_code=201)
    def record_model_call(run_id: str, model_call: ModelCall, request: Request) -> dict[str, Any]:
        if getattr(request.state, "workflow", {}).get("ranking_only") and model_call.role != "sys1":
            raise HTTPException(403, "Ranking credentials may record only Sys1 calls")
        guard_copilot_run(run_id, request)
        try:
            return active_ledger.record_model_call(run_id, model_call)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error

    @app.post("/runs/{run_id}/sys1-decisions", status_code=201)
    def record_sys1_decisions(run_id: str, payload: dict[str, Any], request: Request) -> dict[str, Any]:
        guard_copilot_run(run_id, request)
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
    def finish_run(run_id: str, finish: RunFinish, request: Request) -> dict[str, Any]:
        managed = guard_copilot_run(run_id, request)
        try:
            if managed:
                active_ledger._require_active_harness(active_ledger.events(run_id))
            return active_ledger.finish_run(run_id, finish)
        except RunNotFoundError as error:
            raise HTTPException(status_code=404, detail="Run not found") from error
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error

    @app.get("/playbook")
    def get_playbook(include_inactive: bool = True) -> dict[str, Any]:
        return active_ledger.get_playbook(include_inactive=include_inactive)

    @app.post("/playbook/proposals", status_code=201)
    def propose_playbook(proposal: PlaybookProposal, request: Request) -> dict[str, Any]:
        workflow = getattr(request.state, "workflow", {})
        target = workflow.get("run_id", "*")
        if target != "*" and set(proposal.evidence_run_ids) != {target}:
            raise HTTPException(403, "Run-scoped proposals may use only their own Dev evidence")
        try:
            if target != "*" and not any(e["event_type"] == "run.finished" for e in active_ledger.events(target)):
                raise ValueError("Finish the Dev run before proposing rules")
            return {**active_ledger.propose_playbook_rules(proposal),
                    "validation_rule_limit": max(0, min(10, active_settings.rsi_max_rules_per_run))}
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

    class LazyLedger:
        def __getattr__(self, name):
            return getattr(resolve_ledger(), name)

    extension_ledger = LazyLedger()
    install_rsi(app, extension_ledger, active_settings)
    install_copilot(app, active_settings, extension_ledger)
    return app


app = create_app()
