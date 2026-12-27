"""Run the local workbench processes together on Linux/WSL."""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
HARNESS_REVISION = (ROOT / "scripts/agnes-harness-revision.txt").read_text().strip()


def check_harness_revision(harness, env):
    expected = env.get("AGNES_HARNESS_REVISION", HARNESS_REVISION)
    try:
        actual = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=harness, env=env, text=True,
            stderr=subprocess.DEVNULL, timeout=10,
        ).strip()
    except (OSError, subprocess.SubprocessError) as error:
        raise RuntimeError("Cannot read Harness checkout revision") from error
    if actual != expected:
        raise RuntimeError("Harness revision differs from AGNES_HARNESS_REVISION; rerun setup with the intended checkout")


def environment(root, inherited):
    """Read simple KEY=value entries; explicit process environment takes precedence."""
    values = {}
    path = root / ".env"
    if path.exists():
        for number, line in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            key, sep, value = line.partition("=")
            key, value = key.strip(), value.strip()
            if not sep or not key.isidentifier():
                raise ValueError(f"Invalid .env entry on line {number}")
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            values[key] = value
    return {**values, **inherited}


def available(port):
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", port))


def launcher_lock():
    import fcntl

    directory = Path.home() / ".cache/kernelbench"
    directory.mkdir(parents=True, exist_ok=True)
    workspace_id = hashlib.sha256(str(ROOT).encode()).hexdigest()[:16]
    handle = (directory / f"launcher-{workspace_id}.lock").open("a")
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        raise RuntimeError("Another KernelBench launcher owns this workspace") from None
    return handle


def write_plugin_config(env, url, path=None):
    path = path or ROOT / ".agh/plugins/optimization/runtime.json"
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps({
        "apiUrl": url,
        "generatorSelector": env["AGNES_GENERATOR_SELECTOR"],
        "sys1Enabled": env.get("KERNELBENCH_SYS1_ENABLED", "").lower() in {"1", "true", "yes"},
        "sys1Route": env.get("AGNES_SYS1_ROUTE", ""),
    }, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


@contextlib.contextmanager
def plugin_config_update(env, url, path=None):
    """Restore the previous configuration if plugin activation fails."""
    path = path or ROOT / ".agh/plugins/optimization/runtime.json"
    previous = path.read_bytes() if path.exists() else None
    write_plugin_config(env, url, path)
    try:
        yield
    except BaseException:
        if previous is None:
            path.unlink(missing_ok=True)
        else:
            temporary = path.with_suffix(".json.tmp")
            temporary.write_bytes(previous)
            temporary.replace(path)
        raise


def wait_for_backend(process, url, timeout=30, dependents=()):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        for dependency in dependents:
            if dependency.poll() is not None:
                raise RuntimeError(f"Dependent service exited with status {dependency.returncode}")
        if process.poll() is not None:
            raise RuntimeError(f"Backend exited with status {process.returncode}")
        try:
            with urlopen(url + "/health", timeout=1) as response:
                if response.status == 200 and isinstance(json.load(response), dict):
                    if process.poll() is None:
                        return
        except (OSError, URLError, ValueError):
            pass
        time.sleep(0.2)
    raise RuntimeError("Backend did not become healthy within the startup deadline")


def stop(processes, grace=5):
    for process in reversed(processes):
        with contextlib.suppress(ProcessLookupError):
            os.killpg(process.pid, signal.SIGTERM)
    deadline = time.monotonic() + grace
    remaining = list(processes)
    while remaining and time.monotonic() < deadline:
        for process in remaining[:]:
            process.poll()  # Reap the leader when it exits.
            try:
                os.killpg(process.pid, 0)
            except ProcessLookupError:
                remaining.remove(process)
        if remaining:
            time.sleep(0.05)
    # A leader can exit while a child in its process group remains alive.
    for process in reversed(remaining):
        with contextlib.suppress(ProcessLookupError):
            os.killpg(process.pid, signal.SIGKILL)
        with contextlib.suppress(ChildProcessError):
            process.wait()


def run_startup_command(command, cwd, env, services, timeout=120):
    process = subprocess.Popen(command, cwd=cwd, env=env, start_new_session=True)
    deadline = time.monotonic() + timeout
    try:
        while True:
            for service in services:
                if service.poll() is not None:
                    raise RuntimeError(f"Managed service exited during startup with status {service.returncode}")
            if process.poll() is not None:
                return process.returncode
            if time.monotonic() >= deadline:
                raise RuntimeError("Harness startup command exceeded its deadline")
            time.sleep(0.1)
    except BaseException:
        stop([process])
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frontend-port", type=int, default=4174)
    parser.add_argument("--without-frontend", action="store_true")
    parser.add_argument("--backend-only", action="store_true")
    parser.add_argument("--services-only", action="store_true", help="Run backend and frontend without Harness")
    parser.add_argument("--activate-only", action="store_true", help="Activate the plugin, then stop managed services")
    args = parser.parse_args()
    if os.name != "posix":
        parser.error("Run this launcher inside Linux or WSL")
    env = environment(ROOT, os.environ)
    try:
        port = int(env.get("KERNELBENCH_API_PORT", "8765"))
    except ValueError:
        parser.error("KERNELBENCH_API_PORT must be an integer")
    if not 1 <= port <= 65535 or not 1 <= args.frontend_port <= 65535:
        parser.error("Ports must be between 1 and 65535")
    if args.backend_only and args.services_only:
        parser.error("Choose either --backend-only or --services-only")
    if not args.backend_only and not args.without_frontend and port == args.frontend_port:
        parser.error("Backend and frontend ports must differ")
    env["KERNELBENCH_API_HOST"] = "127.0.0.1"
    env["KERNELBENCH_API_PORT"] = str(port)
    url = f"http://127.0.0.1:{port}"
    env["KERNELBENCH_API_URL"] = url
    env["PYTHONPATH"] = str(ROOT / "backend") + os.pathsep + env.get("PYTHONPATH", "")
    harness = Path(env.get("AGNES_HARNESS_ROOT", str(Path.home() / "src/agnes-harness"))).expanduser()
    env["PATH"] = str(Path.home() / ".local/bin") + os.pathsep + env.get("PATH", "")
    if not args.backend_only and not args.services_only:
        if not env.get("AGNES_GENERATOR_SELECTOR", "").endswith("/agnes-3.0-flash"):
            parser.error("Set AGNES_GENERATOR_SELECTOR to the granted Flash route")
        if not (harness / "agnes.mjs").is_file():
            parser.error("Harness checkout missing; run setup-harness-wsl.sh first")
        try:
            check_harness_revision(harness, env)
        except RuntimeError as error:
            parser.error(str(error))
        mise = shutil.which("mise", path=env["PATH"])
        if not mise:
            parser.error("mise missing; run setup-harness-wsl.sh first")
        node = subprocess.check_output([mise, "which", "node"], cwd=harness, env=env, text=True).strip()
        env["PATH"] = str(Path(node).parent) + os.pathsep + env["PATH"]
    processes = []
    def launch(command, cwd=ROOT):
        process = subprocess.Popen(command, cwd=cwd, env=env, start_new_session=True)
        processes.append(process)
        return process
    def interrupt(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, interrupt)
    try:
        lock = launcher_lock()
        available(port)
        if not args.backend_only and not args.without_frontend:
            available(args.frontend_port)
        backend = launch([sys.executable, "-m", "uvicorn", "kernelbench.api:app", "--host", "127.0.0.1", "--port", str(port)])
        wait_for_backend(backend, url)
        if args.backend_only:
            print(f"KernelBench backend ready at {url}", flush=True)
            while backend.poll() is None:
                time.sleep(0.25)
            return backend.returncode or 1
        if not args.without_frontend:
            frontend = launch([sys.executable, str(ROOT / "server.py"), "--backend", url, "--port", str(args.frontend_port)])
            wait_for_backend(frontend, f"http://127.0.0.1:{args.frontend_port}/api", dependents=(backend,))
        if args.services_only:
            print(f"KernelBench services started at {url}", flush=True)
            while all(process.poll() is None for process in processes):
                time.sleep(0.25)
            raise RuntimeError("A managed service exited")
        cli = [node, str(harness / "agnes.mjs")]
        profile = env.get("KERNELBENCH_HARNESS_PROFILE", "local-dev")
        daemon_status = run_startup_command(
            [*cli, "daemon", "start", "--workspace", str(ROOT)], ROOT, env, processes
        )
        if daemon_status:
            raise RuntimeError(f"Harness daemon startup failed with status {daemon_status}")
        # Use the package manager's local path form for activation.
        with plugin_config_update(env, url):
            activation_status = run_startup_command(
                [*cli, "plugins", "add", "./.agh/plugins/optimization", "--profile", profile, "--yes"],
                ROOT, env, processes,
            )
            if activation_status:
                raise RuntimeError(f"Plugin activation failed with status {activation_status}")
        if args.activate_only:
            return 0
        interactive = subprocess.Popen(
            [*cli, "--profile", profile, "--cwd", str(ROOT),
             "--loop", "kernelbench.optimization@0.1.0"],
            cwd=ROOT, env=env,
        )
        print(f"KernelBench backend ready at {url}", flush=True)
        while interactive.poll() is None:
            for process in processes:
                if process.poll() is not None:
                    raise RuntimeError(f"Managed service exited with status {process.returncode}")
            time.sleep(0.25)
        return interactive.returncode
    except KeyboardInterrupt:
        return 130
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as error:
        print(f"Startup or service failure: {error}", file=sys.stderr)
        return 1
    finally:
        if "interactive" in locals() and interactive.poll() is None:
            interactive.terminate()
            try:
                interactive.wait(timeout=5)
            except subprocess.TimeoutExpired:
                interactive.kill()
                interactive.wait()
        stop(processes)


if __name__ == "__main__":
    sys.exit(main())
