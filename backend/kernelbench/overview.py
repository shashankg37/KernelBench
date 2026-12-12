"""Dashboard read model, derived from the ledger without executing workloads."""
from __future__ import annotations

import math
import statistics
from datetime import datetime, timezone
from typing import Any


def summarize(runs: list[dict[str, Any]], playbook: dict[str, Any]) -> dict[str, Any]:
    summaries, failures, speedups = [], [], []
    verified = checks_passed = checks_total = tested_candidates = 0
    for run in runs:
        best = None
        run_verified = 0
        for candidate in run["candidates"]:
            evaluations = candidate.get("evaluations", [])
            latest = evaluations[-1] if evaluations else {}
            if latest.get("status") in {"passed", "failed_verification"}:
                tested_candidates += 1
                for result in latest.get("results", []):
                    for check in result.get("checks", []):
                        checks_total += 1
                        checks_passed += bool(check.get("passed"))
            if latest.get("status") == "passed":
                verified += 1
                run_verified += 1
                for result in latest.get("results", []):
                    speedup = result.get("speedup")
                    if isinstance(speedup, (int, float)) and math.isfinite(speedup) and speedup > 0:
                        speedups.append(speedup)
                        best = max(best or 0, speedup)
            for event in run["events"]:
                data = event["data"]
                if event["event_type"] == "candidate.evaluated" and data.get("candidate_id") == candidate["candidate_id"] and data.get("status") != "passed":
                    failures.append({"run_id": run["run_id"], "operator_id": run["spec"]["operator_id"],
                                     "candidate_id": candidate["candidate_id"], "status": data.get("status"),
                                     "reason": str(data.get("reason", "Correctness verification failed"))[:400],
                                     "created_at": event["created_at"], "recovered": latest.get("status") == "passed"})
        summaries.append({"run_id": run["run_id"], "operator_id": run["spec"]["operator_id"],
                          "status": run["status"], "candidate_count": len(run["candidates"]),
                          "verified_kernels": run_verified, "best_speedup": best,
                          "created_at": run["events"][0]["created_at"], "updated_at": run["events"][-1]["created_at"],
                          "generated": any(e["event_type"] == "model.call" and e["data"].get("role") == "generator" for e in run["events"]),
                          "approved": bool(run["approvals"] and run["approvals"][-1]["decision"] == "approve")})
    summaries.sort(key=lambda item: item["updated_at"], reverse=True)
    failures.sort(key=lambda item: item["created_at"], reverse=True)
    rules = []
    for rule in playbook["rules"]:
        related = [event for event in playbook["events"] if event["rule_id"] == rule["rule_id"]]
        rules.append({"rule_id": rule["rule_id"], "pattern": rule["pattern"], "applies_when": rule["applies_when"],
                      "status": rule["status"], "updated_at": related[-1]["created_at"] if related else ""})
    rules.sort(key=lambda item: item["updated_at"], reverse=True)
    return {"as_of": datetime.now(timezone.utc).isoformat(), "total_runs": len(summaries),
            "verified_kernels": verified, "average_speedup": statistics.mean(speedups) if speedups else None,
            "correctness_pass_rate": checks_passed / checks_total * 100 if checks_total else None,
            "checks_passed": checks_passed, "checks_total": checks_total, "tested_candidates": tested_candidates,
            "runs": summaries, "recent_failures": failures[:5], "latest_rules": rules[:4],
            "active_rules": sum(rule["status"] == "active" for rule in rules)}
