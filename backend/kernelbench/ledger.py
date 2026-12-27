from __future__ import annotations

import json
import math
import sqlite3
import statistics
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator
from uuid import uuid4

from .gate import check_candidate
from .models import (
    ApprovalRequest,
    CandidateSubmission,
    ModelCall,
    PlaybookProposal,
    PlaybookValidation,
    PlannerOutput,
    RunCreated,
    RunFailure,
    RunFinish,
    RunSpec,
)


class RunNotFoundError(LookupError):
    pass


class OperationInProgressError(RuntimeError):
    pass


class Ledger:
    """Append-only event ledger. All read models are derived from its event stream."""

    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.path, timeout=30)
        try:
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute("PRAGMA foreign_keys=ON")
            with connection:
                yield connection
        finally:
            connection.close()

    def _initialize(self) -> None:
        with self._connect() as db:
            db.executescript(
                """
                CREATE TABLE IF NOT EXISTS events (
                    event_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    run_id TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS events_by_run ON events(run_id, event_id);
                CREATE TRIGGER IF NOT EXISTS events_no_update
                    BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
                CREATE TRIGGER IF NOT EXISTS events_no_delete
                    BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
                CREATE TABLE IF NOT EXISTS playbook_events (
                    event_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    rule_id TEXT NOT NULL,
                    version INTEGER NOT NULL,
                    event_type TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS playbook_by_rule ON playbook_events(rule_id, event_id);
                CREATE TABLE IF NOT EXISTS operation_leases (
                    run_id TEXT NOT NULL,
                    operation_key TEXT NOT NULL,
                    owner TEXT NOT NULL,
                    expires_at REAL NOT NULL,
                    PRIMARY KEY (run_id, operation_key)
                );
                CREATE TRIGGER IF NOT EXISTS playbook_no_update
                    BEFORE UPDATE ON playbook_events BEGIN SELECT RAISE(ABORT, 'playbook ledger is append-only'); END;
                CREATE TRIGGER IF NOT EXISTS playbook_no_delete
                    BEFORE DELETE ON playbook_events BEGIN SELECT RAISE(ABORT, 'playbook ledger is append-only'); END;
                """
            )

    @contextmanager
    def operation_lease(self, run_id: str, operation_key: str, duration_seconds: float) -> Iterator[None]:
        """Reserve work across API workers until it completes or the lease expires."""
        if duration_seconds <= 0:
            raise ValueError("Lease duration must be positive")
        owner = uuid4().hex
        now = time.time()
        with self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM operation_leases WHERE expires_at <= ?", (now,))
            cursor = db.execute(
                "INSERT OR IGNORE INTO operation_leases(run_id, operation_key, owner, expires_at) VALUES (?, ?, ?, ?)",
                (run_id, operation_key, owner, now + duration_seconds),
            )
            if cursor.rowcount != 1:
                raise OperationInProgressError("Operation is already in progress")
        try:
            yield
        finally:
            with self._connect() as db:
                db.execute("DELETE FROM operation_leases WHERE run_id = ? AND operation_key = ? AND owner = ?",
                           (run_id, operation_key, owner))

    def append(self, run_id: str, event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
        return self.append_batch(run_id, [(event_type, payload)])[0]

    def append_batch(self, run_id: str, entries: list[tuple[str, dict[str, Any]]]) -> list[dict[str, Any]]:
        """Commit related events together so readers never see a partial transition."""
        events = []
        with self._connect() as db:
            for event_type, payload in entries:
                created_at = datetime.now(timezone.utc).isoformat()
                cursor = db.execute(
                    "INSERT INTO events(run_id, event_type, created_at, payload_json) VALUES (?, ?, ?, ?)",
                    (run_id, event_type, created_at, json.dumps(payload, separators=(",", ":"))),
                )
                events.append({"event_id": cursor.lastrowid, "run_id": run_id,
                               "event_type": event_type, "created_at": created_at, "data": payload})
        return events

    def create_run(self, spec: RunSpec) -> dict[str, Any]:
        created = RunCreated(spec=spec)
        self.append(created.run_id, "run.created", created.model_dump(mode="json"))
        return self.get_run(created.run_id)

    def add_candidate(self, run_id: str, submission: CandidateSubmission) -> dict[str, Any]:
        return self.add_candidates(run_id, [submission])[0]

    def add_candidates(self, run_id: str, submissions: list[CandidateSubmission]) -> list[dict[str, Any]]:
        self.require_run(run_id)
        entries = []
        for submission in submissions:
            candidate_id = f"{run_id}-candidate-{uuid4().hex[:8]}"
            gate = check_candidate(submission.code)
            entries.extend([
                ("candidate.submitted", {"candidate_id": candidate_id, **submission.model_dump()}),
                ("gate.decided", {"candidate_id": candidate_id, "gate": "ast-rules",
                                  "passed": gate.passed, "reasons": list(gate.reasons)}),
            ])
        return self.append_batch(run_id, entries)[::2]

    def record_sys1_decisions(self, run_id: str, decisions: list[dict[str, Any]], model: str = "agnes-sys1-1.0") -> dict[str, Any]:
        """Record post-verification Sys1 ranking for candidates that passed correctness."""
        run = self.get_run(run_id)
        candidates = {item["candidate_id"]: item for item in run["candidates"]}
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
            speedup, _, _ = self._run_metrics({"spec": self.get_run(run_id)["spec"], "candidates": [candidate]})
            if speedup <= 1.0:
                raise ValueError("best_candidate_id must be faster than the baseline")
        event = self._append_terminal(run_id, "run.finished", finish.model_dump())
        if event is None:
            raise ValueError("Run is already terminal")
        return event

    def fail_run(self, run_id: str, failure: RunFailure) -> dict[str, Any]:
        self.require_run(run_id)
        event = self._append_terminal(run_id, "run.failed", failure.model_dump())
        return {"run_id": run_id, "status": "failed" if event else "already_terminal"}

    def _append_terminal(self, run_id: str, event_type: str, payload: dict[str, Any]) -> dict[str, Any] | None:
        with self._connect() as db:
            db.execute("BEGIN IMMEDIATE")
            terminal = db.execute(
                "SELECT event_type FROM events WHERE run_id = ? AND event_type IN "
                "('run.finished', 'run.failed', 'approval.recorded') ORDER BY event_id DESC LIMIT 1",
                (run_id,),
            ).fetchone()
            if terminal:
                return None
            created_at = datetime.now(timezone.utc).isoformat()
            cursor = db.execute(
                "INSERT INTO events(run_id, event_type, created_at, payload_json) VALUES (?, ?, ?, ?)",
                (run_id, event_type, created_at, json.dumps(payload, separators=(",", ":"))),
            )
            return {"event_id": cursor.lastrowid, "run_id": run_id, "event_type": event_type,
                    "created_at": created_at, "data": payload}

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

    def rsi_context(self, run_id: str) -> dict[str, Any]:
        """Freeze the best compatible development evidence for a new RSI run."""
        with self.operation_lease(run_id, "rsi-context", 30):
            target = self.get_run(run_id)
            spec = target["spec"]
            if not spec.get("rsi_enabled") or spec["split"] != "dev":
                raise ValueError("RSI memory requires an enabled development run")
            existing = next((event["data"] for event in target["events"] if event["event_type"] == "rsi.context"), None)
            if existing is not None:
                return existing
            if target["candidates"] or target["status"] in {"finished", "finished_with_candidate", "failed", "approved", "rejected", "revision_requested"}:
                raise ValueError("RSI context must be captured before candidate submission")
            comparable = (
                "operator_id", "reference_code", "reference_entrypoint", "candidate_entrypoint",
                "shapes", "dtype", "rtol", "atol", "warmup_ms", "benchmark_repetitions",
            )
            best: dict[str, Any] | None = None
            for run in self.list_runs():
                if run["run_id"] == run_id or run["status"] not in {"finished_with_candidate", "approved"}:
                    continue
                prior = run["spec"]
                if prior["split"] != "dev" or any(prior.get(key) != spec.get(key) for key in comparable):
                    continue
                for candidate in run["candidates"]:
                    evaluations = candidate.get("evaluations", [])
                    if not candidate.get("gate", {}).get("passed") or not evaluations or evaluations[-1].get("status") != "passed":
                        continue
                    try:
                        speedup, _, shape_speedups = self._run_metrics({"spec": prior, "candidates": [candidate]})
                    except ValueError:
                        continue
                    if speedup > 1 and (best is None or speedup > best["median_speedup"]):
                        best = {"run_id": run["run_id"], "candidate_id": candidate["candidate_id"],
                                "code": candidate["code"], "median_speedup": speedup,
                                "shape_speedups": [shape_speedups[json.dumps(case["shape"], separators=(",", ":"))
                                                   + f"@{case['seed']}"] for case in prior["shapes"]]}
            context = {"incumbent": best}
            self.append(run_id, "rsi.context", context)
            return context

    def propose_playbook_rules(self, proposal: PlaybookProposal) -> dict[str, Any]:
        evidence = {}
        for run_id in set(proposal.evidence_run_ids):
            run = self.get_run(run_id)
            if run["spec"]["split"] != "dev":
                raise ValueError(f"Playbook rules may use Dev evidence only; {run_id} is not a Dev run")
            evidence[run_id] = run
        entries = []
        for draft in proposal.rules:
            rule_id = f"pb-{uuid4().hex[:8]}"
            payload = {
                "pattern": draft.pattern,
                "applies_when": draft.applies_when,
                "evidence_run_ids": sorted(evidence),
                "measured_gain": None,
            }
            entries.append((rule_id, 1, "rule.proposed", payload))
        rule_records = self._append_playbook_batch(entries)
        return {"created": rule_records, "playbook": self.get_playbook()}

    def _append_playbook(self, rule_id: str, version: int, event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
        return self._append_playbook_batch([(rule_id, version, event_type, payload)])[0]

    def _append_playbook_batch(
        self, entries: list[tuple[str, int, str, dict[str, Any]]], require_candidate: str | None = None,
    ) -> list[dict[str, Any]]:
        events = []
        with self._connect() as db:
            if require_candidate:
                db.execute("BEGIN IMMEDIATE")
                row = db.execute(
                    "SELECT event_type, payload_json FROM playbook_events WHERE rule_id = ? "
                    "AND event_type IN ('rule.proposed', 'rule.status') ORDER BY event_id DESC LIMIT 1",
                    (require_candidate,),
                ).fetchone()
                if not row or (row["event_type"] == "rule.status" and json.loads(row["payload_json"])["status"] != "candidate"):
                    raise ValueError("Only a candidate Playbook rule can be validated")
            for rule_id, version, event_type, payload in entries:
                created_at = datetime.now(timezone.utc).isoformat()
                cursor = db.execute(
                    "INSERT INTO playbook_events(rule_id, version, event_type, created_at, payload_json) VALUES (?, ?, ?, ?, ?)",
                    (rule_id, version, event_type, created_at, json.dumps(payload, separators=(",", ":"))),
                )
                events.append({"event_id": cursor.lastrowid, "rule_id": rule_id, "version": version,
                               "event_type": event_type, "created_at": created_at, "data": payload})
        return events

    def validate_playbook_rule(self, validation: PlaybookValidation) -> dict[str, Any]:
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
                raise ValueError("Control runs must have no rules and enabled runs must use only the rule under test")
            comparable_fields = (
                "reference_code",
                "reference_entrypoint",
                "candidate_entrypoint",
                "shapes",
                "dtype",
                "rtol",
                "atol",
                "iteration_budget",
                "rsi_enabled",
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
        self._append_playbook_batch([
            (validation.rule_id, version, "rule.validation", result),
            (validation.rule_id, version, "rule.status", {"status": "active" if improved else "reverted"}),
        ], require_candidate=validation.rule_id)
        return {"rule_id": validation.rule_id, **result}

    @staticmethod
    def _run_metrics(run: dict[str, Any]) -> tuple[float, int | None, dict[str, float]]:
        first_correct: int | None = None
        best: tuple[float, int, dict[str, float]] | None = None
        def shape_key(shape: list[int], seed: int) -> str:
            return json.dumps(shape, separators=(",", ":")) + f"@{seed}"

        expected = [shape_key(case["shape"], case["seed"]) for case in run["spec"]["shapes"]]
        if len(set(expected)) != len(expected):
                raise ValueError("Verification requires unique shape and seed pairs")
        for index, candidate in enumerate(run["candidates"], start=1):
            evaluations = candidate.get("evaluations", [])
            if not candidate.get("gate", {}).get("passed") or not evaluations or evaluations[-1].get("status") != "passed":
                continue
            results = evaluations[-1].get("results", [])
            if not isinstance(results, list):
                continue
            by_shape = {}
            for result in results:
                if not isinstance(result, dict):
                    break
                speed = result.get("speedup")
                if (result.get("passed") is not True or not isinstance(result.get("shape"), list)
                        or not isinstance(result.get("seed"), int) or isinstance(result.get("seed"), bool)
                        or isinstance(speed, bool) or not isinstance(speed, (int, float))
                        or not math.isfinite(speed) or speed <= 0):
                    break
                key = shape_key(result["shape"], result["seed"])
                if key in by_shape:
                    break
                by_shape[key] = float(speed)
            else:
                if set(by_shape) == set(expected) and len(results) == len(expected):
                    round_number = int(candidate.get("round_index", index - 1)) + 1
                    first_correct = min(first_correct, round_number) if first_correct is not None else round_number
                    candidate_metrics = (statistics.median(by_shape.values()), index, by_shape)
                    if best is None or candidate_metrics[0] > best[0]:
                        best = candidate_metrics
        if best is None:
            raise ValueError("Verification requires a candidate with complete finite results for every shape and seed")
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
                run = self.get_run(run_id)
                candidate = next(item for item in run["candidates"] if item["candidate_id"] == approval.candidate_id)
                speedup, _, _ = self._run_metrics({"spec": run["spec"], "candidates": [candidate]})
                if speedup <= 1.0:
                    raise ValueError("Only a verified candidate faster than the baseline can be approved")
        return self.append(run_id, "approval.recorded", approval.model_dump(mode="json"))

    def require_run(self, run_id: str) -> None:
        if not self.events(run_id):
            raise RunNotFoundError(run_id)

    def events(self, run_id: str | None = None) -> list[dict[str, Any]]:
        with self._connect() as db:
            if run_id is None:
                rows = db.execute("SELECT * FROM events ORDER BY event_id").fetchall()
            else:
                rows = db.execute(
                    "SELECT * FROM events WHERE run_id = ? ORDER BY event_id", (run_id,)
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
        return self._project_run(run_id, events)

    def list_runs(self) -> list[dict[str, Any]]:
        grouped: dict[str, list[dict[str, Any]]] = {}
        for event in self.events():
            grouped.setdefault(event["run_id"], []).append(event)
        return [self._project_run(run_id, events) for run_id, events in grouped.items()]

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
            "source": "sqlite-ledger",
            "events": self.events(run_id),
        }
