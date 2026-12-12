#!/usr/bin/env bash
set -euo pipefail

# Run inside the same WSL user that authenticated the Colab CLI.
frontend_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
backend_root="${1:?Usage: bash scripts/serve-colab.sh /path/to/KernelBench}"
venv_root="${KERNELBENCH_VENV:-/home/agnes/.venvs/kernelbench}"
export PATH="$venv_root/bin:$PATH"
export KERNELBENCH_EXECUTION_BACKEND=colab_cli
export KERNELBENCH_COLAB_CLI="$venv_root/bin/colab"
export KERNELBENCH_COLAB_CLI_AUTH=adc
export GOOGLE_APPLICATION_CREDENTIALS="${GOOGLE_APPLICATION_CREDENTIALS:-$HOME/.config/gcloud/application_default_credentials.json}"
export KERNELBENCH_DB="${KERNELBENCH_DB:-$HOME/.local/share/kernelbench/ledger.sqlite3}"
export KERNELBENCH_API_HOST=127.0.0.1
export KERNELBENCH_API_PORT="${KERNELBENCH_API_PORT:-8766}"
export KERNELBENCH_EXECUTION_TIMEOUT=300

if [[ ! -f "$GOOGLE_APPLICATION_CREDENTIALS" ]]; then
  echo "Colab ADC is missing. The API will start, but GPU evaluation needs Google sign-in." >&2
fi
if [[ ! -f "$backend_root/backend/kernelbench/api.py" ]]; then
  echo "KernelBench backend not found: $backend_root" >&2
  exit 1
fi
mkdir -p "$(dirname -- "$KERNELBENCH_DB")"
cd "$backend_root"
export PYTHONPATH="$backend_root/backend${PYTHONPATH:+:$PYTHONPATH}"
env_args=()
if [[ -f "$frontend_root/.env" ]]; then
  env_args=(--env-file "$frontend_root/.env")
fi
exec "$venv_root/bin/python" -m uvicorn kernelbench.api:app \
  "${env_args[@]}" --host "$KERNELBENCH_API_HOST" --port "$KERNELBENCH_API_PORT"
