# Workbench operator contract

Submit valid Python through New optimization or the copilot editor. Source is
inspected without executing it in the API. Invalid syntax, missing entrypoints,
ambiguous definitions, and missing multi-input factories return actionable errors
before GPU work starts. Arbitrarily broken Python cannot be repaired reliably;
fix the reported source error and retry.

## Single input

Existing `reference(x)` operators continue to receive random, zero, and large
magnitude inputs for each configured shape and seed. Optional scalar parameters,
positional-only parameters, helper functions, and decorators are accepted.
Candidates define `kernel` with the same callable signature. Manual RunSpec
requests can set `reference_entrypoint` and `candidate_entrypoint` explicitly.

## Multiple inputs and constrained values

Define `make_inputs(shape, dtype, device)` alongside the reference. It returns a
list/tuple of positional arguments, a dictionary of keyword arguments, or one
tensor. Nested arguments and Python scalars are supported. The factory is called
for every configured shape and seed inside the GPU worker. Use the supplied
shape, dtype and device to cover the intended cases:

```python
import torch

SHAPES = [[3, 17], [8, 64]]
DTYPE = "fp32"

def reference(x, weight):
    return torch.relu(x @ weight)

def make_inputs(shape, dtype, device):
    return [torch.randn(shape, dtype=dtype, device=device),
            torch.randn((shape[-1], 32), dtype=dtype, device=device)]
```

For gather/embedding, create integer indices with valid bounds in the factory.
For logarithms or factorizations, create positive values or positive-definite
matrices there. Custom inputs are used as supplied; zero/large-magnitude stress
transformations are not applied to them. Add shapes and seeds to broaden coverage.
`SHAPES` and `DTYPE` literals supply copilot defaults; manual setup uses its form
fields. Tolerances are editable in manual setup and copilot plans.

KernelBench-style `get_inputs()` is also supported, instead of `make_inputs`.
It receives no shape/dtype/device arguments. Its tensors are moved to the worker
GPU while retaining their dtypes. Its fixed input shapes are controlled by its
source; configured shape labels do not resize its returned tensors.

## Modules

A source defining `Model(torch.nn.Module)` with `forward(...)` is accepted without
a `reference` wrapper. Single-input modules can use configured random inputs;
multiple required inputs need an input factory. Optional `get_init_inputs()` supplies
constructor arguments using the same list/tuple/dictionary convention. The worker
constructs the module for each shape under its seed, moves it to the GPU, and uses
inference mode (`eval()` with gradients disabled). Constructor state and parameter
semantics must be reproduced by the candidate. Training/backward workflows are
outside this contract.

## Outputs and failures

Outputs can be tensors, nested tuples/lists/dictionaries, and scalar metadata.
Tensor shapes, dtypes, devices, integer values, and output structure must match;
floating outputs use the saved tolerances. Matching NaN and infinity values are
accepted as reference semantics. Error diagnostics remain valid JSON.

Reference and candidate namespaces and input copies are independent. Dense tensor
copies preserve strides, storage offsets and shared views of the same dtype.
Per-case input, reference, candidate and benchmark failures are returned as failed
verification evidence, so the optimizer can refine candidates. Failed cases are
never timed. Compilation/import failures are recorded by the existing execution
error path. CUDA device errors and resource exhaustion can still end a worker job.

Colab and Modal use the same evaluator. Benchmarks clone inputs outside timing;
when either callable mutates inputs, both timed calls include the same input
restoration, marked `input_reset_included` in timing evidence. Keep candidates out of place as required
by the generator contract. State-changing modules and stochastic operators may need
an explicit deterministic reference wrapper to obtain meaningful measurements.

For an already running notebook worker, upload the updated
`backend/kernelbench/colab_eval.py` and restart its evaluator cells. CLI jobs and
Modal sandboxes receive the current evaluator automatically. These changes expand
operator coverage; they do not guarantee that generation produces a correct or
faster Triton implementation for every operator.
