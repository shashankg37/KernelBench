"""CPU contract regressions; GPU kernels still require worker verification."""
import json
from types import SimpleNamespace

import pytest

from kernelbench.colab_eval import _clone_inputs, _compare, _evaluate_cases
from kernelbench.models import RunSpec
from kernelbench.operators import inspect_operator


def test_contract_accepts_multi_input_and_kernelbench_model_without_execution():
    code = "def reference(x, y): return x @ y\ndef make_inputs(shape, dtype, device): return []"
    assert inspect_operator(code)["input_factory"] == "make_inputs"
    model = "class Model:\n    def forward(self, x): return x\ndef get_inputs(): return []"
    assert inspect_operator(model)["model_class"] is True
    RunSpec(operator_id="model", reference_code=model, shapes=[{"shape": [2]}])
    # Decorators, optional arguments and positional-only parameters are valid.
    assert inspect_operator("@torch.no_grad()\ndef reference(x, /, scale=2): return x * scale")["entrypoint"] == "reference"


@pytest.mark.parametrize("code, message", [
    ("def reference(:", "line 1"),
    ("def other(x): return x", "Define reference"),
    ("def reference(x, y): return x+y", "Multiple required inputs"),
    ("class Model:\n    pass", "require a synchronous forward"),
    ("def reference(x): return x\nSHAPES = compute()", "literal"),
])
def test_broken_contract_reports_actionable_error(code, message):
    with pytest.raises(ValueError, match=message):
        inspect_operator(code)


@pytest.fixture
def torch():
    return pytest.importorskip("torch")


def run(torch, reference, candidate, shapes=None):
    spec = RunSpec(operator_id="complex", reference_code=reference, shapes=[{"shape": shape} for shape in (shapes or [[3, 5], [2, 7]])])
    def bench(function, **kwargs):
        function()
        function()
        return 1.0
    return _evaluate_cases({"spec": spec.model_dump(mode="json"), "candidate_code": candidate},
                           torch, SimpleNamespace(testing=SimpleNamespace(do_bench=bench)), None, device="cpu")


@pytest.mark.parametrize("body, factory", [
    ("return x @ y", "return [torch.randn(shape, dtype=dtype, device=device), torch.randn((shape[-1], 4), dtype=dtype, device=device)]"),
    ("return torch.gather(x, -1, index)", "return dict(x=torch.randn(shape, dtype=dtype, device=device), index=torch.zeros(shape, dtype=torch.int64, device=device))"),
    ("return torch.log(x)", "return [torch.rand(shape, dtype=dtype, device=device) + 0.1]"),
    ("return {\"stats\": [x.mean(-1), x.max(-1)], \"all\": (x.softmax(-1), None)}", "return [torch.randn(shape, dtype=dtype, device=device).T]"),
    ("return x * torch.rsqrt(x.square().mean(-1, keepdim=True) + 1e-6)", "return [torch.randn(shape, dtype=dtype, device=device)]"),
])
def test_complex_inputs_and_outputs(torch, body, factory):
    signature = "x, y" if "@ y" in body else "x, index" if "gather" in body else "x"
    source = f"def reference({signature}):\n    {body}\ndef make_inputs(shape, dtype, device):\n    {factory}"
    candidate = f"def kernel({signature}):\n    {body}"
    results = run(torch, source, candidate)
    assert all(result["passed"] for result in results), results
    json.dumps(results, allow_nan=False)


def test_module_with_constructor_arguments(torch):
    source = """class Model(torch.nn.Module):
    def __init__(self, scale):
        super().__init__()
        self.scale = scale
    def forward(self, x):
        return x * self.scale

def get_init_inputs(): return [3]
def get_inputs(): return [torch.randn(3, 5)]
"""
    assert all(result["passed"] for result in run(torch, source, "def kernel(x): return x * 3"))


def test_single_input_module_uses_configured_shapes(torch):
    source = "class Model(torch.nn.Module):\n    def forward(self, x): return x.relu()"
    assert all(result["passed"] for result in run(torch, source, "def kernel(x): return x.relu()"))


def test_legacy_single_tensor_and_global_isolation(torch):
    source = "def helper(x): return x * 2\ndef reference(x): return helper(x)"
    candidate = "def helper(x): return x * 99\ndef kernel(x): return x * 2"
    results = run(torch, source, candidate)
    assert all(result["passed"] for result in results)
    assert len(results[0]["checks"]) == 3


def test_inplace_reference_has_independent_inputs(torch):
    results = run(torch, "def reference(x): return x.add_(1)", "def kernel(x): return x + 1")
    assert all(result["passed"] for result in results)
    assert results[0]["baseline"]["input_reset_included"] is True
    assert results[0]["candidate"]["input_reset_included"] is True


def test_runtime_error_is_feedback_and_does_not_time_or_skip_remaining_shapes(torch):
    results = run(torch, "def reference(x): return x", "def kernel(x): raise RuntimeError('broken launch')")
    assert len(results) == 2
    assert all(not result["passed"] and result["baseline"] is None for result in results)
    assert results[0]["checks"][0]["stage"] == "candidate"
    assert "broken launch" in results[0]["checks"][0]["reason"]


def test_comparison_rejects_broadcast_dtype_and_structure_mismatches(torch):
    expected = torch.ones(3, 5)
    for actual in (torch.ones(1, 5), expected.half(), [expected]):
        assert not _compare(torch, expected, actual, 1e-5, 1e-5)["passed"]
    indices = torch.tensor([2**60], dtype=torch.int64)
    assert not _compare(torch, indices, indices + 1, 1, 1)["passed"]
    assert not _compare(torch, {"x": expected}, {"y": expected}, 1e-5, 1e-5)["passed"]


def test_matching_nonfinite_and_empty_outputs_are_json_safe(torch):
    expected = (torch.tensor([float("nan"), float("inf"), -float("inf")]), torch.empty(0))
    result = _compare(torch, expected, expected, 1e-5, 1e-5)
    assert result["passed"]
    json.dumps(result, allow_nan=False)
    assert not _compare(torch, torch.tensor([float("inf")]), torch.tensor([-float("inf")]), 1e-5, 1e-5)["passed"]


def test_clones_preserve_strides_offsets_and_shared_views(torch):
    base = torch.arange(40).reshape(4, 10)
    a, b = base[:, 1::2], base[:, 3::2]
    copied_a, copied_b = _clone_inputs(torch, [a, b])
    assert copied_a.stride() == a.stride()
    assert copied_a.storage_offset() == a.storage_offset()
    assert copied_a.untyped_storage().data_ptr() == copied_b.untyped_storage().data_ptr()
    copied_a[0, 1] = -1
    assert copied_b[0, 0] == -1 and base[0, 3] == 3
    expanded = torch.ones(1, 3).expand(4, 3)
    assert _clone_inputs(torch, expanded).stride() == expanded.stride()


def test_invalid_factory_is_feedback_for_each_shape(torch):
    source = "def reference(x): return x\ndef make_inputs(shape, dtype, device): raise ValueError('supply positive dimensions')"
    results = run(torch, source, "def kernel(x): return x")
    assert len(results) == 2 and all(not result["passed"] for result in results)
    assert results[0]["checks"][0]["stage"] == "inputs"


@pytest.mark.parametrize("factory", ["def make_inputs(): return []", "def get_inputs(x): return []"])
def test_factory_signature_is_checked_before_execution(factory):
    with pytest.raises(ValueError, match="positional arguments"):
        inspect_operator("def reference(x): return x\n" + factory)
