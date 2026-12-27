#!/usr/bin/env bash
set -euo pipefail

# Compatibility entry point for running just the API.
root="${1:?Usage: bash scripts/serve-colab.sh /path/to/KernelBench}"
python="${KERNELBENCH_PYTHON:-$HOME/.venvs/kernelbench/bin/python}"
if [[ ! -x "$python" ]]; then
  echo "Set KERNELBENCH_PYTHON to the Python executable with KernelBench installed." >&2
  exit 1
fi
exec "$python" "$root/scripts/run-workbench.py" --backend-only
