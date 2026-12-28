"""Turn pinned benchmark results and trace observations into a bounded evidence catalogue."""
import json
import math
from collections import defaultdict
from datetime import datetime


def finite(value):
    try:
        result = float(value)
        return result if math.isfinite(result) and result >= 0 else None
    except (TypeError, ValueError):
        return None


def metadata(value):
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return {}
    return value if isinstance(value, dict) else {}


def normalize_observation(row, redactor):
    start, end = row.get("startTime"), row.get("endTime")
    duration = finite(row.get("latency"))
    if start and end:
        try:
            duration = finite((datetime.fromisoformat(end.replace("Z", "+00:00")) -
                               datetime.fromisoformat(start.replace("Z", "+00:00"))).total_seconds())
        except (ValueError, TypeError):
            pass
    meta = metadata(row.get("metadata"))
    cost = finite(row.get("totalCost", row.get("calculatedTotalCost")))
    if cost is None:
        cost = finite(meta.get("cost"))
    return {"id": row["id"], "trace_id": row["traceId"],
            "parent_id": row.get("parentObservationId"),
            "name": redactor.clean(str(row.get("name") or "unnamed")),
            "type": str(row.get("type") or "SPAN").upper(),
            "latency": duration, "cost": cost,
            "error": redactor.clean(str(row.get("statusMessage") or "observation_error")) if row.get("level") == "ERROR" else None,
            "input": redactor.clean(row.get("input")), "output": redactor.clean(row.get("output")),
            "steps": redactor.clean(meta.get("steps", []))}


def local_observations(trace):
    return [{"id": f"local-{index}", "trace_id": trace["trace_id"],
             "parent_id": None if index == 0 else "local-0", "name": step["step_name"],
             "type": step["step_type"].upper(), "latency": step["latency"],
             "cost": step["cost"], "error": step.get("error"),
             "input": step.get("input"), "output": step.get("output"), "steps": []}
            for index, step in enumerate(trace["steps"])]


def evidence_catalogue(report, cases, snapshots, request, redactor):
    evidence, limitations = [], []

    def add(category, source, metric, value=None, threshold=None, signal=False,
            trace_id=None, case_id=None, observation_id=None, step=None, detail=None):
        if len(evidence) >= 1000:
            return
        # Identifiers remain structural; free text is redacted before either agent sees it.
        detail = redactor.clean(detail)
        encoded = json.dumps(detail, default=str)
        if len(encoded) > 3000:
            detail = {"excerpt": encoded[:3000], "truncated": True}
        evidence.append({"id": f"e{len(evidence) + 1}", "category": category, "source": source,
            "metric": metric, "value": value, "threshold": threshold, "signal": bool(signal),
            "trace_id": trace_id, "case_id": case_id, "observation_id": observation_id,
            "step": redactor.clean(step), "detail": detail})

    total = len(report["cases"])
    for metric, aggregate in report["summary"].get("metrics", {}).items():
        coverage = aggregate["scored_cases"] / total if total else 0
        add("evaluation_gap", "baseline", "scored_case_coverage", coverage, 1, coverage < 1,
            detail={"metric": metric, "scored_cases": aggregate["scored_cases"], "total_cases": total})
        value = finite(aggregate.get("mean"))
        if value is not None:
            category = "retrieval_quality" if metric.startswith("context_") else "answer_quality"
            add(category, "baseline", metric, value, request.quality_threshold, value < request.quality_threshold,
                detail={"scope": "baseline aggregate", "coverage": coverage})
    for case in cases:
        identity = {"trace_id": case["trace_id"], "case_id": case["case_id"]}
        if case["status"] == "execution_failed":
            add("reliability", "baseline", "execution_success_rate", 0, 1, True,
                detail={"error": case["error"]}, **identity)
        if case["status"] == "evaluation_failed":
            add("evaluation_gap", "baseline", "scored_case_coverage", 0, 1, True,
                detail={"error": case["error"]}, **identity)
        add("latency", "baseline", "avg_latency", case["latency"], request.latency_budget_seconds,
            case["latency"] > request.latency_budget_seconds, **identity)
        if case.get("cost") is not None:
            add("cost", "baseline", "avg_cost", case["cost"], request.cost_budget,
                request.cost_budget is not None and case["cost"] > request.cost_budget, **identity)
        for metric, value in case["scores"].items():
            if value is not None:
                category = "retrieval_quality" if metric.startswith("context_") else "answer_quality"
                add(category, "baseline", metric, value, request.quality_threshold, value < request.quality_threshold,
                    detail=case.get("sample") if value < request.quality_threshold else None, **identity)
        if case.get("sample") is not None and not case["sample"].get("retrieved_contexts"):
            add("retrieval_quality", "baseline", "empty_retrieval", 1, 0, True, **identity)

    for snapshot in snapshots:
        source, trace_id = snapshot["source"], snapshot["trace_id"]
        observations = list(snapshot["observations"])
        if not snapshot["complete"] or not observations:
            add("observability_gap", source, "trace_coverage", 0, 1, True, trace_id=trace_id,
                detail={"reason": "trace missing" if not observations else "pagination limit reached"})
        # Untimed adapter steps travel in root metadata. Include these without
        # counting the same physical observation and metadata copy twice.
        fingerprints = {(o["name"], json.dumps(o.get("input"), sort_keys=True, default=str)) for o in observations if o.get("parent_id")}
        for root in list(observations):
            steps = root.get("steps")
            if not isinstance(steps, list):
                continue
            for index, step in enumerate(steps):
                if not isinstance(step, dict) or not step.get("step_name"):
                    continue
                fingerprint = (step["step_name"], json.dumps(step.get("input"), sort_keys=True, default=str))
                if fingerprint in fingerprints:
                    continue
                observations.append({"id": f"{root['id']}:step:{index}", "trace_id": trace_id,
                    "parent_id": root["id"], "name": step["step_name"], "type": str(step.get("step_type", "SPAN")).upper(),
                    "latency": finite(step.get("latency")), "cost": finite(step.get("cost")),
                    "error": step.get("error"), "input": step.get("input"), "output": step.get("output")})
        repeated = defaultdict(list)
        internal = [o for o in observations if o.get("parent_id")]
        if observations and not internal:
            add("observability_gap", source, "internal_trace_coverage", 0, 1, True, trace_id=trace_id,
                detail={"reason": "Only a root execution observation is available; internal timing is unknown"})
        for observation in observations:
            identity = {"trace_id": trace_id, "observation_id": observation["id"], "step": observation["name"]}
            if observation.get("error"):
                add("reliability", source, "observation_errors", 1, 0, True, detail={"error": observation["error"]}, **identity)
            if observation.get("latency") is not None:
                threshold = request.step_latency_budget_seconds if observation.get("parent_id") else request.latency_budget_seconds
                add("latency", source, "max_step_latency" if observation.get("parent_id") else "avg_latency", observation["latency"], threshold,
                    observation["latency"] > threshold, **identity)
            if observation.get("cost") is not None:
                add("cost", source, "max_step_cost" if observation.get("parent_id") else "avg_cost", observation["cost"], request.cost_budget,
                    request.cost_budget is not None and observation["cost"] > request.cost_budget, **identity)
            if observation["type"] in ("TOOL", "RETRIEVER", "RETRIEVAL"):
                repeated[(observation["name"], json.dumps(observation.get("input"), sort_keys=True, default=str))].append(observation["id"])
        for (name, _), ids in repeated.items():
            if len(ids) >= request.repeated_call_limit:
                add("repeated_calls", source, "repeated_call_count", len(ids), request.repeated_call_limit - 1, True,
                    trace_id=trace_id, step=name, detail={"observation_ids": ids})
    if len(cases) < total:
        limitations.append(f"Detailed trace evidence sampled {len(cases)} of {total} baseline cases; aggregate metrics cover the full baseline.")
    if len(evidence) == 1000:
        limitations.append("Evidence catalogue reached its 1000-record limit; later observations may be omitted.")
    limitations.append("Trace timing and quality scores show symptoms; causal explanations remain hypotheses until a candidate is tested.")
    return evidence, limitations


def agent_evidence(evidence):
    """Models cite short evidence handles; identifiers never need to be regenerated."""
    return [{k: v for k, v in item.items() if k not in ("trace_id", "case_id", "observation_id")}
            for item in evidence]
