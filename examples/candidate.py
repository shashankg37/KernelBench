@triton.jit
def _fused_affine_relu(x_ptr, y_ptr, n_elements, BLOCK_SIZE: tl.constexpr):
    offsets = tl.program_id(0) * BLOCK_SIZE + tl.arange(0, BLOCK_SIZE)
    mask = offsets < n_elements
    x = tl.load(x_ptr + offsets, mask=mask, other=0.0)
    y = tl.maximum(x * 2.0 + 1.0, 0.0)
    tl.store(y_ptr + offsets, y, mask=mask)


def kernel(x):
    output = torch.empty_like(x)
    n_elements = x.numel()
    _fused_affine_relu[(triton.cdiv(n_elements, 256),)](x, output, n_elements, BLOCK_SIZE=256)
    return output
