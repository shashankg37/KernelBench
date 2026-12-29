from __future__ import annotations

import json
import math
import statistics
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from .gate import check_candidate
from .generation_progress import project_generation_streams
from .database import connect, initialize_schema
from .models import (
    ApprovalRequest,
    CandidateSubmission,
    GenerationProgress,
    ModelCall,
    PlaybookProposal,
    PlaybookValidation,
    PlannerOutput,
    RunCreated,
    RunFinish,
    RunSpec,
)

MANAGED_EVENTS = {"copilot.confirmed", "rsi.validation_run"}


class RunNotFoundError(LookupError):
    pass


class Ledger:
    """Append-only event ledger. All read models are derived from its event stream."""

    def __init__(self, database_url: str):
        self.database_url = database_url
        initialize_schema(database_url)

    def _connect(self):
        return connect(self.database_url)

    @staticmethod
    def _lock_run(db, run_id: str) -> None:
        db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", ("run:" + run_id,))

    def append(self, run_id: str, event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as db:
            return self._append_in_transaction(db, run_id, event_type, payload)

    def _append_in_transaction(self, db, run_id, event_type, payload):
        created_at = datetime.now(timezone.utc).isoformat()
        row = db.execute(
            "INSERT INTO events(run_id, event_type, created_at, payload_json) VALUES (%s, %s, %s, %s) RETURNING event_id",
            (run_id, event_type, created_at, json.dumps(payload, separators=(",", ":"))),
        ).fetchone()
        event_id = row["event_id"]
        return {
            "event_id": event_id,
            "run_id": run_id,
            "event_type": event_type,
            "created_at": created_at,
            "data": payload,
        }

    def create_run(self, spec: RunSpec) -> dict[str, Any]:
        created = RunCreated(spec=spec)
        self.append(created.run_id, "run.created", created.model_dump(mode="json"))
        return self.get_run(created.run_id)

    def add_candidate(self, run_id: str, submission: CandidateSubmission) -> dict[str, Any]:
        self.require_run(run_id)
        candidate_id = f"{run_id}-candidate-{uuid4().hex[:8]}"
        gate = check_candidate(submission.code)
        with self._connect() as db:
            self._lock_run(db, run_id)
            events = self._transaction_events(db, run_id)
            if self._active_generation(events):
                raise ValueError("Harness generation is in progress; refresh the run before submitting candidates")
            if any(e["event_type"] in MANAGED_EVENTS for e in events):
                self._require_active_harness(events)
                spec = events[0]["data"]["spec"]
                if submission.round_index >= spec["iteration_budget"]:
                    raise ValueError("Candidate round exceeds the confirmed plan")
                count = sum(e["event_type"] == "candidate.submitted" and e["data"]["round_index"] == submission.round_index for e in events)
                if count >= 3:
                    raise ValueError("The confirmed round already has three candidates")
            submitted = self._append_in_transaction(db, run_id, "candidate.submitted", {"candidate_id": candidate_id, **submission.model_dump()})
            self._append_in_transaction(db, run_id, "gate.decided", {"candidate_id": candidate_id, "gate": "ast-rules", "passed": gate.passed, "reasons": list(gate.reasons)})
        return submitted

    @staticmethod
    def _active_generation(events):
        starts = [e["data"] for e in events if e["event_type"] == "generation.started"]
        stopped = {e["data"]["generation_id"] for e in events
                   if e["event_type"] in {"generation.completed", "generation.failed"}}
        return next((s for s in starts if s["generation_id"] not in stopped), None)

    def begin_generation(self, run_id: str, round_index: int) -> str:
        self.require_run(run_id)
        with self._connect() as db:
            self._lock_run(db, run_id)
            events = self._transaction_events(db, run_id)
            if any(e["event_type"] in MANAGED_EVENTS for e in events):
                raise ValueError("Copilot runs execute only through their run-scoped Harness workflow.")
            if self._active_generation(events):
                raise ValueError("Harness generation is already in progress for this run")
            if round_index >= events[0]["data"]["spec"]["iteration_budget"]:
                raise ValueError("Generation round exceeds this run's iteration budget")
            if any(e["event_type"] == "candidate.submitted" and e["data"]["round_index"] == round_index for e in events):
                raise ValueError("This round already has candidates; refresh the run and use the next round")
            generation_id = uuid4().hex
            self._append_in_transaction(db, run_id, "generation.started", {
                "generation_id": generation_id, "round_index": round_index,
                "executor": "kernelbench.optimization@0.1.0"})
            return generation_id

    def record_generation_call(self, run_id: str, generation_id: str, call: ModelCall):
        with self._connect() as db:
            self._lock_run(db, run_id)
            active = self._active_generation(self._transaction_events(db, run_id))
            if not active or active["generation_id"] != generation_id:
                raise ValueError("This Harness generation is no longer active")
            if call.role != "generator" or call.model != "agnes-3.0-flash":
                raise ValueError("Manual generation requires an Agnes 3.0 Flash generator call")
            return self._append_in_transaction(db, run_id, "model.call", {
                **call.model_dump(), "generation_id": generation_id})

    def record_generation_progress(self, run_id: str, progress: GenerationProgress):
        self.require_run(run_id)
        with self._connect() as db:
            self._lock_run(db, run_id)
            events = self._transaction_events(db, run_id)
            if progress.generation_id:
                active = self._active_generation(events)
                if not active or active["generation_id"] != progress.generation_id or active["round_index"] != progress.round_index:
                    raise ValueError("This Harness generation is no longer active")
            elif not any(e["event_type"] in MANAGED_EVENTS for e in events):
                raise ValueError("A managed Harness run is required")
            if any(e["event_type"] in {"run.finished", "run.failed", "copilot.completed"} for e in events):
                raise ValueError("This run has finished")
            spec = events[0]["data"]["spec"]
            if progress.round_index >= spec["iteration_budget"]:
                raise ValueError("Iteration budget used")
            history = [e["data"] for e in events if e["event_type"] == "generation.progress"
                       and e["data"]["attempt_id"] == progress.attempt_id]
            payload = progress.model_dump()
            if history:
                last = history[-1]
                if payload == last:
                    return {"accepted": True}
                if (last["state"] != "running" or progress.sequence != last["sequence"] + 1
                        or progress.round_index != last["round_index"] or progress.generation_id != last.get("generation_id")):
                    raise ValueError("Generation progress is stale or out of order")
            elif progress.sequence != 0 or progress.state != "running":
                raise ValueError("Generation progress must start at sequence zero")
            latest = next((s for s in project_generation_streams(events) if s["round_index"] == progress.round_index), None)
            if history and latest and latest["attempt_id"] != progress.attempt_id:
                raise ValueError("Generation attempt has been superseded")
            if sum(len(p["delta"]) for p in history) + len(progress.delta) > 200000:
                raise ValueError("Generation preview exceeded the supported size")
            self._append_in_transaction(db, run_id, "generation.progress", payload)
            return {"accepted": True}

    def complete_generation(self, run_id: str, generation_id: str):
        from .generation import GenerationError, parse_candidates
        with self._connect() as db:
            self._lock_run(db, run_id)
            events = self._transaction_events(db, run_id)
            active = self._active_generation(events)
            if not active or active["generation_id"] != generation_id:
                raise ValueError("This Harness generation is no longer active")
            calls = [e["data"] for e in events if e["event_type"] == "model.call"
                     and e["data"].get("generation_id") == generation_id]
            if not calls:
                raise GenerationError("Harness exited without a recorded generation batch")
            candidates = parse_candidates(calls[-1]["output"])
            for candidate in candidates:
                submission = CandidateSubmission(**candidate.model_dump(), round_index=active["round_index"])
                candidate_id = f"{run_id}-candidate-{uuid4().hex[:8]}"
                gate = check_candidate(submission.code)
                self._append_in_transaction(db, run_id, "candidate.submitted", {"candidate_id": candidate_id, **submission.model_dump()})
                self._append_in_transaction(db, run_id, "gate.decided", {"candidate_id": candidate_id,
                    "gate": "ast-rules", "passed": gate.passed, "reasons": list(gate.reasons)})
            self._append_in_transaction(db, run_id, "generation.completed", active)

    def fail_generation(self, run_id: str, generation_id: str, reason: str):
        with self._connect() as db:
            self._lock_run(db, run_id)
            active = self._active_generation(self._transaction_events(db, run_id))
            if active and active["generation_id"] == generation_id:
                self._append_in_transaction(db, run_id, "generation.failed", {**active, "reason": reason})

    @staticmethod
    def _transaction_events(db, run_id):
        rows = db.execute("SELECT * FROM events WHERE run_id = %s ORDER BY event_id", (run_id,)).fetchall()
        return [{"event_type": row["event_type"], "data": json.loads(row["payload_json"])} for row in rows]

    @staticmethod
    def _require_active_harness(events):
        if not any(e["event_type"] == "harness.claimed" for e in events):
            raise ValueError("Harness must claim the confirmed run before executing it")
        if any(e["event_type"] in {"run.finished", "run.failed", "copilot.completed"} for e in events):
            raise ValueError("This workflow has already stopped")

    def claim_harness_run(self, run_id: str, session_id: str):
        self.require_run(run_id)
        with self._connect() as db:
            self._lock_run(db, run_id)
            events = self._transaction_events(db, run_id)
            if not any(e["event_type"] in MANAGED_EVENTS for e in events):
                raise ValueError("Only confirmed workflow runs can be claimed")
            if any(e["event_type"] in {"harness.claimed", "run.finished", "run.failed", "copilot.completed"} for e in events):
                raise ValueError("Run already claimed or stopped; inspect its ledger instead of replaying it")
            return self._append_in_transaction(db, run_id, "harness.claimed", {"session_id": session_id, "workflow": "kernelbench.optimization"})

    def reserve_copilot_evaluation(self, run_id: str, candidate_id: str) -> int:
        with self._connect() as db:
            self._lock_run(db, run_id)
            events = self._transaction_events(db, run_id)
            self._require_active_harness(events)
            spec = events[0]["data"]["spec"]
            allocation = spec["gpu_time_budget_seconds"] // (spec["iteration_budget"] * 3)
            reservations = [e["data"] for e in events if e["event_type"] == "harness.gpu_reserved"]
            if any(e["candidate_id"] == candidate_id for e in reservations):
                raise ValueError("Candidate evaluation was already reserved; inspect its recorded outcome")
            if allocation < 1 or sum(e["seconds"] for e in reservations) + allocation > spec["gpu_time_budget_seconds"]:
                raise ValueError("Confirmed GPU allocation is exhausted")
            self._append_in_transaction(db, run_id, "harness.gpu_reserved", {"candidate_id": candidate_id, "seconds": allocation})
            return allocation

    def ranking_candidates(self, run_id: str) -> list[dict[str, Any]]:
        run = self.get_run(run_id)
        shapes = [case["shape"] for case in run["spec"]["shapes"]]
        eligible = []
        for candidate in run["candidates"]:
            latest = (candidate.get("evaluations") or [{}])[-1]
            results = latest.get("results", [])
            if (candidate.get("gate", {}).get("passed") and latest.get("status") == "passed"
                    and [item.get("shape") for item in results] == shapes
                    and all(item.get("passed") is True
                            and type(item.get("speedup")) in {int, float}
                            and math.isfinite(item["speedup"]) and item["speedup"] > 0 for item in results)):
                eligible.append(candidate)
        return eligible

    def record_ranking_fallback(self, run_id: str):
        candidates = sorted(self.ranking_candidates(run_id), key=lambda candidate: statistics.median(
            item["speedup"] for item in candidate["evaluations"][-1]["results"]), reverse=True)
        if candidates:
            return self.record_sys1_decisions(run_id, [{
                "candidate_id": candidate["candidate_id"], "risk_score": 0,
                "rank_score": (len(candidates) - index) / len(candidates), "action": "compile",
                "reason": "Sys1 unavailable; ordered by deterministic GPU-measured median speedup.",
            } for index, candidate in enumerate(candidates)], "rule-fallback")

    def record_sys1_decisions(self, run_id: str, decisions: list[dict[str, Any]], model: str = "agnes-sys1-1.0") -> dict[str, Any]:
        """Record post-verification Sys1 ranking for candidates that passed correctness."""
        run = self.get_run(run_id)
        candidates = {item["candidate_id"]: item for item in run["candidates"]}
        eligible_ids = {candidate["candidate_id"] for candidate in self.ranking_candidates(run_id)}
        seen: set[str] = set()
        normalized = []
        for decision in decisions:
            candidate_id = str(decision.get("candidate_id", ""))
            if candidate_id not in candidates or candidate_id in seen:
                raise ValueError("Sys1 decisions must uniquely reference candidates in this run")
            seen.add(candidate_id)
            candidate = candidates[candidate_id]
            if not candidate.get("gate", {}).get("passed"):
                raise ValueError("Sys1 may rank only candidates that passed the deterministic pre-compile gate")
            evaluations = candidate.get("evaluations", [])
            if not evaluations or evaluations[-1].get("status") != "passed":
                raise ValueError("Sys1 may rank only candidates that passed deterministic GPU verification")
            if candidate_id not in eligible_ids:
                raise ValueError("Sys1 requires complete passing per-shape benchmark evidence")
            risk = float(decision["risk_score"])
            rank = float(decision["rank_score"])
            if not math.isfinite(risk) or not math.isfinite(rank):
                raise ValueError("Sys1 scores must be finite")
            if not 0 <= risk <= 1 or not 0 <= rank <= 1:
                raise ValueError("Sys1 scores must be between 0 and 1")
            requested_action = str(decision.get("action", "compile"))
            normalized.append({
                "candidate_id": candidate_id,
                "risk_score": risk,
                "rank_score": rank,
                "action": requested_action if requested_action in {"debug", "refine", "discard", "compile"} else "compile",
                "reason": str(decision.get("reason", ""))[:2000],
                "verification_passed": True,
            })
        if not seen:
            raise ValueError("Sys1 decisions must include at least one GPU-verified candidate")
        if model not in {"agnes-sys1-1.0", "rule-fallback"}:
            raise ValueError("model must be agnes-sys1-1.0 or rule-fallback")
        return self.append(run_id, "sys1.ranked", {"model": model, "decisions": normalized})

    def record_candidate_result(self, run_id: str, candidate_id: str, result: dict[str, Any]) -> dict[str, Any]:
        self.require_run(run_id)
        candidate_ids = {
            event["data"]["candidate_id"]
            for event in self.events(run_id)
            if event["event_type"] == "candidate.submitted"
        }
        if candidate_id not in candidate_ids:
            raise ValueError("candidate_id does not belong to this run")
        return self.append(run_id, "candidate.evaluated", {"candidate_id": candidate_id, **result})

    def record_planner_output(self, run_id: str, planner_output: PlannerOutput) -> dict[str, Any]:
        self.require_run(run_id)
        return self.append(run_id, "planner.output", planner_output.model_dump())

    def record_model_call(self, run_id: str, model_call: ModelCall) -> dict[str, Any]:
        self.require_run(run_id)
        return self.append(run_id, "model.call", model_call.model_dump())

    def finish_run(self, run_id: str, finish: RunFinish) -> dict[str, Any]:
        self.require_run(run_id)
        if finish.best_candidate_id:
            candidate = next(
                (item for item in self.get_run(run_id)["candidates"] if item["candidate_id"] == finish.best_candidate_id),
                None,
            )
            if candidate is None:
                raise ValueError("best_candidate_id does not belong to this run")
            if not candidate.get("gate", {}).get("passed"):
                raise ValueError("best_candidate_id must pass the pre-compile gate")
            evaluations = candidate.get("evaluations", [])
            if not evaluations or evaluations[-1].get("status") != "passed":
                raise ValueError("best_candidate_id must pass verification")
            speedups = [
                item.get("speedup")
                for item in evaluations[-1].get("results", [])
                if isinstance(item.get("speedup"), (int, float))
            ]
            if not speedups or statistics.median(speedups) <= 1.0:
                raise ValueError("best_candidate_id must be faster than the baseline")
        return self.append(run_id, "run.finished", finish.model_dump())

    def get_playbook(self, include_inactive: bool = True) -> dict[str, Any]:
        with self._connect() as db:
            rows = db.execute("SELECT * FROM playbook_events ORDER BY event_id").fetchall()
        events = [
            {
                "event_id": row["event_id"],
                "rule_id": row["rule_id"],
                "version": row["version"],
                "event_type": row["event_type"],
                "created_at": row["created_at"],
                "data": json.loads(row["payload_json"]),
            }
            for row in rows
        ]
        rules: dict[str, dict[str, Any]] = {}
        for event in events:
            if event["event_type"] == "rule.proposed":
                rules[event["rule_id"]] = {**event["data"], "rule_id": event["rule_id"], "version": event["version"], "status": "candidate"}
            elif event["event_type"] == "rule.validation":
                rule = rules.get(event["rule_id"])
                if rule:
                    rule["validation"] = event["data"]
            elif event["event_type"] == "rule.status":
                rule = rules.get(event["rule_id"])
                if rule:
                    rule["status"] = event["data"]["status"]
        visible = [rule for rule in rules.values() if include_inactive or rule["status"] == "active"]
        return {"rules": visible, "events": events}

    def propose_playbook_rules(self, proposal: PlaybookProposal) -> dict[str, Any]:
        evidence = {}
        for run_id in set(proposal.evidence_run_ids):
            run = self.get_run(run_id)
            if run["spec"]["split"] != "dev":
                raise ValueError(f"Playbook rules may use Dev evidence only; {run_id} is not a Dev run")
            evidence[run_id] = run
        rule_records = []
        for draft in proposal.rules:
            rule_id = f"pb-{uuid4().hex[:8]}"
            payload = {
                "pattern": draft.pattern,
                "applies_when": draft.applies_when,
                "evidence_run_ids": sorted(evidence),
                "measured_gain": None,
            }
            rule_records.append(
                self._append_playbook(rule_id, 1, "rule.proposed", payload)
            )
        return {"created": rule_records, "playbook": self.get_playbook()}

    def _append_playbook(self, rule_id: str, version: int, event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
        with self._connect() as db:
            return self._append_playbook_in_transaction(db, rule_id, version, event_type, payload)

    @staticmethod
    def _append_playbook_in_transaction(db, rule_id, version, event_type, payload):
        created_at = datetime.now(timezone.utc).isoformat()
        row = db.execute(
            "INSERT INTO playbook_events(rule_id, version, event_type, created_at, payload_json) VALUES (%s, %s, %s, %s, %s) RETURNING event_id",
            (rule_id, version, event_type, created_at, json.dumps(payload, separators=(",", ":"))),
        ).fetchone()
        event_id = row["event_id"]
        return {"event_id": event_id, "rule_id": rule_id, "version": version, "event_type": event_type, "created_at": created_at, "data": payload}

    def validate_playbook_rule(self, validation: PlaybookValidation, *, _db=None) -> dict[str, Any]:
        if _db is None:
            with self._connect() as db:
                return self.validate_playbook_rule(validation, _db=db)
        _db.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", ("rule:" + validation.rule_id,))
        playbook = self.get_playbook()
        rule = next((item for item in playbook["rules"] if item["rule_id"] == validation.rule_id), None)
        if rule is None or rule["status"] != "candidate":
            raise ValueError("Only a candidate Playbook rule can be validated")

        comparisons = []
        seen_operators: set[str] = set()
        seen_run_ids: set[str] = set()
        for pair in validation.pairs:
            if pair.control_run_id == pair.playbook_run_id or pair.control_run_id in seen_run_ids or pair.playbook_run_id in seen_run_ids:
                raise ValueError("Each validation run must be unique")
            seen_run_ids.update({pair.control_run_id, pair.playbook_run_id})
            control = self.get_run(pair.control_run_id)
            enabled = self.get_run(pair.playbook_run_id)
            control_spec, enabled_spec = control["spec"], enabled["spec"]
            if control_spec["split"] != "held_out" or enabled_spec["split"] != "held_out":
                raise ValueError("Playbook validation requires held-out runs only")
            if control_spec["operator_id"] != enabled_spec["operator_id"]:
                raise ValueError("Paired runs must use the same held-out operator")
            if control_spec["playbook_rule_ids"] or enabled_spec["playbook_rule_ids"] != [validation.rule_id]:
                raise ValueError("Control runs must have no rules; enabled runs must contain only the rule under test")
            for run in (control, enabled):
                if not any(e["event_type"] == "run.finished" for e in run["events"]) or any(
                    e["event_type"] == "run.failed" for e in run["events"]
                ):
                    raise ValueError("Validation requires completed runs without infrastructure failures")
                if any(e["event_type"] == "candidate.evaluated" and e["data"].get("status") in {
                    "not_configured", "execution_error"
                } for e in run["events"]):
                    raise ValueError("Infrastructure failures cannot be used as validation evidence")
            comparable_fields = (
                "reference_code",
                "reference_entrypoint",
                "candidate_entrypoint",
                "shapes",
                "dtype",
                "rtol",
                "atol",
                "iteration_budget",
                "gpu_time_budget_seconds",
                "warmup_ms",
                "benchmark_repetitions",
                "model_roles",
                "model_routes",
            )
            if any(control_spec[field] != enabled_spec[field] for field in comparable_fields):
                raise ValueError("Paired runs must use identical shapes, dtype, tolerance, and model roles")
            operator_id = control_spec["operator_id"]
            if operator_id in seen_operators:
                raise ValueError("Use distinct held-out operators for validation pairs")
            seen_operators.add(operator_id)
            control_speedup, control_iterations, control_shapes = self._run_metrics(control)
            enabled_speedup, enabled_iterations, enabled_shapes = self._run_metrics(enabled)
            if control_speedup <= 0:
                raise ValueError("Validation requires a verified, timed control candidate for each operator")
            comparisons.append(
                {
                    "operator_id": operator_id,
                    "control_run_id": pair.control_run_id,
                    "playbook_run_id": pair.playbook_run_id,
                    "control_median_speedup": control_speedup,
                    "playbook_median_speedup": enabled_speedup,
                    "control_iterations_to_first_correct": control_iterations,
                    "playbook_iterations_to_first_correct": enabled_iterations,
                    "control_shape_speedups": control_shapes,
                    "playbook_shape_speedups": enabled_shapes,
                }
            )
        gains = [item["playbook_median_speedup"] - item["control_median_speedup"] for item in comparisons]
        shape_regression = any(
            any(item["playbook_shape_speedups"].get(shape, 0) < speedup for shape, speedup in item["control_shape_speedups"].items())
            for item in comparisons
        )
        iteration_regression = any(
            item["control_iterations_to_first_correct"] is not None
            and (
                item["playbook_iterations_to_first_correct"] is None
                or item["playbook_iterations_to_first_correct"] > item["control_iterations_to_first_correct"]
            )
            for item in comparisons
        )
        improved = (
            all(gain >= 0 for gain in gains)
            and any(gain > 0 for gain in gains)
            and not iteration_regression
            and not shape_regression
        )
        result = {
            "comparisons": comparisons,
            "median_speedup_gain": statistics.median(gains),
            "promoted": improved,
            "reason": "improved without held-out regressions" if improved else "no consistent held-out gain or an iteration regression",
        }
        version = rule["version"]
        self._append_playbook_in_transaction(_db, validation.rule_id, version, "rule.validation", result)
        self._append_playbook_in_transaction(_db, validation.rule_id, version, "rule.status",
                                             {"status": "active" if improved else "reverted"})
        return {"rule_id": validation.rule_id, **result}

    @staticmethod
    def _run_metrics(run: dict[str, Any]) -> tuple[float, int | None, dict[str, float]]:
        first_correct: int | None = None
        best: tuple[float, int, dict[str, float]] | None = None
        for index, candidate in enumerate(run["candidates"], start=1):
            evaluations = candidate.get("evaluations", [])
            if not candidate.get("gate", {}).get("passed") or not evaluations or evaluations[-1].get("status") != "passed":
                continue
            results = evaluations[-1].get("results", [])
            cases = run["spec"]["shapes"]
            if len(results) != len(cases) or any(
                result.get("shape") != case["shape"] or result.get("seed", 0) != case.get("seed", 0)
                or result.get("passed") is not True
                or type(result.get("speedup")) not in {int, float}
                or not math.isfinite(result["speedup"]) or result["speedup"] <= 0
                for result, case in zip(results, cases)
            ):
                raise ValueError("Passed validation evidence must cover every shape and seed with finite positive timings")
            speedups = [
                result.get("speedup")
                for result in evaluations[-1].get("results", [])
                if isinstance(result.get("speedup"), (int, float))
            ]
            if speedups:
                correct_round = int(candidate.get("round_index", index - 1)) + 1
                first_correct = correct_round if first_correct is None else min(first_correct, correct_round)
                by_shape = {
                    json.dumps(result.get("shape", []), separators=(",", ":")) + f"@{result.get('seed', 0)}": float(result["speedup"])
                    for result in evaluations[-1].get("results", [])
                    if isinstance(result.get("speedup"), (int, float))
                }
                candidate_metrics = (statistics.median(speedups), index, by_shape)
                if best is None or candidate_metrics[0] > best[0]:
                    best = candidate_metrics
        if best is None:
            return (0.0, first_correct, {})
        return (best[0], first_correct, best[2])

    def record_approval(self, run_id: str, approval: ApprovalRequest) -> dict[str, Any]:
        self.require_run(run_id)
        if approval.decision.value == "approve" and not approval.candidate_id:
            raise ValueError("candidate_id is required when approving a kernel")
        if approval.candidate_id:
            candidates = {
                event["data"]["candidate_id"]: event["data"]
                for event in self.events(run_id)
                if event["event_type"] == "candidate.submitted"
            }
            if approval.candidate_id not in candidates:
                raise ValueError("candidate_id does not belong to this run")
            if approval.decision.value == "approve":
                gate_results = [
                    event["data"]
                    for event in self.events(run_id)
                    if event["event_type"] == "gate.decided"
                    and event["data"]["candidate_id"] == approval.candidate_id
                ]
                if not gate_results or not gate_results[-1]["passed"]:
                    raise ValueError("Only a candidate that passes the pre-compile gate can be approved")
                evaluations = [
                    event["data"]
                    for event in self.events(run_id)
                    if event["event_type"] == "candidate.evaluated"
                    and event["data"]["candidate_id"] == approval.candidate_id
                ]
                if not evaluations or evaluations[-1].get("status") != "passed":
                    raise ValueError("Only a candidate that passed verification can be approved")
                shape_speedups = [
                    item.get("speedup", 0)
                    for item in evaluations[-1].get("results", [])
                    if isinstance(item.get("speedup"), (int, float))
                ]
                if not shape_speedups or statistics.median(shape_speedups) <= 1.0:
                    raise ValueError("Only a verified candidate faster than the baseline can be approved")
        return self.append(run_id, "approval.recorded", approval.model_dump(mode="json"))

    def require_run(self, run_id: str) -> None:
        events = self.events(run_id)
        if not events or events[0]["event_type"] != "run.created":
            raise RunNotFoundError(run_id)

    def events(self, run_id: str | None = None) -> list[dict[str, Any]]:
        with self._connect() as db:
            if run_id is None:
                rows = db.execute("SELECT * FROM events ORDER BY event_id").fetchall()
            else:
                rows = db.execute(
                    "SELECT * FROM events WHERE run_id = %s ORDER BY event_id", (run_id,)
                ).fetchall()
        return [
            {
                "event_id": row["event_id"],
                "run_id": row["run_id"],
                "event_type": row["event_type"],
                "created_at": row["created_at"],
                "data": json.loads(row["payload_json"]),
            }
            for row in rows
        ]

    def get_run(self, run_id: str) -> dict[str, Any]:
        events = self.events(run_id)
        if not events or events[0]["event_type"] != "run.created":
            raise RunNotFoundError(run_id)
        return self._project_run(run_id, events)

    def list_runs(self) -> list[dict[str, Any]]:
        grouped: dict[str, list[dict[str, Any]]] = {}
        for event in self.events():
            grouped.setdefault(event["run_id"], []).append(event)
        return [self._project_run(run_id, events) for run_id, events in grouped.items()
                if events[0]["event_type"] == "run.created"]

    def _project_run(self, run_id: str, events: list[dict[str, Any]]) -> dict[str, Any]:
        if not events:
            raise RunNotFoundError(run_id)
        submissions = {
            event["data"]["candidate_id"]: event["data"]
            for event in events
            if event["event_type"] == "candidate.submitted"
        }
        for event in events:
            if event["event_type"] == "gate.decided":
                candidate = submissions.get(event["data"]["candidate_id"])
                if candidate:
                    candidate["gate"] = event["data"]
        for event in events:
            if event["event_type"] == "candidate.evaluated":
                candidate = submissions.get(event["data"]["candidate_id"])
                if candidate:
                    candidate.setdefault("evaluations", []).append(event["data"])
        for event in events:
            if event["event_type"] == "candidate.evaluated":
                for candidate in submissions.values():
                    candidate.pop("sys1", None)
            if event["event_type"] == "sys1.ranked":
                for decision in event["data"]["decisions"]:
                    candidate = submissions.get(decision["candidate_id"])
                    if candidate:
                        candidate["sys1"] = {**decision, "model": event["data"]["model"]}
        approvals = [event["data"] for event in events if event["event_type"] == "approval.recorded"]
        return {
            "run_id": run_id,
            "status": self._status(events),
            "spec": events[0]["data"]["spec"],
            "candidates": list(submissions.values()),
            "generation_streams": project_generation_streams(events),
            "approvals": approvals,
            "events": events,
        }

    @staticmethod
    def _status(events: list[dict[str, Any]]) -> str:
        for event in reversed(events):
            if event["event_type"] == "approval.recorded":
                return {
                    "approve": "approved",
                    "revise": "revision_requested",
                    "reject": "rejected",
                }[event["data"]["decision"]]
            if event["event_type"] == "run.finished":
                if event["data"].get("best_candidate_id"):
                    return "finished_with_candidate"
                return "finished"
            if event["event_type"] == "run.failed":
                return "failed"
        if any(event["event_type"] == "candidate.evaluated" for event in events):
            return "evaluated"
        if any(event["event_type"] == "candidate.submitted" for event in events):
            return "candidate_submitted"
        return "created"

    def replay(self, run_id: str) -> dict[str, Any]:
        run = self.get_run(run_id)
        return {key: value for key, value in run.items() if key != "events"} | {
            "replay": True,
            "source": "postgresql-ledger",
            "events": self.events(run_id),
        }
