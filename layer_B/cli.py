"""Interactive review and replay CLI."""
import argparse
import json
from pathlib import Path
from .models import Config, Decision, ReplayRequest
from .service import Service

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--db")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("clusters")
    for name in ("inspect", "diagnose", "propose", "evaluate", "edit", "decide"):
        q = sub.add_parser(name)
        q.add_argument("id")
        if name == "edit":
            q.add_argument("config", type=Path)
    args = p.parse_args()
    s = Service(path=args.db)
    try:
        if args.command == "clusters":
            result = s.clusters()
        elif args.command == "inspect":
            result = s.inspect(args.id)
        elif args.command == "diagnose":
            result = s.diagnose(args.id)
        elif args.command == "propose":
            result = s.propose(args.id)
        elif args.command == "evaluate":
            result = s.replay(args.id, ReplayRequest())
        elif args.command == "edit":
            result = s.edit(args.id, Config.model_validate_json(args.config.read_text(encoding="utf-8")))
        else:
            print(json.dumps(s.inspect(args.id), indent=2))
            action = input("Decision (approve/request_changes/reject): ").strip()
            reviewer = input("Reviewer: ").strip()
            comment = input("Comment: ").strip()
            result = s.decide(args.id, Decision(action=action, reviewer=reviewer, comment=comment))
        print(json.dumps(result, indent=2, default=str))
    finally:
        s.store.close()

if __name__ == "__main__":
    main()

