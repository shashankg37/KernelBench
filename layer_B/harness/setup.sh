#!/usr/bin/env bash
set -euo pipefail
plugin="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
root="$(cd -- "$plugin/../.." && pwd -P)"
harness="${AGNES_HARNESS_ROOT:-$HOME/src/agnes-harness}"
mise="${MISE_BIN:-$HOME/.local/bin/mise}"
expected="$(cat "$root/scripts/agnes-harness-revision.txt")"
[[ -f "$harness/agnes.mjs" ]] || { echo "Missing Agnes Harness checkout: $harness" >&2; exit 1; }
[[ "$(git -C "$harness" rev-parse HEAD)" == "${AGNES_HARNESS_REVISION:-$expected}" ]] || { echo "Harness revision mismatch" >&2; exit 1; }
mkdir -p "$plugin/node_modules/@agnes" "$plugin/node_modules/@sinclair" "$plugin/node_modules/@types"
link() {
  local source="$1" dest="$2"
  [[ -e "$source" ]] || { echo "Missing dependency: $source" >&2; exit 1; }
  if [[ -e "$dest" || -L "$dest" ]]; then
    [[ -L "$dest" ]] || { echo "Refusing to replace $dest" >&2; exit 1; }
    rm -- "$dest"
  fi
  ln -s -- "$source" "$dest"
}
link "$harness/packages/plugin-runtime" "$plugin/node_modules/@agnes/plugin-runtime"
link "$harness/packages/extension-api" "$plugin/node_modules/@agnes/extension-api"
link "$harness/packages/plugin-runtime/node_modules/@sinclair/typebox" "$plugin/node_modules/@sinclair/typebox"
link "$harness/node_modules/@types/node" "$plugin/node_modules/@types/node"
link "$harness/node_modules/typescript" "$plugin/node_modules/typescript"
link "$harness/node_modules/tsx" "$plugin/node_modules/tsx"
cd "$harness"
"$mise" exec -- node "$plugin/node_modules/typescript/bin/tsc" -p "$plugin/tsconfig.json"
echo "Layer B plugin built. Run bash layer_B/harness/verify.sh for tests."

