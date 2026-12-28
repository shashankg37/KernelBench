"""Apply a selected configuration strategy to an isolated candidate version."""
import difflib
import json

from .models import Strict
from .rag import RagConfig
from .rag import BaselineRequest
from .models import now
from collections import Counter


def measurements(service, report):
    rows = report["cases"]
    values = {m: r["mean"] for m, r in report["summary"]["metrics"].items()}
    values.update(avg_latency=report["summary"]["avg_latency"],
                  execution_success_rate=report["summary"]["execution_success_rate"],
                  scored_case_coverage=report["summary"]["completed"] / len(rows),
                  retrieval_nonempty_rate=sum(bool(c.get("sample") and c["sample"].get("retrieved_contexts")) for c in rows) / len(rows))
    traces = [service.store.get("Trace", c["trace_id"]) for c in rows]
    internal = [s for t in traces for s in t["steps"][1:]]
    values["trace_coverage"] = 1
    values["internal_trace_coverage"] = sum(len(t["steps"]) > 1 for t in traces) / len(traces)
    if internal:
        values["max_step_latency"] = max(s["latency"] for s in internal)
        values["max_step_cost"] = max(s["cost"] for s in internal)
    counts = []
    for trace in traces:
        counter = Counter((s["step_name"], json.dumps(s.get("input"), sort_keys=True))
                          for s in trace["steps"] if s["step_type"] in ("tool", "retrieval", "retriever"))
        counts.extend(counter.values())
    values["repeated_call_count"] = max(counts, default=0)
    if all(c["cost"] is not None for c in rows):
        values["avg_cost"] = sum(c["cost"] for c in rows) / len(rows)
    return values


class CandidateRequest(Strict):
    strategy_id: str


class PatchAgent:
    def apply(self, baseline, strategy):
        if strategy["change_scope"] != "configuration" or strategy.get("proposed_config") is None:
            raise ValueError("This strategy requires implementation beyond the configuration adapter")
        config = RagConfig.model_validate(strategy["proposed_config"])
        if config.model_dump() == baseline:
            raise ValueError("Strategy makes no configuration change")
        return config


class CandidateWorkflow:
    def evaluate_candidate(self, candidate_id):
        with self.store.transaction():
            candidate = self.store.get("RagCandidate", candidate_id)
            if candidate["status"] not in ("draft", "verified"):
                raise ValueError("Candidate is closed or already running")
            if self.store.get("Agent", candidate["agent_id"])["active_version"] != candidate["base_version"]:
                raise ValueError("Baseline is no longer current")
            candidate["status"] = "evaluating"
            candidate.pop("comparison_id", None)
            self.store.update("RagCandidate", candidate_id, candidate)
        try:
            baseline = self.store.get("EvaluationResult", candidate["baseline_evaluation_id"] + "-result")
            result = self.run_rag_evaluation(candidate["agent_id"], BaselineRequest(
                dataset_id=candidate["dataset_id"], metrics=baseline["metrics"]),
                version_id=candidate["config_version_id"], kind="candidate")
            before = {c["case_id"]: c for c in baseline["cases"]}
            after = {c["case_id"]: c for c in result["cases"]}
            deltas, recovered_cases, regression, improvement = [], [], False, False
            coverage = set(before) == set(after) and result["scorer"] == baseline["scorer"]
            for case_id, old in before.items():
                new = after.get(case_id)
                if new is None:
                    coverage = False
                    continue
                if old["status"] != "execution_failed" and new["status"] == "execution_failed":
                    regression = True
                recovered = old["status"] == "execution_failed" and new["status"] == "completed"
                if recovered:
                    recovered_cases.append(case_id)
                    improvement = True
                for metric in baseline["metrics"]:
                    a, b = old["scores"].get(metric), new["scores"].get(metric)
                    if b is None or (a is None and not recovered):
                        coverage = False
                    elif a is None:
                        deltas.append({"case_id": case_id, "metric": metric, "baseline": None,
                                       "candidate": b, "delta": None, "reason": "execution_recovered"})
                    else:
                        delta = b - a
                        deltas.append({"case_id": case_id, "metric": metric, "baseline": a, "candidate": b, "delta": delta})
                        regression |= delta < 0
                        improvement |= delta > 0
            criteria = []
            values = measurements(self, result)
            baseline_values = measurements(self, baseline)
            for criterion in candidate["acceptance_criteria"]:
                value = values.get(criterion["metric"])
                passed = value is not None and (value >= criterion["target"] if criterion["operator"] == "gte" else value <= criterion["target"])
                criteria.append({**criterion, "value": value, "passed": passed})
                original = baseline_values.get(criterion["metric"])
                if value is not None and original is not None:
                    improvement |= value > original if criterion["operator"] == "gte" else value < original
            gates = {"complete_comparable_scores": coverage, "no_per_case_regression": not regression,
                     "measured_improvement": improvement, "strategy_criteria": all(c["passed"] for c in criteria),
                     "successful_execution": result["status"] == "completed"}
            comparison = {"candidate_id": candidate_id, "baseline_evaluation_id": candidate["baseline_evaluation_id"],
                "candidate_evaluation_id": result["id"], "deltas": deltas, "recovered_cases": recovered_cases, "criteria": criteria,
                "gates": gates, "eligible": all(gates.values()), "created_at": now().isoformat()}
            with self.store.transaction():
                comparison_id = self.store.put("CandidateComparison", comparison,
                    links=[(candidate_id, "candidate"), (result["id"], "evaluation"), (candidate["baseline_evaluation_id"], "baseline")])
                candidate.update(status="verified" if comparison["eligible"] else "draft", comparison_id=comparison_id)
                self.store.update("RagCandidate", candidate_id, candidate)
            return {"id": comparison_id, **comparison}
        except Exception:
            with self.store.transaction():
                candidate["status"] = "draft"
                self.store.update("RagCandidate", candidate_id, candidate)
            raise

    def decide_candidate(self, candidate_id, decision):
        with self.store.transaction():
            candidate = self.store.get("RagCandidate", candidate_id)
            if candidate["status"] not in ("draft", "verified", "changes_requested"):
                raise ValueError("Candidate is closed or evaluating")
            agent = self.store.get("Agent", candidate["agent_id"])
            if decision.action == "approve":
                if candidate["status"] != "verified" or not self.store.get("CandidateComparison", candidate["comparison_id"])["eligible"]:
                    raise ValueError("Eligible candidate comparison required")
                if agent["active_version"] != candidate["base_version"]:
                    raise ValueError("Baseline is no longer current")
            approval_id = self.store.put("Approval", {**self.redactor.clean(decision.model_dump()), "timestamp": now().isoformat()},
                                          links=[(candidate_id, "candidate")])
            candidate["status"] = {"approve": "approved", "reject": "rejected", "request_changes": "changes_requested"}[decision.action]
            if decision.action == "approve":
                version = self.store.get("ConfigVersion", candidate["config_version_id"])
                version["status"] = "approved"
                version["sync"] = "local"
                version["evaluation_id"] = self.store.get("CandidateComparison", candidate["comparison_id"])["candidate_evaluation_id"]
                self.store.update("ConfigVersion", candidate["config_version_id"], version)
                agent["active_version"] = candidate["config_version_id"]
                self.store.update("Agent", candidate["agent_id"], agent)
            self.store.update("RagCandidate", candidate_id, candidate)
        return {"approval_id": approval_id, "status": candidate["status"], "version_id": candidate["config_version_id"]}

    def create_candidate(self, plan_id, request):
        plan = self.store.get("StrategyPlan", plan_id)
        if plan["status"] != "proposed":
            raise ValueError("A proposed strategy plan is required")
        selected = next((s for s in plan["strategies"] if s["id"] == request.strategy_id), None)
        if selected is None:
            raise ValueError("Unknown strategy")
        baseline_report, _, _ = self._baseline_for_analysis(plan["evaluation_id"])
        required = {c["metric"] for c in selected["acceptance_criteria"]} & {"exact_match", "string_presence", "faithfulness", "context_precision", "context_recall", "factual_correctness"}
        if not required <= set(baseline_report["metrics"]):
            raise ValueError("Rebaseline with every strategy quality metric before creating a candidate")
        with self.store.transaction():
            agent = self.store.get("Agent", plan["agent_id"])
            if agent["active_version"] != plan["config_version_id"]:
                raise ValueError("Strategy baseline is no longer current")
            baseline = self.store.get("ConfigVersion", plan["config_version_id"])
            external = selected["change_scope"] != "configuration"
            config = RagConfig.model_validate(baseline["config"]) if external else PatchAgent().apply(baseline["config"], selected)
            modified = config.model_dump()
            if self.redactor.clean(modified) != modified:
                raise ValueError("Candidate contains sensitive data")
            version_id = self.store.put("ConfigVersion", {
                "kind": "rag", "agent_id": plan["agent_id"], "number": baseline["number"] + 1,
                "config": modified, "status": "candidate"}, links=[(plan["config_version_id"], "previous"), (plan_id, "strategy")])
            receipt = None
            if external:
                adapter = self.rag_adapter_factory(agent["adapter_key"])
                if not hasattr(adapter, "apply_strategy"):
                    raise ValueError("Agent adapter does not support isolated runtime patching")
                receipt = adapter.apply_strategy(strategy=self.redactor.clean(selected),
                    base_version=plan["config_version_id"], candidate_version=version_id, config=config)
                if receipt != {"candidate_version": version_id, "applied": True, "activated": False}:
                    raise ValueError("Adapter did not confirm an isolated candidate")
            diff = "".join(difflib.unified_diff(
                json.dumps(baseline["config"], indent=2, sort_keys=True).splitlines(True),
                json.dumps(modified, indent=2, sort_keys=True).splitlines(True), fromfile="baseline", tofile="candidate"))
            data = {"plan_id": plan_id, "strategy_id": request.strategy_id,
                    "agent_id": plan["agent_id"], "base_version": plan["config_version_id"],
                    "config_version_id": version_id, "baseline_evaluation_id": plan["evaluation_id"],
                    "dataset_id": plan["dataset_id"], "status": "draft", "diff": diff,
                    "acceptance_criteria": selected["acceptance_criteria"], "patch_receipt": receipt,
                    "change_scope": selected["change_scope"]}
            candidate_id = self.store.put("RagCandidate", data,
                links=[(plan_id, "strategy"), (version_id, "configuration"), (plan["evaluation_id"], "baseline")])
        return {"id": candidate_id, **data}
