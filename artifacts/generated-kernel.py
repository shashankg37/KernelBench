import torch
import triton
import triton.language as tl

@triton.jit
def _triton_kernel_v1(x_ptr, out_ptr, N, BLOCK: tl.constexpr):
    pid = tl.program_id(0)
    offsets = pid * BLOCK + tl.arange(0, BLOCK)
    mask = offsets < N
    vals = tl.load(x_ptr + offsets, mask=mask, other=0.0)
    res = vals * 1.5 + 0.25
    res = tl.maximum(res, 0.0)
    tl.store(out_ptr + offsets, res, mask=mask)

def kernel(x):
    out = torch.empty_like(x)
    N = x.numel()
    BLOCK = 1024
    grid = (triton.cdiv(N, BLOCK),)
    _triton_kernel_v1[grid](x, out, N, BLOCK=BLOCK, num_warps=4)
    return out
