#!/usr/bin/env bash
set -euo pipefail
plugin="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
harness="${AGNES_HARNESS_ROOT:-$HOME/src/agnes-harness}"
mise="${MISE_BIN:-$HOME/.local/bin/mise}"
profile="${LAYER_B_HARNESS_PROFILE:-local-dev}"
python3 "$plugin/configure.py"
bash "$plugin/setup.sh"
cd "$harness"
node="$("$mise" which node)"
"$node" "$harness/agnes.mjs" daemon start --workspace "$plugin/.."
"$node" "$harness/agnes.mjs" plugins add "$plugin" --profile "$profile" --yes
