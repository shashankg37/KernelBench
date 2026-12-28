"""Offline end-to-end demonstration. Run with python -m layer_B.demo."""
import argparse
import json
from .agent import FAULTS, SupportAgent, inject_fault, make_trace
from .models import Decision, ReplayRequest
from .integrations import LocalIntelligence
from .service import Service

REQUESTS = {"vague_description": ("Return policy", "policy"),
            "malformed_arguments": ("Where is the returns FAQ?", "faq"),
            "retry_loop": ("Find the setup guide", "guide"),
            "missing_instruction": ("Return policy", "policy")}

def run(database_url=None, live=False):
    s = Service(database_url=database_url) if live else Service(database_url=database_url, ai=LocalIntelligence(), offline=True)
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
    parser.add_argument("--database-url", help="PostgreSQL connection URL (defaults to LAYER_B_DATABASE_URL or DATABASE_URL)")
    parser.add_argument("--live", action="store_true", help="Use configured integrations and require interactive approval")
    args = parser.parse_args()
    print(json.dumps(run(args.database_url, args.live), indent=2))

if __name__ == "__main__":
    main()

