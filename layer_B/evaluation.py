"""Replay owns sealed cases. Only aggregate results leave this module."""
from statistics import mean, pstdev
from .agent import SupportAgent, Answer
from .models import Config, ReplayRequest
from .traces import Redactor

def _passing_cases(fault):
    cases = [("What is the return policy?", "policy"),
             ("Find the returns FAQ", "faq"), ("Find the setup guide", "guide")]
    affected = {"ambiguous_instruction": "policy", "malformed_output": "faq",
                "retry_loop": "guide", "missing_instruction": "policy"}[fault]
    return [case for case in cases if case[1] != affected]

def _run(agent, cases, seed):
    results = []
    for request, kind in cases:
        r = agent.run(request, kind, seed)
        try:
            Answer.model_validate(r["answer"])
            valid = True
        except ValueError:
            valid = False
        checks = {"output_schema": valid,
                  "required_fields": all(k in r["answer"] for k in ("summary", "next_step")),
                  "step_limit": len(r["steps"]) < agent.config.max_steps,
                  "exact_match": r["answer"].get("summary") == "Setup starts in Settings." if kind == "guide" else None}
        passed = all(v is not False for v in checks.values()) and not any(s.error for s in r["steps"])
        results.append({"checks": checks, "passed": passed, "output_error": not valid,
                        "steps": len(r["steps"]), "cost": sum(s.cost for s in r["steps"]),
                        "latency": sum(s.latency for s in r["steps"])})
    return {"pass_rate": mean(x["passed"] for x in results),
            "output_error_rate": mean(x["output_error"] for x in results),
            "avg_steps": mean(x["steps"] for x in results),
            "avg_cost": mean(x["cost"] for x in results),
            "avg_latency": mean(x["latency"] for x in results),
            "checks": {k: (None if all(x["checks"][k] is None for x in results) else
                        mean(x["checks"][k] for x in results if x["checks"][k] is not None))
                       for k in results[0]["checks"]}}

def evaluate(baseline: Config, proposed: Config, fault: str, request: ReplayRequest, judge=None):
    baseline.validate_config()
    proposed.validate_config()
    if len(set(request.seeds)) != len(request.seeds):
        raise ValueError("Seeds must be distinct")
    failing = {
        "ambiguous_instruction": [("Return policy", "policy")],
        "malformed_output": [("Where is the returns FAQ?", "faq")],
        "retry_loop": [("Find the setup guide", "guide")],
        "missing_instruction": [("Return policy", "policy")],
    }[fault]
    agents = {"baseline": SupportAgent(baseline), "proposed": SupportAgent(proposed)}
    datasets = {"failing": failing, "sealed_passing": _passing_cases(fault)}
    report = {}
    for name, cases in datasets.items():
        report[name] = {}
        for version, agent in agents.items():
            rows = [_run(agent, cases, seed) for seed in request.seeds]
            metrics = ("pass_rate", "output_error_rate", "avg_steps", "avg_cost", "avg_latency")
            report[name][version] = {"per_seed": [{"seed": seed, **row} for seed, row in zip(request.seeds, rows)],
                "summary": {m: {"mean": mean(r[m] for r in rows), "stddev": pstdev(r[m] for r in rows)}
                            for m in metrics}}
    rate = lambda d, v: d[v]["summary"]["pass_rate"]["mean"]
    regression = any(_run(agents["baseline"], [case], seed)["pass_rate"] >
                     _run(agents["proposed"], [case], seed)["pass_rate"]
                     for case in datasets["sealed_passing"] for seed in request.seeds)
    report["redaction_passed"] = Redactor().passes()
    report["deterministic_reported"] = True
    report["eligible"] = (rate(report["failing"], "proposed") > rate(report["failing"], "baseline")
                          and not regression and report["redaction_passed"])
    report["judge"] = None
    if request.judge and judge:
        from .integrations import IntegrationError
        examples = [{"request": text, "answer": agents["proposed"].run(text, kind, request.seeds[0])["answer"]}
                    for text, kind in failing]
        try:
            report["judge"] = judge(Redactor().clean(examples), proposed)
        except IntegrationError:
            report["judge"] = {"status": "unavailable"}
    return report

