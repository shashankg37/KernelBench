"""Standalone GPU evaluator copied to the Colab worker by the notebook user."""

from __future__ import annotations

import statistics
import subprocess
import json
import linecache
import sys
from pathlib import Path
from typing import Any


def _dtype(torch: Any, name: str) -> Any:
    return {"fp32": torch.float32, "fp16": torch.float16, "bf16": torch.bfloat16}[name]


def _measure(triton: Any, function: Any, warmup_ms: int, repetitions: int) -> dict[str, Any]:
    samples = [float(triton.testing.do_bench(function, warmup=warmup_ms, rep=repetitions)) for _ in range(5)]
    ordered = sorted(samples)
    return {"median_ms": statistics.median(samples), "iqr_ms": ordered[3] - ordered[1], "samples_ms": samples}


def _exec_source(source: str, filename: str, namespace: dict[str, Any]) -> None:
    """Make dynamically supplied source visible to inspect, as Triton JIT expects."""
    linecache.cache[filename] = (
        len(source),
        None,
        source.splitlines(keepends=True),
        filename,
    )
    exec(compile(source, filename, "exec"), namespace, namespace)


def evaluate(job: dict[str, Any]) -> dict[str, Any]:
    import torch
    import triton
    import triton.language as tl

    spec = job["spec"]
    namespace = {"torch": torch, "triton": triton, "tl": tl}
    _exec_source(spec["reference_code"], "<reference>", namespace)
    reference = namespace[spec["reference_entrypoint"]]
    _exec_source(job["candidate_code"], "<candidate>", namespace)
    candidate = namespace[spec["candidate_entrypoint"]]
    if not callable(reference) or not callable(candidate):
        raise TypeError("reference and candidate entrypoints must be callable")
    results = []
    for case in spec["shapes"]:
        torch.manual_seed(case["seed"])
        shape, dtype = tuple(case["shape"]), _dtype(torch, spec["dtype"])
        random_x = torch.randn(shape, device="cuda", dtype=dtype)
        inputs = {"random": random_x, "zeros": torch.zeros(shape, device="cuda", dtype=dtype), "large_magnitudes": random_x * 1e3}
        checks = []
        for input_case, x in inputs.items():
            expected, actual = reference(x), candidate(x)
            torch.cuda.synchronize()
            finite_reference, finite_candidate = bool(torch.isfinite(expected).all().item()), bool(torch.isfinite(actual).all().item())
            passed = finite_candidate and bool(torch.allclose(expected, actual, rtol=spec["rtol"], atol=spec["atol"]))
            difference = (expected.float() - actual.float()).abs()
            max_abs = float(difference.max().item()) if difference.numel() else 0.0
            denom = expected.float().abs().clamp_min(torch.finfo(torch.float32).tiny)
            max_rel = float((difference / denom).max().item()) if difference.numel() else 0.0
            checks.append({"input_case": input_case, "passed": passed, "max_abs_error": max_abs, "max_rel_error": max_rel, "reference_finite": finite_reference, "candidate_finite": finite_candidate})
        passed = all(item["passed"] for item in checks)
        baseline_timing = candidate_timing = speedup = None
        if passed:
            baseline_timing = _measure(triton, lambda: reference(random_x), spec["warmup_ms"], spec["benchmark_repetitions"])
            candidate_timing = _measure(triton, lambda: candidate(random_x), spec["warmup_ms"], spec["benchmark_repetitions"])
            baseline_timing["cold_start_discarded"] = candidate_timing["cold_start_discarded"] = True
            speedup = baseline_timing["median_ms"] / candidate_timing["median_ms"]
        results.append({"shape": list(shape), "seed": case["seed"], "passed": passed, "checks": checks, "baseline": baseline_timing, "candidate": candidate_timing, "speedup": speedup})
    return {"status": "passed" if all(item["passed"] for item in results) else "failed_verification", "gpu_name": torch.cuda.get_device_name(0), "gpu_driver": _gpu_driver(), "torch_version": torch.__version__, "triton_version": triton.__version__, "cuda_version": torch.version.cuda, "results": results}


def _gpu_driver() -> str | None:
    try:
        result = subprocess.run(["nvidia-smi", "--query-gpu=driver_version", "--format=csv,noheader"], capture_output=True, text=True, timeout=5, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return result.stdout.strip().splitlines()[0] if result.returncode == 0 and result.stdout.strip() else None


def main() -> None:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    print(json.dumps(evaluate(job), separators=(",", ":")))


if __name__ == "__main__":
    main()
