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
    settings = {"providerId": "agnes-ai", "baseUrl": values.get("AGNES_API_BASE_URL") or "https://apihub.agnes-ai.com/v1",
                "apiKey": key, "accountId": "kernelbench-agnes", "label": "KernelBench Agnes"}
    tested = api("config.test", {name: settings[name] for name in ("providerId", "baseUrl", "apiKey")})
    models = [model["id"] for model in tested.get("models", [])]
    if not tested.get("verified") or "agnes-3.0-flash" not in models:
        raise SystemExit("Agnes account did not verify access to agnes-3.0-flash.")
    saved = api("config.save", {**settings, "model": "agnes-3.0-flash", "expectedRevision": snapshot["revision"]})
    print(json.dumps({"configured": saved.get("configured"), "effect": saved.get("effect"),
                      "account_ids": [account["accountId"] for account in saved.get("accounts", [])]}, indent=2))


if __name__ == "__main__":
    main()
