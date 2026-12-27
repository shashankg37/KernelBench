"""Persist non-secret Layer B plugin settings before installing it."""
import json
import os
from pathlib import Path

path = Path(__file__).with_name("runtime.json")
path.write_text(json.dumps({
    "apiUrl": os.environ.get("LAYER_B_API_URL", "http://127.0.0.1:8766"),
    "model": os.environ.get("LAYER_B_HARNESS_MODEL", "agnes-3.0-pro"),
    "profile": os.environ.get("LAYER_B_HARNESS_PROFILE", "local-dev"),
}, indent=2) + "\n", encoding="utf-8")

