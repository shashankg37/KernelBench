"""Replayable generation previews, kept separate from gated candidates."""
from __future__ import annotations


def project_generation_streams(events):
    streams = {}
    for event in events:
        data = event["data"]
        if event["event_type"] == "generation.progress":
            round_index = data["round_index"]
            previous = streams.get(round_index)
            if previous is None or previous["attempt_id"] != data["attempt_id"]:
                previous = {**data, "output": ""}
            streams[round_index] = {**data, "output": previous["output"] + data["delta"]}
        elif event["event_type"] in {"generation.failed", "run.failed", "copilot.completed"}:
            for stream in streams.values():
                if event["event_type"] != "generation.failed" or stream.get("generation_id") == data["generation_id"]:
                    stream["state"] = "failed"
    return list(streams.values())
