#!/usr/bin/env bash
set -euo pipefail
plugin="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
root="$(cd -- "$plugin/../.." && pwd -P)"
harness="${AGNES_HARNESS_ROOT:-$HOME/src/agnes-harness}"
mise="${MISE_BIN:-$HOME/.local/bin/mise}"
[[ -f "$plugin/runtime.json" ]] || { echo "Run bash layer_B/harness/install.sh first" >&2; exit 1; }
profile="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("profile","local-dev"))' "$plugin/runtime.json")"
model="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["model"])' "$plugin/runtime.json")"
api="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["apiUrl"])' "$plugin/runtime.json")"
python="${LAYER_B_PYTHON:-$HOME/.cache/layer-b-venv/bin/python}"
cd "$harness"
node="$("$mise" which node)"
selector="$("$node" "$harness/agnes.mjs" profile inspect "$profile" --resolved --json | python3 "$plugin/select_model.py" "$model")"
if ! "$node" "$harness/agnes.mjs" plugins provenance @kernelbench/layer-b --profile "$profile" --json >/dev/null 2>&1; then
  echo "Install the plugin first with bash layer_B/harness/install.sh" >&2
  exit 1
fi
cd "$root"
"$node" "$harness/agnes.mjs" daemon start --workspace "$plugin/.."
child=""
cleanup() {
  if [[ -n "$child" ]]; then kill "$child" 2>/dev/null || true; wait "$child" 2>/dev/null || true; fi
}
trap cleanup EXIT
if ! curl -fsS "$api/health" >/dev/null 2>&1; then
  [[ -x "$python" ]] || { echo "Set LAYER_B_PYTHON to the Layer B Python executable" >&2; exit 1; }
  [[ "$api" == "http://127.0.0.1:8766" ]] || { echo "Start the configured API URL first" >&2; exit 1; }
  "$python" -m uvicorn layer_B.api:app --host 127.0.0.1 --port 8766 &
  child=$!
  for _ in {1..60}; do
    curl -fsS "$api/health" >/dev/null 2>&1 && break
    kill -0 "$child" 2>/dev/null || { echo "Layer B API exited" >&2; exit 1; }
    sleep 1
  done
  curl -fsS "$api/health" >/dev/null
fi
"$node" "$harness/agnes.mjs" --profile "$profile" --cwd "$plugin/.." --loop kernelbench.layer-b@0.1.0 --model "primary=$selector" "$@"

