"""Standalone GPU evaluator copied to the Colab worker by the notebook user."""

from __future__ import annotations

import math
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
    if any(not math.isfinite(sample) or sample <= 0 for sample in samples):
        raise ValueError("Benchmark samples must be finite and positive")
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


def _map_tensors(torch: Any, value: Any, transform: Any) -> Any:
    if isinstance(value, torch.Tensor):
        return transform(value)
    if isinstance(value, dict):
        return {key: _map_tensors(torch, item, transform) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        items = [_map_tensors(torch, item, transform) for item in value]
        return tuple(items) if isinstance(value, tuple) else items
    return value


def _clone_inputs(torch: Any, value: Any, device: str | None = None) -> Any:
    # Preserve storage aliases, offsets and strides, including sliced/broadcast
    # views. clone() alone makes many noncontiguous inputs contiguous.
    memo = {}
    storages = {}
    def clone(tensor):
        if id(tensor) not in memo:
            if tensor.layout == torch.strided:
                storage = tensor.untyped_storage()
                key = (tensor.device, storage.data_ptr(), storage.nbytes(), tensor.dtype)
                if key not in storages:
                    flat = tensor.detach().as_strided((storage.nbytes() // tensor.element_size(),), (1,), 0)
                    storages[key] = flat.to(device=device, copy=True) if device else flat.clone()
                memo[id(tensor)] = storages[key].as_strided(tensor.size(), tensor.stride(), tensor.storage_offset())
            else:
                memo[id(tensor)] = tensor.detach().to(device=device).clone() if device else tensor.detach().clone()
        return memo[id(tensor)]
    return _map_tensors(torch, value, clone)


def _arguments(value: Any) -> tuple:
    if isinstance(value, dict):
        return (), value
    if isinstance(value, (list, tuple)):
        return tuple(value), {}
    return (value,), {}


def _compare(torch: Any, expected: Any, actual: Any, rtol: float, atol: float) -> dict:
    leaves = []
    def visit(left, right, path):
        if isinstance(left, torch.Tensor):
            if not isinstance(right, torch.Tensor):
                raise ValueError(f"{path}: expected a tensor")
            if left.shape != right.shape or left.dtype != right.dtype or left.device != right.device:
                raise ValueError(f"{path}: output shape, dtype or device differs from reference")
            finite_left = bool(torch.isfinite(left).all().item())
            finite_right = bool(torch.isfinite(right).all().item())
            floating = left.is_floating_point() or left.is_complex()
            passed = bool(torch.allclose(left, right, rtol=rtol, atol=atol, equal_nan=True)) if floating else bool(torch.equal(left, right))
            # Matching NaN/Inf values are part of an operator's semantics. Keep
            # diagnostics JSON-safe even for mismatching nonfinite values.
            a, b = left.to(torch.complex128 if left.is_complex() else torch.float64), right.to(torch.complex128 if right.is_complex() else torch.float64)
            mask = torch.isfinite(a) & torch.isfinite(b)
            difference = (a[mask] - b[mask]).abs()
            denom = a[mask].abs().clamp_min(torch.finfo(torch.float64).tiny)
            max_abs = float(difference.max().item()) if difference.numel() else 0.0
            relative = difference / denom
            max_rel = float(relative.max().item()) if relative.numel() else 0.0
            leaves.append({"passed": passed, "reference_finite": finite_left, "candidate_finite": finite_right,
                           "max_abs_error": max_abs if math.isfinite(max_abs) else None,
                           "max_rel_error": max_rel if math.isfinite(max_rel) else None})
        elif isinstance(left, dict):
            if not isinstance(right, dict) or left.keys() != right.keys():
                raise ValueError(f"{path}: output dictionary keys differ")
            for key in left:
                visit(left[key], right[key], f"{path}[{key!r}]")
        elif isinstance(left, (list, tuple)):
            # torch.return_types named tuples and ordinary tuples are compatible.
            if not isinstance(right, type(left) if isinstance(left, list) else tuple) or len(left) != len(right):
                raise ValueError(f"{path}: output sequence structure differs")
            for i, (a, b) in enumerate(zip(left, right)):
                visit(a, b, f"{path}[{i}]")
        elif left is None or isinstance(left, (bool, int, float, complex, str)):
            matches = type(left) is type(right) and left == right
            if isinstance(left, float) and type(right) is float:
                matches = math.isclose(left, right, rel_tol=rtol, abs_tol=atol) or (math.isnan(left) and math.isnan(right))
            if not matches:
                raise ValueError(f"{path}: scalar output differs")
            leaves.append({"passed": True, "reference_finite": not isinstance(left, float) or math.isfinite(left),
                           "candidate_finite": not isinstance(right, float) or math.isfinite(right),
                           "max_abs_error": 0.0, "max_rel_error": 0.0})
        else:
            raise ValueError(f"{path}: unsupported output type {type(left).__name__}")
    try:
        visit(expected, actual, "output")
    except (ValueError, RuntimeError, TypeError) as error:
        return {"passed": False, "reason": str(error), "max_abs_error": None, "max_rel_error": None,
                "reference_finite": False, "candidate_finite": False}
    return {"passed": all(item["passed"] for item in leaves),
            "reference_finite": all(item["reference_finite"] for item in leaves),
            "candidate_finite": all(item["candidate_finite"] for item in leaves),
            **{key: max((item[key] for item in leaves if item[key] is not None), default=None)
               for key in ("max_abs_error", "max_rel_error")}}


def _evaluate_cases(job: dict, torch: Any, triton: Any, tl: Any, device: str = "cuda", progress=None) -> list:
    report = progress or (lambda *args, **kwargs: None)
    spec = job["spec"]
    # Candidate helper names must never overwrite the reference's globals.
    reference_ns = {"torch": torch, "triton": triton, "tl": tl, "__name__": "kernelbench_reference"}
    candidate_ns = {"torch": torch, "triton": triton, "tl": tl, "__name__": "kernelbench_candidate"}
    _exec_source(spec["reference_code"], "<reference>", reference_ns)
    _exec_source(job["candidate_code"], "<candidate>", candidate_ns)
    candidate = candidate_ns[spec["candidate_entrypoint"]]
    factory = reference_ns.get("make_inputs") or reference_ns.get("get_inputs")
    results = []
    synchronize = torch.cuda.synchronize if device == "cuda" else lambda: None
    for case_index, case in enumerate(spec["shapes"]):
        shape, dtype = tuple(case["shape"]), _dtype(torch, spec["dtype"])
        try:
            torch.manual_seed(case["seed"])
            reference = reference_ns.get(spec["reference_entrypoint"])
            if reference is None and spec["reference_entrypoint"] == "reference" and "Model" in reference_ns:
                init = reference_ns.get("get_init_inputs", lambda: [])()
                args, kwargs = _arguments(init)
                reference = reference_ns["Model"](*args, **kwargs).to(device=device).eval()
            if isinstance(reference, torch.nn.Module):
                reference = reference.to(device=device).eval()
            if not callable(reference) or not callable(candidate):
                raise TypeError("reference and candidate entrypoints must be callable")
            if factory:
                raw = factory(shape, dtype, device) if "make_inputs" in reference_ns else factory()
                inputs = {"custom": _clone_inputs(torch, raw, device=device)}
            else:
                random_x = torch.randn(shape, device=device, dtype=dtype)
                inputs = {"random": random_x, "zeros": torch.zeros_like(random_x), "large_magnitudes": random_x * 1e3}
        except Exception as error:
            results.append({"shape": list(shape), "seed": case["seed"], "passed": False,
                            "checks": [{"input_case": "setup", "stage": "inputs", "passed": False,
                                        "reason": f"{type(error).__name__}: {str(error)[:2000]}"}],
                            "baseline": None, "candidate": None, "speedup": None})
            continue
        def invoke(function, values, seed):
            args, kwargs = _arguments(_clone_inputs(torch, values))
            torch.manual_seed(seed)
            with torch.no_grad():
                return function(*args, **kwargs)
        checks = []
        compilation_key = f"compiling:{case_index}"
        correctness_key = f"correctness:{case_index}"
        benchmark_key = f"benchmarking:{case_index}"
        compilation_done = False
        correctness_started = False
        for input_case, values in inputs.items():
            stage = "reference"
            expected = actual = None
            try:
                # Snapshot before invoking candidate, including aliasing returns.
                expected = _clone_inputs(torch, invoke(reference, values, case["seed"]))
                synchronize()
                stage = "candidate"
                if not compilation_done:
                    report("compiling", "running", key=compilation_key, shape=list(shape))
                actual = invoke(candidate, values, case["seed"])
                synchronize()
                if not compilation_done:
                    report("compiling", "completed", key=compilation_key, shape=list(shape))
                    compilation_done = True
                if not correctness_started:
                    report("correctness", "running", key=correctness_key, shape=list(shape))
                    correctness_started = True
                check = _compare(torch, expected, actual, spec["rtol"], spec["atol"])
            except Exception as error:
                if stage == "candidate" and not compilation_done:
                    report("compiling", "failed", key=compilation_key, shape=list(shape))
                    compilation_done = True
                check = {"passed": False, "stage": stage, "reason": f"{type(error).__name__}: {str(error)[:2000]}",
                         "max_abs_error": None, "max_rel_error": None, "reference_finite": False, "candidate_finite": False}
            finally:
                # Large intermediate/output storages must not survive into timing.
                del expected, actual
            checks.append({"input_case": input_case, **check})
        passed = all(check["passed"] for check in checks)
        report("correctness", "completed" if passed else "failed", key=correctness_key, shape=list(shape))
        if not passed:
            report("benchmarking", "skipped", key=benchmark_key, shape=list(shape))
        baseline_timing = candidate_timing = speedup = None
        if passed:
            values = next(iter(inputs.values()))
            # Clone once outside timing; restore inputs before every sample so
            # in-place operators do not accumulate mutations across repetitions.
            reset_inputs = False
            def prepare_benchmark(function):
                args, kwargs = _arguments(_clone_inputs(torch, values))
                originals = _clone_inputs(torch, (args, kwargs))
                with torch.no_grad():
                    function(*args, **kwargs)
                # Triton pointer writes do not increment tensor version counters.
                mutated = not _compare(torch, originals, (args, kwargs), 0, 0)["passed"]
                def restore(current, original):
                    if isinstance(current, torch.Tensor):
                        count = current.untyped_storage().nbytes() // current.element_size()
                        current.as_strided((count,), (1,), 0).copy_(original.as_strided((count,), (1,), 0))
                    elif isinstance(current, dict):
                        for key in current: restore(current[key], original[key])
                    elif isinstance(current, (list, tuple)):
                        for a, b in zip(current, original): restore(a, b)
                def call():
                    with torch.no_grad():
                        if reset_inputs:
                            restore((args, kwargs), originals)
                        return function(*args, **kwargs)
                return call, mutated
            try:
                report("benchmarking", "running", key=benchmark_key, shape=list(shape))
                baseline_call, baseline_mutates = prepare_benchmark(reference)
                candidate_call, candidate_mutates = prepare_benchmark(candidate)
                reset_inputs = baseline_mutates or candidate_mutates
                baseline_timing = _measure(triton, baseline_call, spec["warmup_ms"], spec["benchmark_repetitions"])
                candidate_timing = _measure(triton, candidate_call, spec["warmup_ms"], spec["benchmark_repetitions"])
                baseline_timing["input_reset_included"] = candidate_timing["input_reset_included"] = reset_inputs
                baseline_timing["cold_start_discarded"] = candidate_timing["cold_start_discarded"] = True
                speedup = baseline_timing["median_ms"] / candidate_timing["median_ms"]
                report("benchmarking", "completed", key=benchmark_key, shape=list(shape))
            except Exception as error:
                report("benchmarking", "failed", key=benchmark_key, shape=list(shape))
                passed = False
                checks.append({"input_case": "benchmark", "passed": False, "stage": "benchmark", "reason": f"{type(error).__name__}: {str(error)[:2000]}"})
                baseline_timing = candidate_timing = speedup = None
        results.append({"shape": list(shape), "seed": case["seed"], "passed": passed, "checks": checks,
                        "baseline": baseline_timing, "candidate": candidate_timing, "speedup": speedup})
    return results


def evaluate(job: dict[str, Any], progress=None) -> dict[str, Any]:
    import torch
    import triton
    import triton.language as tl

    results = _evaluate_cases(job, torch, triton, tl, progress=progress)
    return {"status": "passed" if all(item["passed"] for item in results) else "failed_verification",
            "gpu_name": torch.cuda.get_device_name(0), "gpu_driver": _gpu_driver(), "torch_version": torch.__version__,
            "triton_version": triton.__version__, "cuda_version": torch.version.cuda, "results": results}


def _gpu_driver() -> str | None:
    try:
        result = subprocess.run(["nvidia-smi", "--query-gpu=driver_version", "--format=csv,noheader"], capture_output=True, text=True, timeout=5, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return result.stdout.strip().splitlines()[0] if result.returncode == 0 and result.stdout.strip() else None


def main() -> None:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    print(json.dumps(evaluate(job), separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
