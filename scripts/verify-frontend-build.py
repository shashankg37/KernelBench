"""Rebuild frontend assets in a temporary copy without changing workspace files."""
import argparse
import os
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-workspace", action="store_true", help="Check committed generated assets against the build")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    node = shutil.which("node")
    if not node or not (root / "node_modules").is_dir():
        raise RuntimeError("Install Node and the frontend dependencies first")
    with tempfile.TemporaryDirectory(prefix="kernelbench-frontend-") as directory:
        temporary = Path(directory)
        for name in ("frontend", "workbench", "sign-in", "agnes"):
            shutil.copytree(root / name, temporary / name)
        shutil.copy2(root / "package.json", temporary / "package.json")
        shutil.copy2(root / "tsconfig.json", temporary / "tsconfig.json")
        modules = temporary / "node_modules"
        if os.name == "nt":
            subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(modules), str(root / "node_modules")],
                           check=True, stdout=subprocess.DEVNULL)
        else:
            modules.symlink_to(root / "node_modules", target_is_directory=True)
        try:
            env = {**os.environ, "KERNELBENCH_RENDER_BUNDLE": str(temporary / "render.cjs")}
            pages = [temporary / "workbench" / f"{page}.html" for page in
                     ("index", "setup", "dashboard", "runs", "studio", "candidates", "evaluation", "replay", "playbook")]
            pages.append(temporary / "sign-in/index.html")
            pages.append(temporary / "agnes/index.html")
            previous = None
            for _ in range(2):
                subprocess.run([node, "frontend/build.mjs"], cwd=temporary, env=env, check=True)
                subprocess.run([node, "frontend/agnes/build.mjs"], cwd=temporary, env=env, check=True)
                for page in pages:
                    marker = 'id="root"' if page.parent.name == "agnes" else 'id="kernelbench-app"'
                    if marker not in page.read_text(encoding="utf-8"):
                        raise RuntimeError(f"Missing rendered application in {page.name}")
                fingerprints = [hashlib.sha256(page.read_bytes()).hexdigest() for page in pages]
                if previous is not None and fingerprints != previous:
                    raise RuntimeError("Frontend build produced different HTML on consecutive runs")
                previous = fingerprints
            if args.check_workspace:
                assets = [Path("workbench/react-app.js"), Path("workbench/enhancements.css"),
                          Path("agnes/app.js"),
                          Path("workbench/editor/monaco.js"), Path("workbench/editor/monaco.css"),
                          Path("workbench/editor/editor.worker.js"), Path("workbench/editor/json.worker.js")]
                assets += [page.relative_to(temporary) for page in pages]
                stale = [str(asset) for asset in assets if not (root / asset).is_file()
                         or (root / asset).read_bytes() != (temporary / asset).read_bytes()]
                if stale:
                    raise RuntimeError("Workspace generated assets differ from the build: " + ", ".join(stale))
            print("Frontend production build passed and is repeatable.", flush=True)
        finally:
            if os.name == "nt":
                os.rmdir(modules)  # Remove the junction itself before deleting the temporary copy.
            else:
                modules.unlink()


if __name__ == "__main__":
    main()
