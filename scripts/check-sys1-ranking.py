"""Exercise live GPU evaluation -> Harness Sys1 ranking -> replay, without approval.

Run against an authenticated local backend. --run-id resumes saved GPU evidence
and does not repeat evaluations. Exit 2 means benchmark/fallback worked but a
real Sys1 ranking is still unverified (for example, provider quota is exhausted).
"""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import secrets
import statistics

import httpx


CANDIDATE = """import torch
import triton
import triton.language as tl

@triton.jit
def _relu(X, Y, N: tl.constexpr, BLOCK: tl.constexpr):
    i = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)
    value = tl.load(X + i, mask=i < N, other=0.0)
    result = tl.maximum(value * 2.0 + 1.0, 0.0)
    tl.store(Y + i, result, mask=i < N)

def kernel(x):
    y = torch.empty_like(x)
    _relu[(triton.cdiv(x.numel(), BLOCK_SIZE),)](x, y, x.numel(), BLOCK_SIZE)
    return y
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8767")
    parser.add_argument("--output", default="artifacts/sys1-ranking-e2e.json")
    parser.add_argument("--run-id")
    parser.add_argument("--reevaluate", action="store_true", help="Re-evaluate the first candidate when resuming, to trigger fresh ranking")
    args = parser.parse_args()
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with httpx.Client(base_url=args.base_url, timeout=1500) as client:
        client.post("/auth/register", json={"email": f"ranking-{secrets.token_hex(6)}@example.test",
            "password": secrets.token_urlsafe(32)}).raise_for_status()
        def get(path):
            response = client.get(path)
            response.raise_for_status()
            return response.json()
        def post(path, payload):
            response = client.post(path, json=payload)
            response.raise_for_status()
            return response.json()
        readiness = get("/ready")
        assert readiness["checks"]["sys1"]["enabled"] is True
        if args.run_id:
            run_id = args.run_id
        else:
            run_id = post("/runs", {"operator_id": "sys1-live-ranking-check",
                "reference_code": "import torch\n\ndef reference(x):\n    return torch.relu(x * 2.0 + 1.0)\n",
                "shapes": [{"shape": [1025], "seed": 11}, {"shape": [65537], "seed": 17},
                           {"shape": [1048576], "seed": 23}],
                "iteration_budget": 1, "warmup_ms": 10, "benchmark_repetitions": 20,
                "model_routes": {"generator": "manual-test-fixtures", "planner": "primary",
                                 "sys1": "account-kernelbench-sys1"}})["run_id"]
            for block in [256, 1024]:
                candidate = post(f"/runs/{run_id}/candidates", {"code": CANDIDATE.replace("BLOCK_SIZE", str(block)),
                    "strategy_note": f"Manually supplied test kernel, block {block}; no model generation claimed."})
                assert candidate["gate"]["passed"]
        print(json.dumps({"phase": "created", "run_id": run_id}), flush=True)
        run = get(f"/runs/{run_id}")
        output.write_text(json.dumps({"run": run, "phase": "before_evaluation"}, indent=2))
        for index, candidate in enumerate(run["candidates"]):
            if candidate.get("evaluations") and not (args.reevaluate and index == 0):
                continue
            cid = candidate["candidate_id"]
            print(json.dumps({"phase": "evaluating", "candidate_id": cid}), flush=True)
            post(f"/runs/{run_id}/candidates/{cid}/evaluate", {})
            current = get(f"/runs/{run_id}")
            output.write_text(json.dumps({"run": current, "phase": "evaluating"}, indent=2))
            measured = next(c for c in current["candidates"] if c["candidate_id"] == cid)
            print(json.dumps({"phase": "evaluated", "candidate_id": cid,
                "status": measured["evaluations"][-1]["status"],
                "ranking_model": measured.get("sys1", {}).get("model")}), flush=True)
        run = get(f"/runs/{run_id}")
        replay = get(f"/runs/{run_id}/replay")
        assert run["candidates"] == replay["candidates"]
        assert not run["approvals"] and not replay["approvals"]
        assert run["status"] != "approved"
        assert len(run["candidates"]) == 2
        summary = []
        for candidate in run["candidates"]:
            evaluation = candidate["evaluations"][-1]
            assert evaluation["status"] == "passed" and evaluation.get("sandbox_id")
            assert all(case["passed"] and len(case["checks"]) == 3 for case in evaluation["results"])
            assert len(evaluation["results"]) == 3
            assert candidate.get("sys1")
            summary.append({"candidate_id": candidate["candidate_id"], "gpu": evaluation["gpu_name"],
                "sandbox_id": evaluation["sandbox_id"], "correctness_checks": 9,
                "median_speedup": statistics.median(case["speedup"] for case in evaluation["results"]),
                "ranking": candidate["sys1"]})
        events = run["events"]
        ranks = [i for i, event in enumerate(events) if event["event_type"] == "sys1.ranked"]
        evaluations = [i for i, event in enumerate(events) if event["event_type"] == "candidate.evaluated"]
        assert ranks and min(ranks) > min(evaluations) and max(ranks) > max(evaluations)
        token = post("/auth/workflow-token", {})["token"]
        with httpx.Client(base_url=args.base_url, headers={"Authorization": "Bearer " + token}) as workflow:
            refusal = workflow.post(f"/runs/{run_id}/approval", json={"candidate_id": summary[0]["candidate_id"],
                "decision": "approve", "reviewer": "automation-boundary-check"})
            assert refusal.status_code == 403
        assert get("/auth/me") and not get(f"/runs/{run_id}")["approvals"]
        real_sys1 = all(item["ranking"]["model"] == "agnes-sys1-1.0" for item in summary)
        report = {"checked_at": datetime.now(timezone.utc).isoformat(), "run_id": run_id,
            "real_gpu_benchmark": True, "real_sys1_ranking": real_sys1, "approval_credential_refused": True,
            "approvals": 0, "replay_verified": True, "summary": summary, "run": run}
        output.write_text(json.dumps(report, indent=2))
        print(json.dumps({key: value for key, value in report.items() if key != "run"}, indent=2), flush=True)
        client.post("/auth/logout")
        if not real_sys1:
            raise SystemExit(2)


if __name__ == "__main__":
    main()
