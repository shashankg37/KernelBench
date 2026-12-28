"""GPU evaluation entrypoint executed inside a Modal Sandbox.

Use the same standalone evaluator as Colab so both backends share the contract.
"""
from __future__ import annotations

try:
    from .colab_eval import evaluate, _exec_source, _dtype, _measure, _gpu_driver
except ImportError:  # Direct script execution inside the sandbox.
    from colab_eval import evaluate, _exec_source, _dtype, _measure, _gpu_driver

import json
import sys
import traceback
from pathlib import Path


def main() -> None:
    try:
        job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
        print(json.dumps(evaluate(job), separators=(",", ":"), allow_nan=False))
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        traceback.print_exc(file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
