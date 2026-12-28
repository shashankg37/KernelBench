"""Enable the local Sys1 decision account through supported Harness APIs (WSL)."""
import argparse
import json
import math
from pathlib import Path
import subprocess
from dotenv import dotenv_values, set_key


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replace-credential", action="store_true", help="Replace the saved Sys1 credential from AGNES_API_KEY")
    parser.add_argument("--input-cost-per-million", type=float)
    parser.add_argument("--output-cost-per-million", type=float)
    args = parser.parse_args()
    rates = (args.input_cost_per_million, args.output_cost_per_million)
    if any(rate is not None for rate in rates) and (
            any(rate is None or not math.isfinite(rate) or rate < 0 for rate in rates)
            or args.output_cost_per_million != 0):
        parser.error("Supply both verified USD-per-million tariffs; native Sys1 admission requires output cost 0")
    root = Path(__file__).resolve().parents[1]
    values = dotenv_values(root / ".env")
    key = values.get("AGNES_API_KEY")
    if not key:
        raise SystemExit("AGNES_API_KEY is required to configure the Sys1 account")
    command = [str(Path.home() / ".local/share/mise/installs/node/24.20.0/bin/node"),
               str(Path.home() / "src/agnes-harness/agnes.mjs")]
    workspace = Path.home() / "workspaces/kernelbench-demo"
    def api(method, payload=None):
        result = subprocess.run(command + ["api", "_agnes/v1/" + method, "--json"]
            + (["--params", "-"] if payload is not None else []), cwd=workspace,
            input=None if payload is None else json.dumps(payload), capture_output=True, text=True, timeout=120)
        if result.returncode:
            safe = (result.stderr or result.stdout).replace(key, "[redacted]")
            raise RuntimeError(f"Harness {method} failed: {safe[:1200]}")
        return json.loads(result.stdout)
    snapshot = api("config.get")
    existing = next((account for account in snapshot.get("accounts", [])
                     if account["accountId"] == "kernelbench-sys1"), None)
    if existing:
        credential = existing["credentialRef"]
    else:
        credentials = api("admin.credentials.list")
        saved = next((item for item in credentials["items"] if item["label"] == "KernelBench Sys1"), None)
        credential = (saved or api("admin.credentials.create", {"label": "KernelBench Sys1", "value": key}))["id"]
    if args.replace_credential:
        api("admin.credentials.set", {"id": credential, "value": key})
    model = {"id": "agnes-sys1-1.0", "name": "Agnes Decision 1.0", "contextWindow": 8192, "maxTokens": 1024}
    previous = next((item for item in (existing or {}).get("models", []) if item["id"] == model["id"]), {})
    if previous.get("cost") is not None:
        model["cost"] = previous["cost"]
    if args.input_cost_per_million is not None:
        model["cost"] = {"input": args.input_cost_per_million, "output": args.output_cost_per_million,
                         "cacheRead": args.input_cost_per_million, "cacheWrite": args.input_cost_per_million}
    connection = {"providerId": "agnes-sys1", "accountId": "kernelbench-sys1",
        "baseUrl": values.get("AGNES_API_BASE_URL") or "https://apihub.agnes-ai.com/v1",
        "credentialRef": credential, "model": "agnes-sys1-1.0",
        "models": [model]}
    result = api("config.save", {**connection, "label": "KernelBench Sys1 ranking", "enabled": True,
                                 "expectedRevision": snapshot["revision"]})
    # A saved route remains useful when the provider is temporarily out of quota.
    try:
        tested = api("config.test", {name: connection[name] for name in
                      ("providerId", "accountId", "baseUrl", "credentialRef", "model")})
        verified = bool(tested.get("verified"))
    except RuntimeError:
        verified = False
    set_key(str(root / ".env"), "KERNELBENCH_SYS1_ENABLED", "true", quote_mode="never")
    set_key(str(root / ".env"), "AGNES_SYS1_ROUTE", "account-kernelbench-sys1", quote_mode="never")
    print(json.dumps({"sys1_probe_verified": verified, "sys1_enabled": True,
                      "route": "account-kernelbench-sys1", "tariff_configured": "cost" in model,
                      "configured": result.get("configured")}))


if __name__ == "__main__":
    main()
