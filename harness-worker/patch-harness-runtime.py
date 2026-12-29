"""Apply the bounded headless-cleanup retry for the bundled Harness runtime."""
import argparse
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("harness_root", type=Path)
    args = parser.parse_args()
    runtime = args.harness_root / "packages/cli/dist/local/agnes-main.mjs"
    source = runtime.read_text(encoding="utf-8")
    original = "await rm21(runtimeDirectory, { recursive: true, force: true });"
    replacement = (
        "await rm21(runtimeDirectory, "
        "{ recursive: true, force: true, maxRetries: 10, retryDelay: 100 });"
    )
    if source.count(replacement) == 2 and original not in source:
        print("Harness headless-cleanup retry is already applied.")
        return
    if source.count(original) != 2:
        raise SystemExit("Harness cleanup implementation changed; review the runtime before patching.")
    runtime.write_text(source.replace(original, replacement), encoding="utf-8")
    print("Applied bounded retries to both Harness headless-cleanup paths.")


if __name__ == "__main__":
    main()
