"""Offline end-to-end demonstration. Run with python -m layer_B.demo."""
import argparse
import json
import tempfile
from pathlib import Path
from .agent import FAULTS, SupportAgent, inject_fault, make_trace
from .models import Decision, ReplayRequest
from .integrations import LocalIntelligence
from .service import Service

REQUESTS = {"ambiguous_instruction": ("Return policy", "policy"),
            "malformed_output": ("Where is the returns FAQ?", "faq"),
            "retry_loop": ("Find the setup guide", "guide"),
            "missing_instruction": ("Return policy", "policy")}

def run(path, live=False):
    s = Service(path=path) if live else Service(path=path, ai=LocalIntelligence(), offline=True)
    try:
        for fault in FAULTS:
            config = inject_fault(fault)
            agent_id = "support-" + fault
            s.register(agent_id, config)
            agent = SupportAgent(config)
            for seed in range(3):
                request, kind = REQUESTS[fault]
                trace = make_trace(agent.run(request, kind, seed))
                trace.agent_id = agent_id
                s.ingest(trace)
        results = []
        for c in s.clusters(sync=False):
            d = s.diagnose(c["id"])
            p = s.propose(d["id"])
            ev = s.replay(p["id"], ReplayRequest(judge=True))
            if not ev["eligible"]:
                raise RuntimeError("Demo patch failed acceptance")
            if live:
                print(s.inspect(p["id"]))
                reviewer = input("Reviewer (empty to stop): ").strip()
                if not reviewer or input("Approve this live version? [yes/no]: ").strip() != "yes":
                    raise RuntimeError("Live approval declined")
                decision = s.decide(p["id"], Decision(reviewer=reviewer, action="approve"))
            else:
                # Explicit synthetic reviewer for this isolated demonstration only.
                decision = s.decide(p["id"], Decision(reviewer="demo-reviewer", action="approve",
                    comment="Simulated human approval for offline demonstration"))
            results.append({"fault": d["fault_category"], "frequency": c["frequency"],
                "baseline": ev["failing"]["baseline"]["summary"]["pass_rate"]["mean"],
                "proposed": ev["failing"]["proposed"]["summary"]["pass_rate"]["mean"],
                "eligible": ev["eligible"], "version": decision["version_id"]})
        return {"results": results, "playbook_entries": len(s.store.list("Playbook"))}
    finally:
        s.store.close()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", help="New SQLite path to retain demo history")
    parser.add_argument("--live", action="store_true", help="Use configured integrations and require interactive approval")
    args = parser.parse_args()
    if args.db:
        if Path(args.db).exists():
            parser.error("--db must name a new file")
        print(json.dumps(run(args.db, args.live), indent=2))
    else:
        with tempfile.TemporaryDirectory() as d:
            print(json.dumps(run(Path(d) / "demo.sqlite3", args.live), indent=2))

if __name__ == "__main__":
    main()

