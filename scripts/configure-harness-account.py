"""Configure the local WSL Harness through its supported API, without logging keys."""
import json
import subprocess
from pathlib import Path

from dotenv import dotenv_values


def main():
    root = Path(__file__).resolve().parents[1]
    values = dotenv_values(root / ".env")
    key = values.get("AGNES_API_KEY")
    if not key:
        raise SystemExit("Set AGNES_API_KEY in the local .env first.")
    harness = Path.home() / "src/agnes-harness/agnes.mjs"
    node = Path.home() / ".local/share/mise/installs/node/24.20.0/bin/node"

    def api(method, payload=None):
        command = [str(node), str(harness), "api", "_agnes/v1/" + method, "--json"]
        if payload is not None:
            command += ["--params", "-"]
        result = subprocess.run(command, input=None if payload is None else json.dumps(payload),
                                capture_output=True, text=True, cwd=root)
        if result.returncode:
            safe_error = (result.stderr or result.stdout).replace(key, "[redacted]")
            raise SystemExit(f"Harness {method} failed; exit {result.returncode}: {safe_error[:1500]}")
        return json.loads(result.stdout)

    snapshot = api("config.get")
    if snapshot.get("accounts"):
        raise SystemExit("Harness already has accounts; inspect Settings > Models before changing them.")
    # The declared model tariff lets Harness settle side calls from token usage.
    # Agnes publishes these USD-per-million list rates at
    # https://www.agnes-ai.com/en/docs/agnes-30-flash (checked 2026-12-29).
    # Cache writes use the ordinary input rate for the accounting estimate.
    model = {"id": "agnes-3.0-flash", "name": "Agnes 3.0 Flash",
             "contextWindow": 200000, "maxTokens": 65536,
             "cost": {"input": 0.05, "output": 0.15, "cacheRead": 0.005, "cacheWrite": 0.05}}
    settings = {"providerId": "openai-compatible",
                "baseUrl": values.get("AGNES_API_BASE_URL") or "https://apihub.agnes-ai.com/v1",
                "apiKey": key, "accountId": "kernelbench-flash", "label": "KernelBench Agnes Flash",
                "model": model["id"], "modelSelection": [model["id"]], "models": [model]}
    tested = api("config.test", settings)
    models = [model["id"] for model in tested.get("models", [])]
    if not tested.get("verified") or "agnes-3.0-flash" not in models:
        raise SystemExit("Agnes account did not verify access to agnes-3.0-flash.")
    saved = api("config.save", {**settings, "makeDefault": True, "expectedRevision": snapshot["revision"]})
    print(json.dumps({"configured": saved.get("configured"), "effect": saved.get("effect"),
                      "account_ids": [account["accountId"] for account in saved.get("accounts", [])]}, indent=2))


if __name__ == "__main__":
    main()
