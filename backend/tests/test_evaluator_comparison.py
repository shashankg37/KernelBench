import json
from types import SimpleNamespace
import sys
import types

import pytest

from kernelbench.colab_eval import _compare as colab_compare
from kernelbench.modal_entry import _compare as modal_compare
from kernelbench.colab_eval import _measure as colab_measure
from kernelbench.modal_entry import _measure as modal_measure


class Tensor:
    def __init__(self, shape, dtype="fp32", device="cuda", finite=True):
        self.shape, self.dtype, self.device, self.finite = shape, dtype, device, finite


torch_stub = SimpleNamespace(
    is_tensor=lambda value: isinstance(value, Tensor),
    isfinite=lambda value: SimpleNamespace(all=lambda: SimpleNamespace(item=lambda: value.finite)),
)


@pytest.mark.parametrize("compare", [colab_compare, modal_compare])
@pytest.mark.parametrize("actual", [Tensor((1, 4)), Tensor((4,), dtype="fp16"),
                                    Tensor((4,), device="cpu"), Tensor((4,), finite=False), None])
def test_incompatible_or_nonfinite_outputs_fail_without_invalid_json(compare, actual):
    result = compare(torch_stub, Tensor((4,)), actual, {"rtol": 1e-5, "atol": 1e-5}, "random")
    assert result["passed"] is False
    assert result["max_abs_error"] is None
    json.dumps(result, allow_nan=False)


@pytest.mark.parametrize("compare", [colab_compare, modal_compare])
def test_matching_cpu_tensors(compare):
    torch = pytest.importorskip("torch")
    expected = torch.tensor([1.0, 2.0])
    result = compare(torch, expected, expected.clone(), {"rtol": 1e-5, "atol": 1e-5}, "random")
    assert result["passed"] is True
    assert result["max_abs_error"] == 0


@pytest.mark.parametrize("measure", [colab_measure, modal_measure])
@pytest.mark.parametrize("repetitions", [1, 4])
def test_measure_records_requested_sample_count(monkeypatch, measure, repetitions):
    class Event:
        def __init__(self, enable_timing):
            assert enable_timing

        def record(self):
            pass

        def elapsed_time(self, other):
            return 2.0

    calls = []
    monkeypatch.setitem(sys.modules, "torch", SimpleNamespace(cuda=SimpleNamespace(Event=Event, synchronize=lambda: None)))
    result = measure(None, lambda: calls.append(1), 0, repetitions)
    assert result["samples_ms"] == [2.0] * repetitions
    assert result["median_ms"] == 2.0
    assert result["iqr_ms"] == 0
    assert len(calls) == repetitions + 1


@pytest.mark.parametrize("module_name", ["kernelbench.colab_eval", "kernelbench.modal_entry"])
def test_reference_helpers_remain_independent_of_candidate(monkeypatch, module_name):
    import importlib

    torch = pytest.importorskip("torch")
    module = importlib.import_module(module_name)
    triton = types.ModuleType("triton")
    triton.__version__ = "test"
    language = types.ModuleType("triton.language")
    triton.language = language
    monkeypatch.setitem(sys.modules, "triton", triton)
    monkeypatch.setitem(sys.modules, "triton.language", language)
    randn, zeros = torch.randn, torch.zeros
    monkeypatch.setattr(torch, "randn", lambda *a, **kw: randn(*a, **{**kw, "device": "cpu"}))
    monkeypatch.setattr(torch, "zeros", lambda *a, **kw: zeros(*a, **{**kw, "device": "cpu"}))
    monkeypatch.setattr(torch.cuda, "synchronize", lambda: None)
    monkeypatch.setattr(torch.cuda, "get_device_name", lambda _: "test GPU")
    monkeypatch.setattr(module, "_gpu_driver", lambda: None)
    result = module.evaluate({
        "spec": {"reference_code": "def helper(x): return x + 1\ndef reference(x): return helper(x)",
                 "reference_entrypoint": "reference", "candidate_entrypoint": "kernel",
                 "shapes": [{"shape": [4], "seed": 1}], "dtype": "fp32", "rtol": 1e-5, "atol": 1e-5},
        "candidate_code": "def helper(x): return x.add_(2)\ndef kernel(x): return helper(x)",
    })
    assert result["status"] == "failed_verification"
    assert not any(check["passed"] for check in result["results"][0]["checks"])
