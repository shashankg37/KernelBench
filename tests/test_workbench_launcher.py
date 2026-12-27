import importlib.util
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import Mock, patch
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen

spec = importlib.util.spec_from_file_location(
    "workbench_launcher", Path(__file__).resolve().parents[1] / "scripts/run-workbench.py"
)
launcher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(launcher)


class EnvironmentTests(unittest.TestCase):
    def test_readiness_stops_when_dependency_exits(self):
        dependency = Mock(returncode=3)
        dependency.poll.return_value = 3
        service = Mock()
        with self.assertRaisesRegex(RuntimeError, "Dependent service exited with status 3"):
            launcher.wait_for_backend(service, "http://localhost", dependents=(dependency,))

    def test_plugin_config_rolls_back_on_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "runtime.json"
            path.write_bytes(b"previous configuration")
            env = {"AGNES_GENERATOR_SELECTOR": "flash"}
            with self.assertRaisesRegex(RuntimeError, "activation"):
                with launcher.plugin_config_update(env, "http://localhost:8765", path):
                    self.assertNotEqual(path.read_bytes(), b"previous configuration")
                    raise RuntimeError("activation failed")
            self.assertEqual(path.read_bytes(), b"previous configuration")

    def test_plugin_config_is_removed_after_failed_first_activation(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "runtime.json"
            with self.assertRaises(RuntimeError):
                with launcher.plugin_config_update({"AGNES_GENERATOR_SELECTOR": "flash"}, "http://localhost", path):
                    raise RuntimeError()
            self.assertFalse(path.exists())

    def test_plugin_config_persists_after_success(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "runtime.json"
            with launcher.plugin_config_update({"AGNES_GENERATOR_SELECTOR": "flash"}, "http://localhost", path):
                self.assertTrue(path.exists())
            self.assertTrue(path.exists())

    def test_environment_overrides_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".env").write_text("# config\nPORT=8765\nNAME='two words'\n", encoding="utf-8")
            result = launcher.environment(root, {"PORT": "8766"})
            self.assertEqual(result, {"PORT": "8766", "NAME": "two words"})

    def test_invalid_config_reports_line(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".env").write_text("INVALID\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "line 1"):
                launcher.environment(root, {})

    def test_missing_file_uses_environment(self):
        with tempfile.TemporaryDirectory() as directory:
            self.assertEqual(launcher.environment(Path(directory), {"A": "b"}), {"A": "b"})

    @unittest.skipUnless(os.name == "posix", "Linux/WSL launcher")
    def test_workspace_lock_rejects_second_owner(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(Path, "home", return_value=Path(directory)):
                with launcher.launcher_lock():
                    with self.assertRaisesRegex(RuntimeError, "owns this workspace"):
                        launcher.launcher_lock()
                with launcher.launcher_lock():
                    pass

    def test_harness_revision_must_match(self):
        with patch.object(launcher.subprocess, "check_output", return_value="abc\n"):
            launcher.check_harness_revision(Path("."), {"AGNES_HARNESS_REVISION": "abc"})
            with self.assertRaisesRegex(RuntimeError, "revision differs"):
                launcher.check_harness_revision(Path("."), {"AGNES_HARNESS_REVISION": "def"})

    @unittest.skipUnless(os.name == "posix", "Linux/WSL launcher")
    def test_busy_port_leaves_existing_listener_running(self):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            listener.listen()
            port = listener.getsockname()[1]
            result = subprocess.run(
                [sys.executable, str(launcher.ROOT / "scripts/run-workbench.py"), "--backend-only"],
                env={**os.environ, "KERNELBENCH_API_PORT": str(port)},
                capture_output=True, text=True, timeout=10,
            )
            self.assertNotEqual(result.returncode, 0)
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                pass

    @unittest.skipUnless(os.name == "posix", "Linux/WSL launcher")
    def test_stop_cleans_up_children_after_leader_exits(self):
        with tempfile.TemporaryDirectory() as directory:
            heartbeat = Path(directory) / "heartbeat"
            child = (
                "import signal,time,pathlib; "
                "signal.signal(signal.SIGTERM, signal.SIG_IGN); "
                f"p=pathlib.Path({str(heartbeat)!r}); "
                "exec('while True:\\n p.write_text(str(time.time_ns()))\\n time.sleep(.05)')"
            )
            parent = f"import subprocess,sys,time; subprocess.Popen([sys.executable,'-c',{child!r}]); time.sleep(30)"
            process = subprocess.Popen([sys.executable, "-c", parent], start_new_session=True)
            try:
                deadline = time.monotonic() + 5
                while not heartbeat.exists() and time.monotonic() < deadline:
                    time.sleep(.05)
                self.assertTrue(heartbeat.exists())
                launcher.stop([process], grace=.2)
                value = heartbeat.read_text()
                time.sleep(.2)
                self.assertEqual(heartbeat.read_text(), value)
            finally:
                if process.poll() is None:
                    launcher.stop([process], grace=.2)

    @unittest.skipUnless(os.name == "posix", "Linux/WSL launcher")
    def test_startup_aborts_when_service_exits(self):
        service = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(.2)"],
                                   start_new_session=True)
        try:
            started = time.monotonic()
            with self.assertRaisesRegex(RuntimeError, "exited during startup"):
                launcher.run_startup_command(
                    [sys.executable, "-c", "import time; time.sleep(30)"],
                    launcher.ROOT, os.environ, [service], timeout=5,
                )
            self.assertLess(time.monotonic() - started, 4)
        finally:
            launcher.stop([service], grace=.2)

    @unittest.skipUnless(os.name == "posix", "Linux/WSL launcher")
    def test_startup_command_times_out(self):
        with self.assertRaisesRegex(RuntimeError, "deadline"):
            launcher.run_startup_command(
                [sys.executable, "-c", "import time; time.sleep(30)"],
                launcher.ROOT, os.environ, [], timeout=.2,
            )


@unittest.skipUnless(os.name == "posix" and os.getenv("KERNELBENCH_LAUNCHER_SMOKE") == "1",
                     "Set KERNELBENCH_LAUNCHER_SMOKE=1 in a KernelBench environment")
class ServiceSmokeTests(unittest.TestCase):
    def test_services_start_and_stop(self):
        def free_port():
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                return sock.getsockname()[1]

        backend, frontend = free_port(), free_port()
        while backend == frontend:
            frontend = free_port()
        with tempfile.TemporaryDirectory() as directory:
            env = {**os.environ, "KERNELBENCH_API_PORT": str(backend),
                   "KERNELBENCH_DB": str(Path(directory) / "ledger.sqlite3")}
            process = subprocess.Popen(
                [sys.executable, str(launcher.ROOT / "scripts/run-workbench.py"),
                 "--services-only", "--frontend-port", str(frontend)], env=env)
            try:
                deadline = time.monotonic() + 30
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        self.fail(f"Launcher exited with {process.returncode}")
                    try:
                        with urlopen(f"http://127.0.0.1:{frontend}/api/health", timeout=1) as response:
                            self.assertEqual(response.status, 200)
                        break
                    except (OSError, URLError):
                        time.sleep(0.2)
                else:
                    self.fail("Frontend did not become ready")
            finally:
                process.terminate()
                process.wait(timeout=10)
            launcher.available(backend)


if __name__ == "__main__":
    unittest.main()
