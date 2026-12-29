import pytest
import torch
import torch.nn.functional as F

from attention_operator import MultiHeadAttention, sdpa


def inputs(nq=3, nk=3, d=4, dv=4, dtype=torch.float64, noncontiguous=False):
    torch.manual_seed(42)
    result = []
    for n, width in ((nq, d), (nk, d), (nk, dv)):
        shape = (2, 2, width, n) if noncontiguous else (2, 2, n, width)
        x = torch.randn(shape, dtype=dtype)
        if noncontiguous:
            x = x.transpose(-1, -2)
        result.append(x.requires_grad_())
    return tuple(result)


@pytest.mark.parametrize("causal", [False, True])
@pytest.mark.parametrize("nq,nk,dv", [(3, 3, 4), (2, 5, 7), (5, 2, 3), (1, 1, 1)])
@pytest.mark.parametrize("dtype", [torch.float64, torch.float32])
@pytest.mark.parametrize("noncontiguous", [False, True])
def test_forward_and_backward(causal, nq, nk, dv, dtype, noncontiguous):
    q, k, v = inputs(nq, nk, dv=dv, dtype=dtype, noncontiguous=noncontiguous)
    actual = sdpa(q, k, v, causal)
    expected = F.scaled_dot_product_attention(q, k, v, is_causal=causal)
    tol = dict(atol=2e-6, rtol=2e-5) if dtype == torch.float32 else dict(atol=1e-10, rtol=1e-9)
    torch.testing.assert_close(actual, expected, **tol)
    grad = torch.randn_like(actual)
    actual_grads = torch.autograd.grad(actual, (q, k, v), grad)
    expected_grads = torch.autograd.grad(expected, (q, k, v), grad)
    for a, e in zip(actual_grads, expected_grads):
        torch.testing.assert_close(a, e, **tol)


@pytest.mark.parametrize("causal", [False, True])
def test_gradcheck(causal):
    assert torch.autograd.gradcheck(lambda q, k, v: sdpa(q, k, v, causal), inputs())


@pytest.mark.parametrize("causal", [False, True])
def test_opcheck(causal):
    torch.library.opcheck(torch.ops.myattn.sdpa.default, (*inputs(), causal))


@pytest.mark.parametrize("causal", [False, True])
def test_compile_training(causal):
    args = inputs()
    compiled = torch.compile(lambda q, k, v: sdpa(q, k, v, causal), backend="aot_eager", fullgraph=True)
    actual = compiled(*args)
    expected = sdpa(*args, causal)
    torch.testing.assert_close(actual, expected)
    for a, e in zip(torch.autograd.grad(actual.sum(), args), torch.autograd.grad(expected.sum(), args)):
        torch.testing.assert_close(a, e)


@pytest.mark.parametrize("causal", [False, True])
def test_module(causal):
    torch.manual_seed(12)
    model = MultiHeadAttention()
    x = torch.randn(2, 128, 512, requires_grad=True)
    actual = model(x, causal=causal)
    qkv = model.qkv(x).view(2, 128, 3, model.H, model.D)
    q, k, v = qkv.permute(2, 0, 3, 1, 4).contiguous().unbind(0)
    ref = F.scaled_dot_product_attention(q, k, v, is_causal=causal)
    expected = model.proj(ref.transpose(1, 2).reshape(2, 128, 512))
    assert actual.shape == (2, 128, 512)
    torch.testing.assert_close(actual, expected, atol=2e-6, rtol=2e-5)
    params = (x, *model.parameters())
    for a, e in zip(torch.autograd.grad(actual.square().mean(), params), torch.autograd.grad(expected.square().mean(), params)):
        torch.testing.assert_close(a, e, atol=2e-6, rtol=2e-5)
