"""GPU evaluation entrypoint executed inside a Modal Sandbox."""

from __future__ import annotations

import json
import linecache
import statistics
import subprocess
import sys
import traceback
from pathlib import Path
from typing import Any


def _exec_source(source: str, filename: str, namespace: dict[str, Any]) -> None:
    """Register dynamic source so Triton's JIT can inspect its kernel functions."""
    linecache.cache[filename] = (
        len(source),
        None,
        source.splitlines(keepends=True),
        filename,
    )
    exec(compile(source, filename, "exec"), namespace, namespace)


def _dtype(torch: Any, name: str) -> Any:
    return {"fp32": torch.float32, "fp16": torch.float16, "bf16": torch.bfloat16}[name]


def _measure(triton: Any, function: Any, warmup_ms: int, repetitions: int) -> dict[str, float]:
    samples = [
        float(triton.testing.do_bench(function, warmup=warmup_ms, rep=repetitions))
        for _ in range(5)
    ]
    ordered = sorted(samples)
    return {
        "median_ms": statistics.median(samples),
        "iqr_ms": ordered[3] - ordered[1],
        "samples_ms": samples,
    }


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
        shape = tuple(case["shape"])
        dtype = _dtype(torch, spec["dtype"])
        random_x = torch.randn(shape, device="cuda", dtype=dtype)
        inputs = {
            "random": random_x,
            "zeros": torch.zeros(shape, device="cuda", dtype=dtype),
            "large_magnitudes": random_x * 1e3,
        }
        checks = []
        for input_case, x in inputs.items():
            expected = reference(x)
            actual = candidate(x)
            torch.cuda.synchronize()
            finite_reference = bool(torch.isfinite(expected).all().item())
            finite_candidate = bool(torch.isfinite(actual).all().item())
            passed = finite_candidate and bool(
                torch.allclose(expected, actual, rtol=spec["rtol"], atol=spec["atol"])
            )
            difference = (expected.float() - actual.float()).abs()
            max_abs = float(difference.max().item()) if difference.numel() else 0.0
            denom = expected.float().abs().clamp_min(torch.finfo(torch.float32).tiny)
            max_rel = float((difference / denom).max().item()) if difference.numel() else 0.0
            checks.append(
                {
                    "input_case": input_case,
                    "passed": passed,
                    "max_abs_error": max_abs,
                    "max_rel_error": max_rel,
                    "reference_finite": finite_reference,
                    "candidate_finite": finite_candidate,
                }
            )

        passed = all(item["passed"] for item in checks)
        baseline_timing = None
        candidate_timing = None
        speedup = None
        if passed:
            baseline_timing = _measure(
                triton, lambda: reference(random_x), spec["warmup_ms"], spec["benchmark_repetitions"]
            )
            candidate_timing = _measure(
                triton, lambda: candidate(random_x), spec["warmup_ms"], spec["benchmark_repetitions"]
            )
            baseline_timing["cold_start_discarded"] = True
            candidate_timing["cold_start_discarded"] = True
            speedup = baseline_timing["median_ms"] / candidate_timing["median_ms"]
        results.append(
            {
                "shape": list(shape),
                "seed": case["seed"],
                "passed": passed,
                "checks": checks,
                "baseline": baseline_timing,
                "candidate": candidate_timing,
                "speedup": speedup,
            }
        )
    return {
        "status": "passed" if all(item["passed"] for item in results) else "failed_verification",
        "gpu_name": torch.cuda.get_device_name(0),
        "gpu_driver": _gpu_driver(),
        "torch_version": torch.__version__,
        "triton_version": triton.__version__,
        "cuda_version": torch.version.cuda,
        "results": results,
    }


def _gpu_driver() -> str | None:
    try:
        result = subprocess.run(
            ["nvidia-smi", "--query-gpu=driver_version", "--format=csv,noheader"],
            check=False,
            capture_output=True,
            text=True,
            timeout=5,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    return result.stdout.strip().splitlines()[0] if result.returncode == 0 and result.stdout.strip() else None


def main() -> None:
    try:
        job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
        print(json.dumps(evaluate(job), separators=(",", ":")))
    except Exception as error:  # structured failure is returned by caller from stderr
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        traceback.print_exc(file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
