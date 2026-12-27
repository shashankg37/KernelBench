"""Read a resolved Harness profile from stdin and print the matching model selector."""
import json
import sys

profile = json.load(sys.stdin)
model = sys.argv[1]
matches = []
for route in profile["provider"]["routes"]:
    for entry in route.get("models", []):
        if isinstance(entry, dict) and (entry.get("id") == model or entry.get("name") == model):
            matches.append(f'{route["route"]}/{model}')
if len(matches) != 1:
    raise SystemExit(f"Expected exactly one configured route for {model}; found {len(matches)}")
print(matches[0])

