"""Build the API wheel and verify its deployment entry point in a temporary directory."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import URLError
from urllib.request import urlopen


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix="kernelbench-package-") as directory:
        temporary = Path(directory)
        wheels = temporary / "wheels"
        subprocess.run([sys.executable, "-m", "pip", "wheel", "--no-deps", "--wheel-dir", str(wheels), str(root)], check=True)
        wheel, = wheels.glob("*.whl")
        site = temporary / "site"
        subprocess.run([sys.executable, "-m", "pip", "install", "--no-deps", "--target", str(site), str(wheel)], check=True)
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        env = {**os.environ, "PYTHONPATH": str(site), "KERNELBENCH_DB": str(temporary / "ledger.sqlite3")}
        process = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "kernelbench.api:app", "--host", "127.0.0.1", "--port", str(port)],
            cwd=temporary, env=env,
        )
        try:
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline and process.poll() is None:
                try:
                    with urlopen(f"http://127.0.0.1:{port}/health", timeout=1) as response:
                        if response.status == 200 and json.load(response).get("status") == "ok":
                            print("Packaged API startup passed.", flush=True)
                            return
                except (OSError, URLError, ValueError):
                    pass
                time.sleep(0.2)
            raise RuntimeError("Packaged API did not become healthy")
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


if __name__ == "__main__":
    main()
