"""User-supplied attention operator, normalized from the pasted text."""
import math

import torch
from torch import Tensor, nn


def attention_kernel(q: Tensor, k: Tensor, v: Tensor, causal: bool):
    scale = 1.0 / math.sqrt(q.shape[-1])
    scores = torch.matmul(q, k.transpose(-2, -1)) * scale
    if causal:
        mask = torch.ones(scores.shape[-2:], dtype=torch.bool, device=q.device).triu(1)
        scores = scores.masked_fill(mask, float("-inf"))
    p = torch.softmax(scores, dim=-1)
    return torch.matmul(p, v), p


@torch.library.custom_op("myattn::sdpa", mutates_args=())
def sdpa(q: Tensor, k: Tensor, v: Tensor, causal: bool) -> Tensor:
    out, _ = attention_kernel(q, k, v, causal)
    return out


@sdpa.register_fake
def _(q, k, v, causal):
    B, H, Nq, _ = q.shape
    return q.new_empty((B, H, Nq, v.shape[-1]))


def setup_context(ctx, inputs, output):
    q, k, v, causal = inputs
    ctx.save_for_backward(q, k, v)
    ctx.causal = causal


def backward(ctx, grad):
    q, k, v = ctx.saved_tensors
    out, p = attention_kernel(q, k, v, ctx.causal)
    scale = 1.0 / math.sqrt(q.shape[-1])
    dv = p.transpose(-2, -1) @ grad
    ds = p * (grad @ v.transpose(-2, -1) - (grad * out).sum(-1, keepdim=True))
    dq = (ds @ k) * scale
    dk = (ds.transpose(-2, -1) @ q) * scale
    return dq, dk, dv, None


sdpa.register_autograd(backward, setup_context=setup_context)


class MultiHeadAttention(nn.Module):
    def __init__(self, embed_dim=512, num_heads=8):
        super().__init__()
        assert embed_dim % num_heads == 0
        self.H, self.D = num_heads, embed_dim // num_heads
        self.qkv = nn.Linear(embed_dim, 3 * embed_dim)
        self.proj = nn.Linear(embed_dim, embed_dim)

    def forward(self, x, causal=False):
        B, N, E = x.shape
        qkv = self.qkv(x).view(B, N, 3, self.H, self.D)
        q, k, v = qkv.permute(2, 0, 3, 1, 4).contiguous().unbind(0)
        out = torch.ops.myattn.sdpa(q, k, v, causal)
        return self.proj(out.transpose(1, 2).reshape(B, N, E))
