"""Exercise the running frontend bridge without fabricating GPU evidence."""
import json
import secrets
from pathlib import Path

import httpx


def main():
    with httpx.Client(base_url="http://127.0.0.1:4174/api", timeout=30) as client:
        credentials = {"email": f"demo-{secrets.token_hex(4)}@example.test", "password": secrets.token_urlsafe(24)}
        response = client.post("/auth/register", json=credentials)
        response.raise_for_status()
        ready = client.get("/ready")
        ready.raise_for_status()
        created = client.post("/runs", json={
            "operator_id": "local-modal-demo",
            "reference_code": "def reference(x): return x",
            "shapes": [{"shape": [1024], "seed": 7}],
        })
        created.raise_for_status()
        run_id = created.json()["run_id"]
        submitted = client.post(f"/runs/{run_id}/candidates", json={
            "code": "@triton.jit\ndef _copy(X, Y, N: tl.constexpr, BLOCK: tl.constexpr):\n    i = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)\n    tl.store(Y + i, tl.load(X + i, mask=i < N, other=0), mask=i < N)\n\ndef kernel(x):\n    y = torch.empty_like(x)\n    _copy[(triton.cdiv(x.numel(), 256),)](x, y, x.numel(), 256)\n    return y\n",
            "strategy_note": "Manually supplied identity kernel for connectivity verification; no model generation claimed.",
        })
        submitted.raise_for_status()
        candidate_id = submitted.json()["candidate_id"]
        evaluated = client.post(f"/runs/{run_id}/candidates/{candidate_id}/evaluate")
        replay = client.get(f"/runs/{run_id}/replay")
        replay.raise_for_status()
        report = {"run_id": run_id, "candidate_id": candidate_id, "readiness": ready.json(),
                  "submission": submitted.json(), "evaluation_http_status": evaluated.status_code,
                  "evaluation": evaluated.json(), "replay": replay.json()}
        Path("artifacts/local-demo-result.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(json.dumps({"run_id": run_id, "evaluation_status": evaluated.status_code, "evaluation": evaluated.json(), "replay_verified": True}, indent=2))
        client.post("/auth/logout")


if __name__ == "__main__":
    main()
