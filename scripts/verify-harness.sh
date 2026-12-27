#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
harness="${AGNES_HARNESS_ROOT:-$HOME/src/agnes-harness}"
python="${KERNELBENCH_PYTHON:-$HOME/.venvs/kernelbench/bin/python}"
layer_python="${LAYER_B_PYTHON:-$HOME/.cache/layer-b-venv/bin/python}"
activate=false
if [[ ${1:-} == --activate ]]; then
  activate=true
  shift
fi
if [[ $# -ne 0 ]]; then
  echo "Usage: bash scripts/verify-harness.sh [--activate]" >&2
  exit 2
fi
if [[ ! -x "$python" || ! -f "$harness/agnes.mjs" ]]; then
  echo "Set KERNELBENCH_PYTHON and AGNES_HARNESS_ROOT to the installed environments." >&2
  exit 1
fi
if [[ ! -x "$layer_python" ]]; then
  echo "Set LAYER_B_PYTHON to the Python executable with layer_B/requirements.txt installed." >&2
  exit 1
fi
export PATH="$HOME/.local/bin:$PATH"
if ! command -v mise >/dev/null; then
  echo "mise is required to select the Harness Node installation." >&2
  exit 1
fi
cd "$harness"
export KERNELBENCH_INTEGRATION_NODE="$(mise which node)"
cd "$root"
"$python" -m pytest backend/tests tests -q
"$layer_python" -m pytest layer_B/tests -q
KERNELBENCH_LAUNCHER_SMOKE=1 "$python" -m unittest discover -s tests -p test_workbench_launcher.py -q
(cd "$harness" && mise exec -- npm run check --prefix "$root/.agh/plugins/optimization")
(cd "$harness" && mise exec -- node agnes.mjs plugin test "$root/.agh/plugins/optimization")
bash "$root/layer_B/harness/verify.sh"

if [[ "$activate" == true ]]; then
  "$python" "$root/scripts/run-workbench.py" --activate-only --without-frontend
fi
echo "Harness verification passed."
