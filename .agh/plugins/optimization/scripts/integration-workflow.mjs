// Local integration driver. Model and GPU responses are supplied by the test.
import { optimizeStage } from '../src/index.ts'

const base = process.env.KERNELBENCH_INTEGRATION_API
if (!base) throw new Error('KERNELBENCH_INTEGRATION_API is required')
process.env.AGNES_GENERATOR_SELECTOR ||= 'test/agnes-3.0-flash'
const originalFetch = globalThis.fetch
globalThis.fetch = (input, init) => originalFetch(new URL(new URL(String(input)).pathname + new URL(String(input)).search, base), init)

const context = {
  sessionKey: 'integration',
  turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
  sideCall: {
    prepare: async (request) => request,
    invoke: async (request) => {
      const response = request.label === 'kernelbench.plan'
        ? { run_spec: { operator_id: 'integration', split: 'user', reference_code: 'def reference(x): return x',
            shapes: [{ shape: [17], seed: 1 }], iteration_budget: 1 }, initial_strategy: 'test' }
        : request.label === 'kernelbench.generate'
          ? { candidates: [1, 2, 3].map((n) => ({ code: `@triton.jit\ndef _kernel(x_ptr, y_ptr, n, BLOCK: tl.constexpr):\n    i = tl.program_id(0) * BLOCK + tl.arange(0, BLOCK)\n    mask = i < n\n    x = tl.load(x_ptr + i, mask=mask, other=0.0)\n    tl.store(y_ptr + i, x, mask=mask)\n\ndef kernel(x):\n    return x + ${n - 1} * 0\n` })) }
          : { decisions: [] }
      return { status: 'ok', latencyMs: 1, text: JSON.stringify(response), json: response }
    },
  },
}

const result = await optimizeStage.run(context, { input: 'integration' }, new AbortController().signal)
process.stdout.write(JSON.stringify({ run_id: result.run_id, status: result.status }))
