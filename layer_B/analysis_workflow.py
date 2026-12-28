"""Orchestrate trace-backed analysis and reviewable strategies without activating changes."""
from datetime import datetime, timedelta

from .analysis_models import BottleneckReport, StrategyReport
from .analysis_evidence import metadata, normalize_observation, local_observations, evidence_catalogue, agent_evidence
from .integrations import IntegrationError
from .models import now, uid
from .rag import RagConfig


class AnalysisWorkflow:
    def _baseline_for_analysis(self, evaluation_id):
        evaluation = self.store.get("Evaluation", evaluation_id)
        if evaluation.get("kind") != "baseline" or evaluation.get("status") not in ("completed", "completed_with_errors", "failed"):
            raise ValueError("A finished RAG baseline evaluation is required")
        report = self.store.get("EvaluationResult", evaluation_id + "-result")
        for key in ("agent_id", "config_version_id", "dataset_id", "status"):
            if report.get(key) != evaluation.get(key):
                raise ValueError("Baseline report provenance mismatch")
        if not report.get("cases"):
            raise ValueError("Baseline has no completed case records")
        agent = self.store.get("Agent", report["agent_id"])
        version = self.store.get("ConfigVersion", report["config_version_id"])
        if agent.get("kind") != "rag" or version.get("agent_id") != report["agent_id"]:
            raise ValueError("Baseline agent or version mismatch")
        return report, agent, version

    def _analysis_engine(self):
        return {"name": type(self.ai).__name__, "model": getattr(self.ai, "planner", None)}

    def analyze_bottlenecks(self, evaluation_id, request):
        report, agent, version = self._baseline_for_analysis(evaluation_id)
        cases = sorted(report["cases"], key=lambda c: (
            c["status"] == "completed", min((v for v in c["scores"].values() if v is not None), default=1), -c["latency"]))[:request.max_traces]
        local = []
        for case in cases:
            trace = self.store.get("Trace", case["trace_id"])
            if any(trace.get(key) != expected for key, expected in {
                "agent_id": report["agent_id"], "config_version_id": report["config_version_id"],
                "evaluation_id": evaluation_id, "dataset_id": report["dataset_id"], "case_id": case["case_id"]}.items()):
                raise ValueError("Case trace provenance mismatch")
            local.append(trace)
        analysis_id = uid()
        record = {"evaluation_id": evaluation_id, "agent_id": report["agent_id"],
                  "config_version_id": report["config_version_id"], "dataset_id": report["dataset_id"],
                  "status": "running", "trace_source": request.trace_source,
                  "thresholds": request.model_dump(), "engine": self._analysis_engine(),
                  "started_at": now().isoformat()}
        with self.store.transaction():
            self.store.put("BottleneckAnalysis", record, id=analysis_id, links=[
                (evaluation_id, "evaluation"), (report["config_version_id"], "configuration"),
                (report["agent_id"], "agent"), (report["dataset_id"], "dataset")])
        try:
            snapshots, tool = [], None
            if request.trace_source == "langfuse_mcp":
                queries = []
                for trace in local:
                    timestamp = datetime.fromisoformat(trace["timestamp"].replace("Z", "+00:00"))
                    # A bounded window around the actual execution, including internal spans.
                    duration = max(1, trace["steps"][0]["latency"]) if trace["steps"] else 1
                    if duration > 14 * 86400 - 120:
                        raise ValueError("Trace exceeds the supported MCP time window")
                    queries.append({"trace_id": trace["trace_id"],
                        "from_time": (timestamp - timedelta(seconds=60)).isoformat(),
                        "to_time": (timestamp + timedelta(seconds=duration + 60)).isoformat()})
                response = self.langfuse_mcp_factory().read_traces(queries, request.max_pages_per_trace)
                tool = response["tool"]
                by_id = {row["trace_id"]: row for row in response["traces"]}
                if set(by_id) != {trace["trace_id"] for trace in local}:
                    raise IntegrationError("MCP trace response did not match the baseline")
                for trace in local:
                    remote = by_id[trace["trace_id"]]
                    observations = []
                    for row in remote["observations"]:
                        if row.get("traceId") != trace["trace_id"]:
                            raise IntegrationError("MCP observation trace identity mismatch")
                        meta = metadata(row.get("metadata"))
                        for key, expected in (("config_version_id", report["config_version_id"]), ("evaluation_id", evaluation_id)):
                            if meta.get(key) is not None and meta[key] != expected:
                                raise IntegrationError("MCP observation provenance mismatch")
                        observations.append(normalize_observation(row, self.redactor))
                    snapshots.append({"source": "langfuse_mcp", "trace_id": trace["trace_id"],
                        "complete": remote["complete"], "pages": remote["pages"], "observations": observations})
            else:
                snapshots = [{"source": "local_trace", "trace_id": trace["trace_id"], "complete": True,
                              "pages": 0, "observations": local_observations(trace)} for trace in local]
            evidence, limitations = evidence_catalogue(report, cases, snapshots, request, self.redactor)
            # Preserve what the model actually saw even if the model/provider fails.
            with self.store.transaction():
                record["trace_evidence_id"] = self.store.put("TraceEvidence", {
                    "source": request.trace_source, "tool": tool, "traces": snapshots},
                    links=[(analysis_id, "analysis")] + [(trace_id, "trace") for trace_id in sorted({t["trace_id"] for t in local})])
                record["evidence"] = evidence
                self.store.update("BottleneckAnalysis", analysis_id, record)
            payload = self.redactor.clean({"thresholds": request.model_dump(), "evidence": agent_evidence(evidence),
                                          "baseline_summary": report["summary"]})
            result = self.ai.analyze_bottlenecks(payload)
            result = BottleneckReport.model_validate(self.redactor.clean(result.model_dump()))
            lookup = {item["id"]: item for item in evidence}
            for finding in result.findings:
                if not set(finding.evidence_ids) <= lookup.keys() or not any(
                    lookup[key]["signal"] and lookup[key]["category"] == finding.category for key in finding.evidence_ids):
                    raise IntegrationError("Bottleneck agent returned unsupported evidence")
            if {item["category"] for item in evidence if item["signal"]} - {f.category for f in result.findings}:
                raise IntegrationError("Bottleneck agent omitted observed signal categories")
            ranked = sorted(result.findings, key=lambda f: {"high": 0, "medium": 1, "low": 2}[f.priority])
            findings = [{"id": f"b{index + 1}", **finding.model_dump()} for index, finding in enumerate(ranked)]
            covered = sum(bool(s["observations"]) and s["complete"] for s in snapshots)
            evidence_truncated = len(evidence) >= 1000
            has_gaps = (covered != len(local) or len(local) != len(report["cases"]) or evidence_truncated or
                        any(e["category"] == "observability_gap" and e["signal"] for e in evidence))
            if any(s["source"] == "langfuse_mcp" and not s["observations"] for s in snapshots):
                limitations.append("Some Langfuse traces are not available; ingestion lag or export failures may be responsible. Rerun analysis after resolving them.")
            current = agent["active_version"] == report["config_version_id"]
            if not current:
                limitations.append("The baseline configuration is historical; rebaseline the active agent before applying a strategy.")
            record.update(summary=result.summary, findings=findings, evidence=evidence,
                limitations=limitations + result.limitations, baseline_is_current=current,
                coverage={"baseline_cases": len(report["cases"]), "selected_traces": len(local),
                          "complete_traces": covered, "tool": tool, "evidence_records": len(evidence),
                          "evidence_truncated": evidence_truncated}, finished_at=now().isoformat(),
                status="completed_with_gaps" if has_gaps else "completed")
            with self.store.transaction():
                self.store.update("BottleneckAnalysis", analysis_id, record)
            return {"id": analysis_id, **record}
        except Exception:
            record.update(status="failed", error="bottleneck_analysis_failed", finished_at=now().isoformat())
            with self.store.transaction():
                self.store.update("BottleneckAnalysis", analysis_id, record)
            raise

    def plan_strategies(self, analysis_id, request):
        analysis = self.store.get("BottleneckAnalysis", analysis_id)
        if analysis["status"] not in ("completed", "completed_with_gaps"):
            raise ValueError("A finished bottleneck analysis is required")
        report, agent, version = self._baseline_for_analysis(analysis["evaluation_id"])
        payload = self.redactor.clean({"config": version["config"], "findings": analysis["findings"],
            "evidence": agent_evidence(analysis["evidence"]), "thresholds": analysis["thresholds"],
            "baseline_summary": report["summary"], "case_usage": [{"cost": c.get("cost")} for c in report["cases"]],
            "max_strategies": request.max_strategies})
        strategy_id = uid()
        record = {"analysis_id": analysis_id, "evaluation_id": analysis["evaluation_id"],
                  "agent_id": analysis["agent_id"], "config_version_id": analysis["config_version_id"],
                  "dataset_id": analysis["dataset_id"], "status": "running", "engine": self._analysis_engine(),
                  "started_at": now().isoformat(), "max_strategies": request.max_strategies}
        with self.store.transaction():
            self.store.put("StrategyPlan", record, id=strategy_id, links=[(analysis_id, "analysis"),
                (analysis["evaluation_id"], "evaluation"), (analysis["config_version_id"], "configuration")])
        try:
            result = self.ai.plan_strategy(payload)
            result = StrategyReport.model_validate(self.redactor.clean(result.model_dump()))
            lookup = {finding["id"]: finding for finding in analysis["findings"]}
            if len(result.strategies) > request.max_strategies or (lookup and not result.strategies):
                raise IntegrationError("Strategy agent returned an invalid strategy count")
            base = RagConfig.model_validate(version["config"])
            addressed, required_metrics, operational = set(), set(report["metrics"]), set()
            category_metrics = {
                "latency": {"avg_latency", "max_step_latency"}, "cost": {"avg_cost", "max_step_cost"},
                "reliability": {"execution_success_rate"}, "repeated_calls": {"repeated_call_count"},
                "retrieval_quality": {"context_precision", "context_recall", "retrieval_nonempty_rate"},
                "answer_quality": {"exact_match", "string_presence", "faithfulness", "factual_correctness"}, "evaluation_gap": {"scored_case_coverage"},
                "observability_gap": {"trace_coverage", "internal_trace_coverage"}}
            lower_is_better = {"avg_latency", "max_step_latency", "avg_cost", "max_step_cost", "repeated_call_count"}
            for strategy in result.strategies:
                if not set(strategy.finding_ids) <= lookup.keys():
                    raise IntegrationError("Strategy agent referenced an unknown finding")
                addressed.update(strategy.finding_ids)
                if strategy.proposed_config is not None and (strategy.change_scope != "configuration" or strategy.proposed_config == base):
                    raise IntegrationError("Strategy configuration must be a distinct configuration proposal")
                if any(not category_metrics[lookup[key]["category"]] & {c.metric for c in strategy.acceptance_criteria}
                       for key in strategy.finding_ids):
                    raise IntegrationError("Strategy criteria do not measure the referenced bottleneck")
                for criterion in strategy.acceptance_criteria:
                    if criterion.operator != ("lte" if criterion.metric in lower_is_better else "gte"):
                        raise IntegrationError("Strategy criterion has the wrong improvement direction")
                    if criterion.metric in ("exact_match", "string_presence", "faithfulness", "context_precision", "context_recall", "factual_correctness"):
                        required_metrics.add(criterion.metric)
                    else:
                        operational.add(criterion.metric)
                    if criterion.metric not in lower_is_better and criterion.target > 1:
                        raise IntegrationError("Strategy rate target must be between zero and one")
            dataset = self.store.get("BenchmarkDataset", report["dataset_id"])
            needs_references = bool(required_metrics - {"faithfulness"}) and any(not c.get("reference") for c in dataset["cases"])
            limitations = list(analysis["limitations"]) + result.limitations
            if agent["active_version"] != analysis["config_version_id"]:
                limitations.append("The active configuration has changed. Rebaseline before applying any proposed strategy.")
            if needs_references:
                limitations.append("Additional metrics require reference answers. Create a labeled dataset revision and rerun both baseline and candidate on that same revision.")
            record.update(status="proposed", summary=result.summary,
                strategies=[{"id": f"s{index + 1}", **s.model_dump()} for index, s in enumerate(result.strategies)],
                unaddressed_finding_ids=sorted(lookup.keys() - addressed), limitations=limitations,
                baseline_is_current=agent["active_version"] == analysis["config_version_id"],
                validation_plan={"dataset_id": analysis["dataset_id"], "baseline_evaluation_id": analysis["evaluation_id"],
                    "baseline_config_version_id": analysis["config_version_id"], "metrics": sorted(required_metrics),
                    "operational_checks": sorted(operational), "reference_dataset_revision_required": needs_references,
                    "compare_per_case": True, "required_score_coverage": 1, "no_regression_metrics": report["metrics"],
                    "require_execution_success_no_regression": True,
                    "require_current_baseline_before_activation": True, "human_review_required": True},
                finished_at=now().isoformat())
            with self.store.transaction():
                self.store.update("StrategyPlan", strategy_id, record)
            return {"id": strategy_id, **record}
        except Exception:
            record.update(status="failed", error="strategy_generation_failed", finished_at=now().isoformat())
            with self.store.transaction():
                self.store.update("StrategyPlan", strategy_id, record)
            raise
