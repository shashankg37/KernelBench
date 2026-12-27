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
rm -rf -- \
  "$plugin_root/node_modules/@agnes/plugin-runtime" \
  "$plugin_root/node_modules/@agnes/extension-api" \
  "$plugin_root/node_modules/@sinclair/typebox" \
  "$plugin_root/node_modules/@types/node" \
  "$plugin_root/node_modules/tsx" \
  "$plugin_root/node_modules/typescript"
ln -sfn "$harness_root/packages/plugin-runtime" "$plugin_root/node_modules/@agnes/plugin-runtime"
ln -sfn "$harness_root/packages/extension-api" "$plugin_root/node_modules/@agnes/extension-api"
ln -sfn "$harness_root/packages/plugin-runtime/node_modules/@sinclair/typebox" "$plugin_root/node_modules/@sinclair/typebox"
ln -sfn "$harness_root/node_modules/@types/node" "$plugin_root/node_modules/@types/node"
ln -sfn "$harness_root/node_modules/tsx" "$plugin_root/node_modules/tsx"
ln -sfn "$harness_root/node_modules/typescript" "$plugin_root/node_modules/typescript"

echo "Linked Agnes Harness dependencies from $harness_root"
