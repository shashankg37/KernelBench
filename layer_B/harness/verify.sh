#!/usr/bin/env bash
set -euo pipefail
plugin="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
harness="${AGNES_HARNESS_ROOT:-$HOME/src/agnes-harness}"
mise="${MISE_BIN:-$HOME/.local/bin/mise}"
cd "$harness"
node="$("$mise" which node)"
cd "$plugin"
"$node" --import "$plugin/node_modules/tsx/dist/loader.mjs" --test test/*.test.ts

