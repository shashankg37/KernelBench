"""Exercise a seeded, isolated, offline AGNES service (not browser rendering).

Usage: python scripts/test-agnes-running.py --url http://127.0.0.1:4175
Requires the four support-* fault fixtures and LocalIntelligence, with no Langfuse.
Creates test drafts, decisions and approved versions in that disposable database.
"""
import argparse
import json
from urllib.request import Request, urlopen
from urllib.error import HTTPError


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    args = parser.parse_args()
    base = args.url.rstrip("/") + "/layer-b"
    checks = []

    def call(path, method="GET", body=None, expected=200):
        payload = None if body is None else json.dumps(body).encode()
        request = Request(base + path, data=payload, method=method,
                          headers={"Content-Type": "application/json"})
        try:
            with urlopen(request, timeout=60) as response:
                status, data = response.status, json.load(response)
        except HTTPError as error:
            status, data = error.code, json.load(error)
        assert status == expected, (method, path, status, expected, data)
        checks.append(f"{method} {path}: {status}")
        return data

    health = call("/health")
    assert health["intelligence"] == "LocalIntelligence" and health["langfuse"] == "local", \
        "This test requires an isolated offline service with no external providers."
    before = call("/workspace")
    assert not any(p["status"] == "approved" for p in before["patches"]), "Use a fresh fixture database."
    overview = call("/overview")
    assert overview["traces"] == 12
    faults = ("vague_description", "malformed_arguments", "retry_loop", "missing_instruction")
    version_ids = []
    for fault in faults:
        agent = "support-" + fault
        clusters = call("/clusters")
        cluster = next(c for c in clusters if c["agent_id"] == agent)
        detail = call("/clusters/" + cluster["id"])
        assert len(detail["traces"]) == 3
        diagnosis = call("/clusters/" + cluster["id"] + "/diagnose", "POST")
        patch = call("/diagnoses/" + diagnosis["id"] + "/patch", "POST")
        stale = call("/diagnoses/" + diagnosis["id"] + "/patch", "POST")
        path = "/patches/" + patch["id"]
        assert call(path)["original"] != patch["modified"]
        invalid = {**patch["modified"], "max_steps": patch["original"]["max_steps"] + 1}
        call(path, "PUT", invalid, expected=409)
        edited = {**patch["modified"], "system_prompt": patch["modified"]["system_prompt"] + " "}
        revision = call(path, "PUT", edited)
        assert revision["previous_patch"] == patch["id"]
        assert call(path)["status"] == "superseded"
        path = "/patches/" + revision["id"]
        call(path + "/decide", "POST", {"reviewer": "feature-test", "action": "request_changes", "comment": "Exercise revision flow"})
        revision = call(path, "PUT", edited)
        path = "/patches/" + revision["id"]
        call(path + "/evaluate", "POST", {"seeds": [101, 101]}, expected=409)
        evaluation = call(path + "/evaluate", "POST", {"seeds": [101, 202, 303], "judge": True})
        assert evaluation["eligible"] and all(evaluation["gates"].values())
        stored = call("/evaluations/" + evaluation["id"])
        assert stored["failing"]["case_count"] == 1 and stored["sealed_passing"]["case_count"] == 2
        assert stored["failing"]["proposed"]["per_seed"][0]["check_counts"]
        decision = call(path + "/decide", "POST", {"reviewer": "feature-test", "action": "approve", "comment": "Synthetic approval in isolated test database"})
        version_ids.append(decision["version_id"])
        assert call(path)["status"] == "approved"
        call(path, "PUT", edited, expected=409)
        call(path + "/decide", "POST", {"reviewer": "feature-test", "action": "approve"}, expected=409)
        assert call("/versions/" + decision["version_id"] + "/sync", "POST")["sync"] == "local"
        stale_path = "/patches/" + stale["id"]
        assert call(stale_path + "/evaluate", "POST", {"seeds": [101, 202]})["eligible"]
        call(stale_path + "/decide", "POST", {"reviewer": "feature-test", "action": "approve"}, expected=409)
        call(stale_path + "/decide", "POST", {"reviewer": "feature-test", "action": "reject", "comment": "Stale baseline"})

    snapshot = call("/workspace")
    assert len(snapshot["versions"]) == len(before["versions"]) + 4
    assert all(any(v["id"] == vid and v["sync"] == "local" for v in snapshot["versions"]) for vid in version_ids)
    assert len(call("/playbook")) == 4
    assert len(call("/approvals")) == 12
    assert call("/traces/sync", "POST")["source"] == "local"
    assert call("/traces/retry-exports", "POST")["status"] == "local"
    call("/clusters/not-present", expected=404)
    call("/patches/not-present", expected=404)
    print(json.dumps({"result": "passed", "http_checks": len(checks), "faults_tested": list(faults),
                      "approved_versions": len(version_ids), "external_calls": 0,
                      "browser_ui_tested": False}, indent=2))


if __name__ == "__main__":
    main()
