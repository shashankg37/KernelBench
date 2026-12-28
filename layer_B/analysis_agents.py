"""Data-driven local agents; production model roles use the same typed contracts."""
from collections import defaultdict
from statistics import mean

from .analysis_models import BottleneckReport, Finding, StrategyReport, Strategy, AcceptanceCriterion
from .rag import RagConfig


class BottleneckAgent:
    def run(self, payload):
        groups = defaultdict(list)
        for item in payload["evidence"]:
            if item["signal"]:
                groups[item["category"]].append(item)
        descriptions = {
            "latency": ("Execution exceeds timing budget", "A slow retrieval, model call or external dependency may dominate execution. Inspect the cited step timings before changing it."),
            "cost": ("Agent cost exceeds budget", "Context size, model selection or repeated execution may account for the observed cost."),
            "reliability": ("Agent execution or tool failures", "Endpoint, tool schema, dependency availability or retry policy may explain the recorded errors."),
            "retrieval_quality": ("Retrieval quality needs improvement", "Retrieval coverage, ranking, filters or corpus coverage may be limiting the answer evidence."),
            "answer_quality": ("Answer quality below target", "Grounding instructions or use of retrieved evidence may be insufficient; low scores alone do not establish the cause."),
            "repeated_calls": ("Repeated identical retrieval or tool calls", "Retries, duplicate graph paths or a missing stop condition may be causing redundant work."),
            "evaluation_gap": ("Incomplete evaluation coverage", "Evaluator errors or missing scores prevent a complete quality assessment; this is not evidence of agent answer failure."),
            "observability_gap": ("Incomplete trace evidence", "Missing export data, pagination limits or absent internal instrumentation prevent a full bottleneck assessment.")}
        findings = []
        order = ("reliability", "evaluation_gap", "retrieval_quality", "answer_quality", "latency", "cost", "repeated_calls", "observability_gap")
        for category in order:
            items = groups.get(category, [])
            if not items:
                continue
            title, hypothesis = descriptions[category]
            findings.append(Finding(category=category, title=title,
                description="Observed threshold violations or missing evidence: " + "; ".join(
                    f"{item['id']} {item['metric']}={item['value']} (target/budget {item['threshold']})" for item in items[:5]),
                hypothesis=hypothesis, confidence=.7 if category in ("retrieval_quality", "answer_quality") else .9,
                priority="high" if category in ("reliability", "evaluation_gap", "answer_quality") else "medium",
                evidence_ids=[item["id"] for item in items[:100]], affected_step=next((i["step"] for i in items if i.get("step")), None)))
        return BottleneckReport(summary=f"Identified {len(findings)} bottleneck categories from recorded evidence."
            if findings else "No measured thresholds were violated in the available evidence; this does not prove the agent is optimal.",
            findings=findings, limitations=["Local analysis uses explicit thresholds and rules; causal explanations require validation."])


class StrategyAgent:
    def run(self, payload):
        config = RagConfig.model_validate(payload["config"])
        evidence = {item["id"]: item for item in payload["evidence"]}
        strategies = []
        for finding in payload["findings"][:payload["max_strategies"]]:
            category = finding["category"]
            items = [evidence[key] for key in finding["evidence_ids"]]
            proposed, scope = None, "agent_code"
            if category == "answer_quality":
                proposed = config.model_copy(deep=True)
                proposed.system_prompt += "\nGround factual claims in the retrieved context. If evidence is insufficient, state that explicitly."
                scope = "configuration"
                metric = next((i["metric"] for i in items if i["metric"] in ("exact_match", "string_presence", "faithfulness", "factual_correctness")), "faithfulness")
                actions = ["Review failing answers against their retrieved evidence.", "Test the proposed grounding instruction against the pinned dataset."]
                criteria = [(metric, "gte", payload["thresholds"]["quality_threshold"])]
            elif category == "retrieval_quality":
                metrics = {i["metric"] for i in items}
                if "empty_retrieval" in metrics:
                    actions = ["Inspect corpus coverage, filters and retrieval failures for the cited requests.",
                               "Ensure relevant requests return evidence; review empty retrievals rather than fabricating context."]
                    scope, criteria = "retrieval_index", [("retrieval_nonempty_rate", "gte", 1)]
                else:
                    metric = "context_recall" if "context_recall" in metrics else "context_precision"
                    proposed = config.model_copy(deep=True)
                    proposed.top_k = min(100, config.top_k + 2) if metric == "context_recall" else max(1, config.top_k - 1)
                    if proposed == config:
                        proposed, scope = None, "retrieval_index"
                    else:
                        scope = "configuration"
                    actions = ["Inspect relevance and corpus coverage for the cited retrieval failures.",
                               "Benchmark retrieval depth and ranking; retain only changes that improve quality without regression."]
                    criteria = [(metric, "gte", payload["thresholds"]["quality_threshold"])]
            elif category == "latency":
                actions = ["Profile the cited slow spans and distinguish provider time from local processing.",
                           "Test caching, batching or bounded parallelism only for independent operations; measure the candidate on the same cases."]
                current = payload["baseline_summary"]["avg_latency"]
                criteria = [("avg_latency", "lte", min(current * .8, payload["thresholds"]["latency_budget_seconds"]))]
                step_values = [i["value"] for i in items if i["metric"] == "max_step_latency"]
                if step_values:
                    criteria.append(("max_step_latency", "lte", min(max(step_values) * .8, payload["thresholds"]["step_latency_budget_seconds"])))
            elif category == "cost":
                actions = ["Inspect model usage and redundant context in the cited expensive executions.",
                           "Test a smaller context or lower-cost model while keeping quality regression checks enabled."]
                values = [case["cost"] for case in payload["case_usage"] if case["cost"] is not None]
                if values:
                    criteria = [("avg_cost", "lte", mean(values) * .8)]
                else:
                    # Some endpoints omit total usage while Langfuse still has span costs.
                    values = [i["value"] for i in items if i["metric"] in ("avg_cost", "max_step_cost")]
                    metric = "max_step_cost" if any(i["metric"] == "max_step_cost" for i in items) else "avg_cost"
                    criteria = [(metric, "lte", max(values) * .8)]
            elif category == "reliability":
                actions = ["Reproduce the cited error using the pinned inputs and validate tool argument schemas.",
                           "Correct the failing integration; apply bounded retries only to transient, retry-safe operations."]
                criteria = [("execution_success_rate", "gte", 1)]
            elif category == "repeated_calls":
                actions = ["Inspect why identical tool inputs recur; distinguish intentional retries from duplicate work.",
                           "Add a stop condition or per-run deduplication where appropriate, then replay the affected cases."]
                criteria = [("repeated_call_count", "lte", payload["thresholds"]["repeated_call_limit"] - 1)]
            elif category == "evaluation_gap":
                scope = "evaluator"
                actions = ["Inspect evaluator credentials, model responses and failed scoring cases.",
                           "Resolve the scoring failures and rerun the benchmark; do not treat missing scores as quality failures or successes."]
                criteria = [("scored_case_coverage", "gte", 1)]
            else:
                scope = "observability"
                actions = ["Check Langfuse export status, trace identity, MCP access and pagination coverage.",
                           "Instrument retrieval, generation and tool calls with the execution trace ID; rerun analysis after traces are available."]
                metrics = {i["metric"] for i in items}
                criteria = [(metric, "gte", 1) for metric in ("trace_coverage", "internal_trace_coverage") if metric in metrics]
            strategies.append(Strategy(title=f"Address: {finding['title']}", finding_ids=[finding["id"]],
                rationale=finding["hypothesis"], change_scope=scope, actions=actions, proposed_config=proposed,
                acceptance_criteria=[AcceptanceCriterion(metric=m, operator=op, target=target) for m, op, target in criteria],
                risks=["The proposed change may trade quality against latency or cost; verify all regression gates before activation."]))
        return StrategyReport(summary=f"Proposed {len(strategies)} strategies for review; no active configuration was changed.",
                              strategies=strategies, limitations=["Recommendations are hypotheses, not verified improvements."])
