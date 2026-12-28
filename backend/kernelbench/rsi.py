"""Bounded held-out campaigns. Only the server chooses validation specifications."""
from __future__ import annotations

import json
from pathlib import Path

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .ledger import RunNotFoundError
from .models import PlaybookCampaignRequest, PlaybookValidation, RunCreated, RunSpec


def validation_child(ledger, root_id: str, run_id: str) -> bool:
    """Authority comes from immutable server-created lineage, never client input."""
    return any(e["event_type"] == "rsi.validation_run" and e["data"]["source_run_id"] == root_id
               for e in ledger.events(run_id))


class CampaignFailure(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str = Field(min_length=1, max_length=500)


class PlaybookCampaigns:
    def __init__(self, ledger, settings):
        self.ledger = ledger
        self.settings = settings

    def get(self, run_id, rule_id):
        self.ledger.require_run(run_id)
        events = self.ledger.events(run_id)
        started = next((e["data"] for e in events if e["event_type"] == "rsi.validation_started"
                        and e["data"]["rule_id"] == rule_id), None)
        if started is None:
            raise ValueError("No validation campaign exists for this run and rule")
        terminal = next((e for e in reversed(events) if e["event_type"] in {
            "rsi.validation_completed", "rsi.validation_failed"
        } and e["data"]["rule_id"] == rule_id), None)
        return {**started, "status": ("completed" if terminal["event_type"] == "rsi.validation_completed"
                                     else "failed") if terminal else "pending",
                **(terminal["data"] if terminal else {})}

    def start(self, run_id, rule_id):
        source = self.ledger.get_run(run_id)
        if source["spec"]["split"] != "dev" or not any(e["event_type"] == "run.finished" for e in source["events"]):
            raise ValueError("RSI requires a finished Dev run")
        if any(e["event_type"] == "run.failed" for e in source["events"]):
            raise ValueError("Failed Dev runs cannot start validation")
        rule = next((r for r in self.ledger.get_playbook()["rules"] if r["rule_id"] == rule_id), None)
        if rule is None or rule["evidence_run_ids"] != [run_id]:
            raise ValueError("Automatic validation requires a rule backed exclusively by this Dev run")
        # Serialize campaign allocation across workers; retries reuse the same pairs.
        with self.ledger._connect() as db:
            self.ledger._lock_run(db, run_id)
            events = self.ledger._transaction_events(db, run_id)
            started = [e["data"] for e in events if e["event_type"] == "rsi.validation_started"]
            if any(e["rule_id"] == rule_id for e in started):
                return self.get(run_id, rule_id)
            if rule["status"] != "candidate":
                raise ValueError("Only candidate rules can start validation")
            limit = self.settings.rsi_max_rules_per_run
            if not 1 <= limit <= 10 or len(started) >= limit:
                raise ValueError("The configured RSI rule budget is exhausted or disabled")
            suite = json.loads(Path(self.settings.rsi_heldout_suite).read_text(encoding="utf-8"))
            if not isinstance(suite, list) or not 2 <= len(suite) <= 20:
                raise ValueError("The trusted held-out suite must contain 2–20 RunSpecs")
            specs = [RunSpec.model_validate(item) for item in suite]
            if len({s.operator_id for s in specs}) != len(specs):
                raise ValueError("Held-out operators must be distinct")
            # Check all recorded Dev evidence, not just the current rule's source.
            dev_runs = [r for r in self.ledger.list_runs() if r["spec"]["split"] == "dev"]
            for spec in specs:
                if spec.split != "held_out" or spec.playbook_rule_ids:
                    raise ValueError("Suite entries must be held-out runs without Playbook rules")
                if spec.gpu_time_budget_seconds < spec.iteration_budget * 3:
                    raise ValueError("Held-out budgets must allow at least one second per candidate")
                if any(r["spec"]["operator_id"] == spec.operator_id or
                       r["spec"]["reference_code"].strip() == spec.reference_code.strip() for r in dev_runs):
                    raise ValueError("Held-out suite overlaps recorded Dev evidence; configure fresh operators")
            gpu = self.settings.modal_gpu if self.settings.execution_backend == "modal" else "T4"
            pairs = []
            for spec in specs:
                pair = {}
                for name, rules in (("control_run_id", []), ("playbook_run_id", [rule_id])):
                    pinned = spec.model_copy(update={"playbook_rule_ids": rules,
                                                     "model_routes": source["spec"]["model_routes"]})
                    child = RunCreated(spec=pinned)
                    self.ledger._append_in_transaction(db, child.run_id, "run.created", child.model_dump(mode="json"))
                    self.ledger._append_in_transaction(db, child.run_id, "rsi.validation_run", {
                        "source_run_id": run_id, "rule_id": rule_id, "gpu": gpu,
                        "arm": "control" if not rules else "playbook",
                    })
                    pair[name] = child.run_id
                pairs.append(pair)
            campaign = {"rule_id": rule_id, "source_run_id": run_id, "pairs": pairs,
                        "gpu_seconds_cap": 2 * sum(s.gpu_time_budget_seconds for s in specs)}
            self.ledger._append_in_transaction(db, run_id, "rsi.validation_started", campaign)
        return {**campaign, "status": "pending"}

    def complete(self, run_id, rule_id):
        with self.ledger._connect() as db:
            self.ledger._lock_run(db, run_id)
            campaign = self.get(run_id, rule_id)
            if campaign["status"] != "pending":
                return campaign
            rule = next(r for r in self.ledger.get_playbook()["rules"] if r["rule_id"] == rule_id)
            if rule["status"] == "candidate":
                result = self.ledger.validate_playbook_rule(
                    PlaybookValidation(rule_id=rule_id, pairs=campaign["pairs"]), _db=db)
            else:
                result = {"rule_id": rule_id, **rule["validation"]}
            actual_pairs = [{k: comparison[k] for k in ("control_run_id", "playbook_run_id")}
                            for comparison in result["comparisons"]]
            if actual_pairs != campaign["pairs"]:
                raise ValueError("Rule was validated with evidence outside this campaign")
            self.ledger._append_in_transaction(db, run_id, "rsi.validation_completed", result)
        return self.get(run_id, rule_id)

    def fail(self, run_id, rule_id, reason):
        self.get(run_id, rule_id)
        with self.ledger._connect() as db:
            self.ledger._lock_run(db, run_id)
            terminal = [e for e in self.ledger._transaction_events(db, run_id)
                        if e["event_type"] in {"rsi.validation_completed", "rsi.validation_failed"}
                        and e["data"]["rule_id"] == rule_id]
            if not terminal:
                self.ledger._append_in_transaction(db, run_id, "rsi.validation_failed", {"rule_id": rule_id, "reason": reason})
        return self.get(run_id, rule_id)


def install_rsi(app, ledger, settings):
    class CurrentLedger:
        def __getattr__(self, name):
            return getattr(app.state.resolve_ledger(), name)

    campaigns = PlaybookCampaigns(ledger if ledger is not None else CurrentLedger(), settings)

    def call(action, *args):
        try:
            return action(*args)
        except RunNotFoundError as error:
            raise HTTPException(404, "RSI run not found") from error
        except (ValueError, OSError) as error:
            raise HTTPException(409, str(error) if isinstance(error, ValueError) else "Trusted held-out suite is unavailable") from error

    @app.post("/runs/{run_id}/playbook/validation", status_code=201)
    def start(run_id: str, payload: PlaybookCampaignRequest):
        try:
            return call(campaigns.start, run_id, payload.rule_id)
        except HTTPException as error:
            if error.status_code == 409:
                campaigns.ledger.append(run_id, "rsi.validation_blocked", {"rule_id": payload.rule_id, "reason": error.detail})
            raise

    @app.post("/runs/{run_id}/playbook/validation/{rule_id}/complete")
    def complete(run_id: str, rule_id: str):
        return call(campaigns.complete, run_id, rule_id)

    @app.post("/runs/{run_id}/playbook/validation/{rule_id}/failed")
    def failed(run_id: str, rule_id: str, payload: CampaignFailure):
        return call(campaigns.fail, run_id, rule_id, payload.reason)
