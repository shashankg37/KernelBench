#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 /path/to/agnes-harness" >&2
  exit 2
fi

harness_root="$(realpath "$1")"
plugin_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

for path in \
  "$harness_root/node_modules/typescript" \
  "$harness_root/node_modules/tsx" \
  "$harness_root/packages/plugin-runtime/node_modules/@sinclair/typebox" \
  "$harness_root/packages/plugin-runtime" \
  "$harness_root/packages/extension-api"; do
  if [[ ! -e "$path" ]]; then
    echo "Missing Harness dependency: $path" >&2
    exit 1
  fi
done

mkdir -p \
  "$plugin_root/node_modules/@agnes" \
  "$plugin_root/node_modules/@sinclair" \
  "$plugin_root/node_modules/@types"
link_dependency() {
  local source="$1" destination="$2"
  if [[ -e "$destination" && ! -L "$destination" ]]; then
    echo "Refusing to replace an existing dependency directory: $destination" >&2
    exit 1
  fi
  ln -sfn "$source" "$destination"
}
link_dependency "$harness_root/packages/plugin-runtime" "$plugin_root/node_modules/@agnes/plugin-runtime"
link_dependency "$harness_root/packages/extension-api" "$plugin_root/node_modules/@agnes/extension-api"
link_dependency "$harness_root/packages/plugin-runtime/node_modules/@sinclair/typebox" "$plugin_root/node_modules/@sinclair/typebox"
link_dependency "$harness_root/node_modules/@types/node" "$plugin_root/node_modules/@types/node"
link_dependency "$harness_root/node_modules/tsx" "$plugin_root/node_modules/tsx"
link_dependency "$harness_root/node_modules/typescript" "$plugin_root/node_modules/typescript"

echo "Linked Agnes Harness dependencies from $harness_root"
