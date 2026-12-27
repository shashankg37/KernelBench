#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
harness_root="${AGNES_HARNESS_ROOT:-$HOME/src/agnes-harness}"
harness_revision="${AGNES_HARNESS_REVISION:-$(cat "$repo_root/scripts/agnes-harness-revision.txt")}"
temp_root="${KERNELBENCH_HARNESS_TMPDIR:-$HOME/.cache/kernelbench-harness}"

if [[ "${1:-}" == run ]]; then
  python="${KERNELBENCH_PYTHON:-$HOME/.venvs/kernelbench/bin/python}"
  if [[ ! -x "$python" ]]; then
    python="$repo_root/.venv/bin/python"
  fi
  if [[ ! -x "$python" ]]; then
    echo "Set KERNELBENCH_PYTHON to the Python executable with KernelBench installed." >&2
    exit 1
  fi
  shift
  exec "$python" "$repo_root/scripts/run-workbench.py" "$@"
fi

if [[ ! -f /proc/sys/kernel/osrelease ]] || ! grep -qi microsoft /proc/sys/kernel/osrelease; then
  echo "Run this setup inside WSL2 Ubuntu." >&2
  exit 1
fi

if ! command -v mise >/dev/null 2>&1 && [[ ! -x "$HOME/.local/bin/mise" ]]; then
  if ! command -v curl >/dev/null 2>&1; then
    echo "Install curl, then rerun this setup." >&2
    exit 1
  fi
  curl -fsSL https://mise.run | sh
fi

export PATH="$HOME/.local/bin:$PATH"
mkdir -p "$temp_root" "$HOME/src"
temp_root="$(realpath "$temp_root")"
case "$temp_root" in
  /mnt/*|/media/*)
    echo "Harness temporary output must be on WSL's Linux filesystem; current path is $temp_root" >&2
    exit 1
    ;;
esac
export TMPDIR="$temp_root" TMP="$temp_root" TEMP="$temp_root"

if [[ ! -d "$harness_root/.git" ]]; then
  if [[ -e "$harness_root" ]]; then
    echo "Harness path exists but is not a Git checkout: $harness_root" >&2
    exit 1
  fi
  git clone --no-checkout https://github.com/AgnesAI-Labs/agnes-harness.git "$harness_root"
  git -C "$harness_root" checkout --detach "$harness_revision"
fi

cd "$harness_root"
if [[ "$(git rev-parse HEAD)" != "$(git rev-parse "$harness_revision^{commit}")" ]]; then
  echo "Harness checkout differs from the pinned revision. Use a separate checkout or set AGNES_HARNESS_REVISION explicitly." >&2
  exit 1
fi
mise install
mise exec -- node tools/toolchain/run.mjs install --frozen-lockfile

# The upstream builder invokes Docker directly. A rootless Podman container maps
# container root to the calling WSL user; passing --user 1000 breaks output writes.
docker_cli="$(command -v docker || true)"
docker_version=""
[[ -z "$docker_cli" ]] || docker_version="$("$docker_cli" --version 2>&1 || true)"
if [[ -z "$docker_cli" || "${docker_version,,}" == *podman* ]]; then
  if ! command -v podman >/dev/null 2>&1; then
    echo "Install Docker or Podman in WSL2 to build the GLIBC 2.28 native helpers." >&2
    exit 1
  fi
  shim_dir="$temp_root/bin"
  mkdir -p "$shim_dir"
  cat > "$shim_dir/docker" <<'SHIM'
#!/usr/bin/env bash
args=()
skip_user_value=false
for arg in "$@"; do
  if [[ "$skip_user_value" == true ]]; then
    skip_user_value=false
  elif [[ "$arg" == --user ]]; then
    skip_user_value=true
  else
    args+=("$arg")
  fi
done
exec podman "${args[@]}"
SHIM
  chmod +x "$shim_dir/docker"
  export PATH="$shim_dir:$PATH"
fi

export AGNES_NATIVE_BUILDER=glibc228
mise exec -- node tools/toolchain/run.mjs --filter @agnes/cli build:local
mise exec -- node tools/toolchain/run.mjs exec tsc -b packages/plugin-runtime/tsconfig.json packages/protocol/tsconfig.json

bash "$repo_root/.agh/plugins/optimization/scripts/link-harness-deps.sh" "$harness_root"
bash "$repo_root/layer_B/harness/setup.sh"
npm_bin="$(mise which npm)"
mise exec -- "$npm_bin" run check --prefix "$repo_root/.agh/plugins/optimization"

printf '\nHarness setup and plugin checks succeeded.\n'
printf 'Harness checkout: %s\n' "$harness_root"
printf 'Linux temp directory: %s\n' "$TMPDIR"
printf 'Start the workbench with: bash scripts/setup-harness-wsl.sh run\n'
