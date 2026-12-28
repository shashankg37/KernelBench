from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from .config import Settings
from .ledger import Ledger, RunNotFoundError
from .models import ApprovalRequest, CandidateSubmission, RunSpec


def _request(method: str, path: str, payload: dict | None = None) -> dict:
    settings = Settings.from_env()
    base = f"http://{settings.api_host}:{settings.api_port}"
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if token := os.getenv("KERNELBENCH_API_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"
    request = Request(base + path, data=body, method=method, headers=headers)
    try:
        with urlopen(request, timeout=900) as response:
            return json.loads(response.read())
    except HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        raise SystemExit(f"Backend returned HTTP {error.code}: {detail}") from error
    except URLError as error:
        raise SystemExit("Backend API is unavailable. Start it with `kernelbench serve`.") from error


def _load(path: str) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="kernelbench", description="KernelBench backend CLI")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("serve", help="Run the local API")
    commands.add_parser("ready", help="Check configured model roles and Colab T4 worker readiness")
    run = commands.add_parser("run", help="Create or inspect a run")
    run_actions = run.add_subparsers(dest="action", required=True)
    create = run_actions.add_parser("create")
    create.add_argument("--spec", required=True, help="Path to a JSON RunSpec")
    show = run_actions.add_parser("show")
    show.add_argument("run_id")
    replay = run_actions.add_parser("replay")
    replay.add_argument("run_id")
    candidate = commands.add_parser("candidate", help="Submit or evaluate a candidate")
    candidate_actions = candidate.add_subparsers(dest="action", required=True)
    submit = candidate_actions.add_parser("submit")
    submit.add_argument("run_id")
    submit.add_argument("--code", required=True)
    submit.add_argument("--model", default="agnes-3.0-flash")
    submit.add_argument("--strategy", default="")
    evaluate = candidate_actions.add_parser("evaluate")
    evaluate.add_argument("run_id")
    evaluate.add_argument("candidate_id")
    approval = commands.add_parser("approve", help="Record a human decision")
    approval.add_argument("run_id")
    approval.add_argument("decision", choices=["approve", "revise", "reject"])
    approval.add_argument("--candidate-id")
    approval.add_argument("--reviewer", default="local-user")
    approval.add_argument("--note", default="")
    playbook = commands.add_parser("playbook", help="Inspect and validate versioned optimization rules")
    playbook_actions = playbook.add_subparsers(dest="action", required=True)
    show_rules = playbook_actions.add_parser("show")
    show_rules.add_argument("--active-only", action="store_true")
    propose = playbook_actions.add_parser("propose")
    propose.add_argument("--file", required=True, help="JSON with evidence_run_ids and rules")
    validate = playbook_actions.add_parser("validate")
    validate.add_argument("--file", required=True, help="JSON with rule_id and held-out control/enabled run pairs")
    return parser


def main() -> None:
    args = _parser().parse_args()
    if args.command == "serve":
        import uvicorn

        settings = Settings.from_env()
        uvicorn.run("kernelbench.api:app", host=settings.api_host, port=settings.api_port)
        return
    if args.command == "ready":
        readiness = Settings.from_env().readiness()
        print(json.dumps(readiness, indent=2))
        if not readiness["ready"]:
            raise SystemExit(1)
        return
    if args.command == "run" and args.action == "create":
        spec = RunSpec.model_validate(_load(args.spec))
        print(json.dumps(_request("POST", "/runs", spec.model_dump(mode="json")), indent=2))
        return
    if args.command == "run" and args.action == "show":
        print(json.dumps(_request("GET", f"/runs/{args.run_id}"), indent=2))
        return
    if args.command == "run" and args.action == "replay":
        print(json.dumps(_request("GET", f"/runs/{args.run_id}/replay"), indent=2))
        return
    if args.command == "candidate" and args.action == "submit":
        payload = CandidateSubmission(
            code=Path(args.code).read_text(encoding="utf-8"),
            source_model=args.model,
            strategy_note=args.strategy,
        )
        print(json.dumps(_request("POST", f"/runs/{args.run_id}/candidates", payload.model_dump()), indent=2))
        return
    if args.command == "candidate" and args.action == "evaluate":
        print(json.dumps(_request("POST", f"/runs/{args.run_id}/candidates/{args.candidate_id}/evaluate"), indent=2))
        return
    if args.command == "approve":
        payload = ApprovalRequest(
            decision=args.decision,
            candidate_id=args.candidate_id,
            reviewer=args.reviewer,
            note=args.note,
        )
        print(json.dumps(_request("POST", f"/runs/{args.run_id}/approval", payload.model_dump(mode="json")), indent=2))
        return
    if args.command == "playbook" and args.action == "show":
        include_inactive = "false" if args.active_only else "true"
        print(json.dumps(_request("GET", f"/playbook?include_inactive={include_inactive}"), indent=2))
        return
    if args.command == "playbook" and args.action == "propose":
        print(json.dumps(_request("POST", "/playbook/proposals", _load(args.file)), indent=2))
        return
    if args.command == "playbook" and args.action == "validate":
        print(json.dumps(_request("POST", "/playbook/validate", _load(args.file)), indent=2))
        return
    raise SystemExit("Unknown command")


if __name__ == "__main__":
    main()
