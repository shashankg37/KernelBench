"""Start the WSL Harness with backend session authentication in process memory."""
import os
import shutil
import subprocess
from pathlib import Path

import httpx
from dotenv import dotenv_values


def main():
    root = Path(__file__).resolve().parents[1]
    env = {**os.environ, **{key: value for key, value in dotenv_values(root / ".env").items() if value is not None}}
    base = env.get("KERNELBENCH_API_URL", "http://127.0.0.1:8767")
    if not env.get("KERNELBENCH_API_TOKEN"):
        email = os.getenv("KERNELBENCH_LOGIN_EMAIL")
        password = os.getenv("KERNELBENCH_LOGIN_PASSWORD")
        if not email or not password:
            raise SystemExit("Set KERNELBENCH_LOGIN_EMAIL and KERNELBENCH_LOGIN_PASSWORD, or KERNELBENCH_API_TOKEN, in this process.")
        with httpx.Client(base_url=base) as client:
            response = client.post("/auth/login", json={"email": email, "password": password})
            if response.status_code != 200:
                raise SystemExit(f"KernelBench login failed: HTTP {response.status_code}")
            env["KERNELBENCH_API_TOKEN"] = next(iter(client.cookies.values()))
    # The daemon must never inherit a human review credential. Exchange it for
    # a workflow-only token, which the backend refuses on approval/auth routes.
    with httpx.Client(base_url=base) as client:
        response = client.post("/auth/workflow-token", headers={"Authorization": "Bearer " + env["KERNELBENCH_API_TOKEN"]})
        if response.status_code != 200:
            raise SystemExit(f"Could not obtain a workflow credential: HTTP {response.status_code}")
        env["KERNELBENCH_API_TOKEN"] = response.json()["token"]
    env.pop("KERNELBENCH_LOGIN_PASSWORD", None)
    env.pop("KERNELBENCH_LOGIN_EMAIL", None)
    workflow_token = env["KERNELBENCH_API_TOKEN"]
    env = {key: value for key, value in env.items()
           if not any(word in key.upper() for word in ("TOKEN", "SECRET", "PASSWORD", "API_KEY", "DATABASE_URL"))}
    env["KERNELBENCH_API_TOKEN"] = workflow_token
    workspace = Path(env.get("KERNELBENCH_HARNESS_WORKSPACE", str(Path.home() / "workspaces/kernelbench-demo")))
    workspace.mkdir(parents=True, exist_ok=True)
    plugin = workspace / ".agh/plugins/optimization"
    if workspace != root:
        shutil.copytree(root / ".agh/plugins/optimization", plugin, dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns("node_modules", "dist"))
    node = Path.home() / ".local/share/mise/installs/node/24.20.0/bin/node"
    cli = Path.home() / "src/agnes-harness/agnes.mjs"
    subprocess.run(["bash", str(plugin / "scripts/link-harness-deps.sh"), str(cli.parent)], check=True)

    def command(*args):
        subprocess.run([str(node), str(cli), *args], cwd=workspace, env=env, check=True)

    command("daemon", "start", "--workspace", str(workspace))
    command("dev", str(plugin))
    command("serve", "--cwd", str(workspace), "--port", "4177")


if __name__ == "__main__":
    main()
