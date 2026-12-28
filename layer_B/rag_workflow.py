"""Persisted baseline runs reuse Layer B agents, versions, traces and evaluations."""
import math
from statistics import mean
from time import perf_counter
from uuid import uuid4

from .models import Trace, Step, uid, now
from .rag import RagConfig, BenchmarkDataset


class RagWorkflow:
    def register_rag(self, registration):
        self.rag_adapter_factory(registration.adapter_key)
        config = registration.config.model_dump()
        if self.redactor.clean(config) != config:
            raise ValueError("RAG configuration contains sensitive data")
        with self.store.transaction():
            if any(a["id"] == registration.agent_id for a in self.store.list("Agent")):
                raise ValueError("Agent already exists")
            version = self.store.put("ConfigVersion", {
                "agent_id": registration.agent_id, "number": 1, "kind": "rag",
                "config": config, "status": "baseline"})
            self.store.put("Agent", {"kind": "rag", "adapter_key": registration.adapter_key,
                "active_version": version}, id=registration.agent_id, links=[(version, "baseline")])
        return {"agent_id": registration.agent_id, "config_version_id": version}

    def create_dataset(self, dataset):
        data = dataset.model_dump()
        data["name"] = self.redactor.clean(data["name"])
        for case in data["cases"]:
            case["question"] = self.redactor.clean(case["question"])
            case["reference"] = self.redactor.clean(case["reference"])
        with self.store.transaction():
            dataset_id = self.store.put("BenchmarkDataset", data)
        return {"id": dataset_id, **data}

    def baseline(self, agent_id, request):
        return self.run_rag_evaluation(agent_id, request)

    def run_rag_evaluation(self, agent_id, request, version_id=None, kind="baseline"):
        agent = self.store.get("Agent", agent_id)
        if agent.get("kind") != "rag":
            raise ValueError("Baseline benchmarks require a registered RAG agent")
        version_id = version_id or agent["active_version"]
        version = self.store.get("ConfigVersion", version_id)
        if version.get("agent_id") != agent_id or version.get("kind") != "rag":
            raise ValueError("Configuration does not belong to this RAG agent")
        dataset = BenchmarkDataset.model_validate(self.store.get("BenchmarkDataset", request.dataset_id))
        if any(m != "faithfulness" for m in request.metrics) and any(c.reference is None for c in dataset.cases):
            raise ValueError("Selected metrics require a reference for every case")
        adapter = self.rag_adapter_factory(agent["adapter_key"])
        scorer = self.rag_scorer_factory()
        scorer.prepare(request.metrics)
        config = RagConfig.model_validate(version["config"])
        from importlib.metadata import version as package_version
        record = {"kind": kind, "agent_id": agent_id, "config_version_id": version_id,
                  "dataset_id": request.dataset_id, "metrics": request.metrics,
                  "status": "running", "started_at": now().isoformat(),
                  "scorer": {"provider": "ragas", "version": package_version("ragas"),
                             **self.redactor.clean(scorer.describe() if hasattr(scorer, "describe") else {})}}
        evaluation_id = uid()
        report = {**record, "cases": [], "summary": {}}
        with self.store.transaction():
            self.store.put("Evaluation", record, id=evaluation_id,
                links=[(agent_id, "agent"), (version_id, "configuration"), (request.dataset_id, "dataset")])
            self.store.put("EvaluationResult", report, id=evaluation_id + "-result",
                           links=[(evaluation_id, "evaluation")])
        for case in dataset.cases:
            trace_id = uuid4().hex
            started, timestamp = perf_counter(), now()
            output, steps, error = None, [], None
            try:
                output, latency = adapter.run(question=case.question, config=config,
                    config_version_id=version_id, trace_id=trace_id)
                # Never persist or send unredacted external output to the evaluator.
                output = output.model_copy(update={
                    "response": self.redactor.clean(output.response),
                    "retrieved_contexts": self.redactor.clean(output.retrieved_contexts)})
                steps = output.steps
                if any(step.error for step in steps):
                    error = "agent_step_failed"
            except Exception:
                latency = perf_counter() - started
                error = "agent_execution_failed"
            # The measured HTTP duration is a parent span, not added to child durations.
            execution = Step(step_type="agent", step_name="rag.execute", input={"question": case.question},
                output={"response": output.response, "retrieved_contexts": output.retrieved_contexts} if output else None,
                error=error, latency=latency, tokens=output.tokens or 0 if output else 0,
                cost=output.cost or 0 if output else 0, started_at=timestamp, ended_at=now())
            trace = Trace(trace_id=trace_id, agent_id=agent_id, timestamp=timestamp,
                execution_status="failed" if error else "success", steps=[execution, *steps],
                config_version_id=version_id, evaluation_id=evaluation_id,
                dataset_id=request.dataset_id, case_id=case.id)
            self.ingest(trace)
            sample = {"user_input": case.question, "response": output.response,
                      "retrieved_contexts": output.retrieved_contexts, "reference": case.reference} if output else None
            scores = {m: None for m in request.metrics}
            scoring_error = None
            if not error:
                try:
                    raw_scores = scorer.score(sample, request.metrics)
                    scores = {m: float(raw_scores[m]) if raw_scores.get(m) is not None and
                              math.isfinite(float(raw_scores[m])) and 0 <= float(raw_scores[m]) <= 1 else None
                              for m in request.metrics}
                    if any(v is None for v in scores.values()):
                        scoring_error = "metric_failed"
                except Exception:
                    scoring_error = "evaluator_failed"
            row = {"case_id": case.id, "trace_id": trace_id, "sample": sample,
                   "status": "execution_failed" if error else "evaluation_failed" if scoring_error else "completed",
                   "error": error or scoring_error, "scores": scores, "latency": latency,
                   "tokens": output.tokens if output else None, "cost": output.cost if output else None}
            with self.store.transaction():
                run_id = self.store.put("AgentRun", {**row, "evaluation_id": evaluation_id,
                    "agent_id": agent_id, "config_version_id": version_id, "dataset_id": request.dataset_id},
                    links=[(evaluation_id, "evaluation"), (trace_id, "trace"), (version_id, "configuration")])
                report["cases"].append({"run_id": run_id, **row})
                self.store.update("EvaluationResult", evaluation_id + "-result", report)
        rows = report["cases"]
        complete = sum(r["status"] == "completed" for r in rows)
        status = "completed" if complete == len(rows) else "failed" if complete == 0 else "completed_with_errors"
        report["summary"] = {
            "case_count": len(rows), "completed": complete,
            "execution_success_rate": mean(r["status"] != "execution_failed" for r in rows),
            "avg_latency": mean(r["latency"] for r in rows),
            "metrics": {m: {"mean": mean(values) if values else None, "scored_cases": len(values),
                            "total_cases": len(rows)}
                        for m in request.metrics
                        for values in [[r["scores"][m] for r in rows if r["scores"][m] is not None]]},
            "usage": {"known_tokens": sum(r["tokens"] or 0 for r in rows),
                      "tokens_reported_cases": sum(r["tokens"] is not None for r in rows),
                      "known_cost": sum(r["cost"] or 0 for r in rows),
                      "cost_reported_cases": sum(r["cost"] is not None for r in rows)}}
        record.update(status=status, finished_at=now().isoformat())
        report.update(status=status, finished_at=record["finished_at"])
        with self.store.transaction():
            self.store.update("Evaluation", evaluation_id, record)
            self.store.update("EvaluationResult", evaluation_id + "-result", report)
        return {"id": evaluation_id, **report}
