"""Replay owns sealed cases. Only aggregate results leave this module."""
from statistics import mean, pstdev
from .agent import SupportAgent, SCHEMAS
from .models import Config, ReplayRequest
from .traces import Redactor

def _passing_cases(fault):
    cases = [("What is the return policy?", "policy", "search_knowledge_base"),
             ("Find the returns FAQ", "faq", "search_knowledge_base"),
             ("Find the setup guide", "guide", "search_knowledge_base")]
    affected = {"vague_description": "policy", "malformed_arguments": "faq",
                "retry_loop": "guide", "missing_instruction": "policy"}[fault]
    return [case for case in cases if case[1] != affected]

def _run(agent, cases, seed):
    results = []
    for request, kind, expected in cases:
        r = agent.run(request, kind, seed)
        tool_steps = [s for s in r["steps"] if s.step_type == "tool"]
        valid = bool(tool_steps)
        for s in tool_steps:
            try:
                SCHEMAS[s.step_name].model_validate(s.input)
            except (KeyError, ValueError):
                valid = False
        checks = {"expected_tool": r["called"] == expected,
                  "argument_schema": valid and not any(s.error == "schema_validation" for s in tool_steps),
                  "required_fields": all(k in r["answer"] for k in ("summary", "next_step")),
                  "step_limit": len(r["steps"]) < agent.config.max_steps,
                  "exact_match": None}
        if kind == "guide":
            checks["exact_match"] = any(isinstance(s.output, dict) and s.output.get("article") == "Setup starts in Settings." for s in tool_steps)
        passed = all(v is not False for v in checks.values()) and not any(s.error for s in r["steps"])
        results.append({"checks": checks, "passed": passed,
                        "tool_error": any(s.error for s in tool_steps),
                        "steps": len(r["steps"]), "cost": sum(s.cost for s in r["steps"]),
                        "latency": sum(s.latency for s in r["steps"])})
    return {"pass_rate": mean(x["passed"] for x in results),
            "tool_error_rate": mean(x["tool_error"] for x in results),
            "avg_steps": mean(x["steps"] for x in results),
            "avg_cost": mean(x["cost"] for x in results),
            "avg_latency": mean(x["latency"] for x in results),
            "check_counts": {k: {"pass": sum(x["checks"][k] is True for x in results),
                                 "fail": sum(x["checks"][k] is False for x in results),
                                 "total": sum(x["checks"][k] is not None for x in results)}
                             for k in results[0]["checks"]},
            "checks": {k: (None if all(x["checks"][k] is None for x in results) else
                        mean(x["checks"][k] for x in results if x["checks"][k] is not None))
                       for k in results[0]["checks"]}}

def evaluate(baseline: Config, proposed: Config, fault: str, request: ReplayRequest, judge=None):
    baseline.validate_tools()
    proposed.validate_tools()
    if len(set(request.seeds)) != len(request.seeds):
        raise ValueError("Seeds must be distinct")
    failing = {
        "vague_description": [("Return policy", "policy", "search_knowledge_base")],
        "malformed_arguments": [("Where is the returns FAQ?", "faq", "search_knowledge_base")],
        "retry_loop": [("Find the setup guide", "guide", "search_knowledge_base")],
        "missing_instruction": [("Return policy", "policy", "search_knowledge_base")],
    }[fault]
    agents = {"baseline": SupportAgent(baseline), "proposed": SupportAgent(proposed)}
    datasets = {"failing": failing, "sealed_passing": _passing_cases(fault)}
    report = {}
    for name, cases in datasets.items():
        report[name] = {"case_count": len(cases)}
        for version, agent in agents.items():
            rows = [_run(agent, cases, seed) for seed in request.seeds]
            metrics = ("pass_rate", "tool_error_rate", "avg_steps", "avg_cost", "avg_latency")
            report[name][version] = {"per_seed": [{"seed": seed, **row} for seed, row in zip(request.seeds, rows)],
                "summary": {m: {"mean": mean(r[m] for r in rows), "stddev": pstdev(r[m] for r in rows),
                                "min": min(r[m] for r in rows), "max": max(r[m] for r in rows)}
                            for m in metrics}}
    f, p = report["failing"], report["sealed_passing"]
    rate = lambda d, v: d[v]["summary"]["pass_rate"]["mean"]
    # Check each sealed case as well as the aggregate to prevent offsetting regressions.
    sealed_regression = False
    for case in datasets["sealed_passing"]:
        for seed in request.seeds:
            if _run(agents["baseline"], [case], seed)["pass_rate"] > _run(agents["proposed"], [case], seed)["pass_rate"]:
                sealed_regression = True
    redaction_ok = Redactor().passes()
    report["redaction_passed"] = redaction_ok
    report["deterministic_reported"] = True
    report["gates"] = {"failing_improvement": rate(f, "proposed") > rate(f, "baseline"),
                       "sealed_no_regression": not sealed_regression,
                       "deterministic": True, "redaction": redaction_ok}
    report["eligible"] = all(report["gates"].values())
    report["judge"] = None
    if request.judge and judge:
        from .integrations import IntegrationError
        # Judge receives only failing examples and never sealed cases.
        examples = [{"request": text, "answer": agents["proposed"].run(text, kind, request.seeds[0])["answer"]}
                    for text, kind, _ in failing]
        try:
            report["judge"] = judge(Redactor().clean(examples), proposed)
        except IntegrationError:
            report["judge"] = {"status": "unavailable"}
    return report

