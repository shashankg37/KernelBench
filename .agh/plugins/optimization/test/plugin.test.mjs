import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Value } from '@sinclair/typebox/value'
import { confirmedRunInput, generationInput, getRun, main, optimizeStage, replayRun, submitCandidate } from '../src/index.ts'

test('registers the declared tools and calls the local API with validated inputs', async () => {
  const originalFetch = globalThis.fetch
  const originalToken = process.env.KERNELBENCH_API_TOKEN
  process.env.KERNELBENCH_API_TOKEN = 'test-session-token'
  const tools = new Map()
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/runs\/run-demo$/)
    assert.equal(init?.method, 'GET')
    assert.equal(init?.headers?.authorization, 'Bearer test-session-token')
    return new Response(JSON.stringify({ run_id: 'run-demo', status: 'created' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    main.apply({
      tools: { register(tool) { tools.set(tool.name, tool) } },
      providers: { register() {} },
      skills: { register() {} },
    })
    assert.equal(tools.size, 8)
    assert.equal(tools.has('kernelbench_record_approval'), false)
    assert.equal(Value.Check(getRun.parameters, { run_id: '' }), false)
    const result = await getRun.execute({ run_id: 'run-demo' }, { signal: new AbortController().signal })
    assert.deepEqual(result.structured, { run_id: 'run-demo', status: 'created' })
    assert.equal(tools.has(submitCandidate.name), true)
    assert.equal(tools.has(replayRun.name), true)
  } finally {
    globalThis.fetch = originalFetch
    if (originalToken === undefined) delete process.env.KERNELBENCH_API_TOKEN
    else process.env.KERNELBENCH_API_TOKEN = originalToken
  }
})

test('confirmed run IDs cannot carry edited settings or approval instructions', () => {
  assert.equal(confirmedRunInput('{"kernelbench_confirmed_run_id":"run-confirmed"}'), 'run-confirmed')
  assert.throws(() => confirmedRunInput('{"kernelbench_confirmed_run_id":"run-confirmed","rtol":1}'))
  assert.throws(() => confirmedRunInput('{"kernelbench_confirmed_run_id":"../approval"}'))
})

test('the existing stage consumes the confirmed run, refines failures and stops for human review', async () => {
  const originalFetch = globalThis.fetch
  const originalSelector = process.env.AGNES_GENERATOR_SELECTOR
  process.env.AGNES_GENERATOR_SELECTOR = 'account/agnes-3.0-flash'
  const spec = { operator_id: 'confirmed', split: 'user', reference_code: 'def reference(x): return x',
    shapes: [{ shape: [17] }], dtype: 'fp32', rtol: 1e-5, atol: 1e-5,
    iteration_budget: 2, gpu_time_budget_seconds: 100, playbook_rule_ids: [] }
  const candidates = []
  const requests = []
  let generated = 0
  let refinements = 0
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname
    const body = init?.body ? JSON.parse(init.body) : undefined
    requests.push({ path, body })
    let response = {}
    if (path === '/playbook') response = { rules: [] }
    else if (path === '/runs/run-confirmed' && init.method === 'GET') response = { spec, candidates }
    else if (path.endsWith('/candidates')) {
      response = { ...body, candidate_id: `candidate-${candidates.length}`, gate: { passed: true } }
      candidates.push(response)
    } else if (path.endsWith('/evaluate')) {
      response = { status: generated === 1 ? 'failed_verification' : 'passed', elapsed_seconds: 1,
        results: [{ shape: [17], passed: generated !== 1, speedup: generated === 1 ? null : 1.5 }] }
    } else if (!path.endsWith('/harness/claim') && !path.endsWith('/model-calls') && !path.endsWith('/planner-output') && !path.endsWith('/finish')) {
      assert.fail(`Unexpected request ${path}`)
    }
    return new Response(JSON.stringify(response), { status: 200 })
  }
  const ctx = {
    sessionKey: 'real-workflow-stage-test',
    turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
    sideCall: {
      prepare: async request => request,
      invoke: async request => {
        assert.equal(request.label, 'kernelbench.generate') // No second initial planning call.
        generated++
        return { status: 'ok', latencyMs: 1, text: JSON.stringify({ candidates: [0, 1, 2].map(i => ({ code: `candidate ${generated}/${i}`, strategy_note: 'fixture' })) }) }
      },
    },
    prepareRequest: async request => { assert.deepEqual(request.tools, []); return request },
    model: { complete: async request => {
      refinements++
      assert.match(request.system, /recorded candidate evidence/)
      return [{ type: 'text_delta', delta: 'Fix the recorded numerical mismatch.' }]
    } },
  }
  try {
    const output = await optimizeStage.run(ctx, { input: '{"kernelbench_confirmed_run_id":"run-confirmed"}' }, new AbortController().signal)
    assert.equal(output.run_id, 'run-confirmed')
    assert.equal(output.status, 'awaiting_human_approval')
    assert.equal(generated, 2)
    assert.equal(refinements, 1)
    assert.equal(requests.filter(r => r.path.endsWith('/harness/claim')).length, 1)
    assert.equal(requests.filter(r => r.path.endsWith('/evaluate')).length, 6)
    assert.equal(requests.some(r => r.path === '/runs'), false)
    assert.equal(requests.some(r => r.path.includes('/approval')), false)
    assert.equal(requests.find(r => r.path.endsWith('/finish')).body.best_candidate_id, output.best_candidate.candidate_id)
    assert.equal(spec.rtol, 1e-5)
  } finally {
    globalThis.fetch = originalFetch
    if (originalSelector === undefined) delete process.env.AGNES_GENERATOR_SELECTOR
    else process.env.AGNES_GENERATOR_SELECTOR = originalSelector
  }
})


test('manual input is a narrow server reservation, not a prompt or changed spec', () => {
  const value = { run_id: 'run-manual', generation_id: 'a'.repeat(32), round_index: 0 }
  assert.deepEqual(generationInput(JSON.stringify({ kernelbench_generation: value })), value)
  for (const input of [
    { kernelbench_generation: { ...value, rtol: 1 } },
    { kernelbench_generation: { ...value, round_index: -1 } },
    { kernelbench_generation: { ...value, run_id: '../approval' } },
    { kernelbench_generation: value, approve: true },
    { kernelbench_generation: null },
  ]) assert.throws(() => generationInput(JSON.stringify(input)))
})

for (const alwaysInvalid of [false, true]) {
  test(`manual generation audits retries and never evaluates or finishes (invalid=${alwaysInvalid})`, async () => {
    const originalFetch = globalThis.fetch
    const originalSelector = process.env.AGNES_GENERATOR_SELECTOR
    process.env.AGNES_GENERATOR_SELECTOR = 'account/agnes-3.0-flash'
    const generation_id = 'a'.repeat(32)
    const requests = [], calls = []
    let attempts = 0
    const spec = { reference_code: 'def reference(x): return x', shapes: [{ shape: [17] }],
      dtype: 'fp32', iteration_budget: 2, playbook_rule_ids: ['selected'] }
    globalThis.fetch = async (url, init) => {
      const path = new URL(url).pathname
      requests.push(path)
      let result
      if (path === '/runs/run-manual' && init.method === 'GET') result = { spec,
        candidates: [{ candidate_id: 'previous', round_index: 0, gate: { passed: false }, evaluations: [] }],
        events: [{ event_type: 'generation.started', data: { generation_id, round_index: 1 } }] }
      else if (path === '/playbook') result = { rules: [{ rule_id: 'selected', pattern: 'selected rule' }, { rule_id: 'other' }] }
      else if (path === `/runs/run-manual/generation/${generation_id}/model-calls` && init.method === 'POST') {
        calls.push(JSON.parse(init.body)); result = {}
      } else assert.fail(`Manual generation invoked unexpected action: ${path}`)
      return new Response(JSON.stringify(result), { status: 200 })
    }
    const ctx = {
      sessionKey: 'manual-test',
      turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
      sideCall: {
        prepare: async request => request,
        invoke: async request => {
          attempts++
          assert.equal(request.label, 'kernelbench.generate')
          assert.match(request.messages[0].content[0].text, /selected rule/)
          assert.match(request.messages[0].content[0].text, /previous/)
          return { status: 'ok', latencyMs: 1, text: (!alwaysInvalid && attempts === 1 ? 'Here is the batch: ' : '') + JSON.stringify({ candidates: [0, 1, 2].map(i => ({
            code: alwaysInvalid ? 'duplicate' : `def kernel(x): return x # ${i}`,
            strategy_note: 'fixture',
          })) }) }
        },
      },
    }
    try {
      const execute = () => optimizeStage.run(ctx, { input: JSON.stringify({ kernelbench_generation: {
        run_id: 'run-manual', generation_id, round_index: 1,
      } }) }, new AbortController().signal)
      if (alwaysInvalid) await assert.rejects(execute, /distinct complete candidates/)
      else assert.equal((await execute()).status, 'generated')
      assert.equal(attempts, alwaysInvalid ? 3 : 2)
      assert.equal(calls.length, attempts)
      assert.equal(calls[0].output.includes(alwaysInvalid ? 'duplicate' : 'Here is the batch:'), true)
      assert.equal(requests.some(path => /evaluate|finish|claim|approval/.test(path)), false)
    } finally {
      globalThis.fetch = originalFetch
      if (originalSelector === undefined) delete process.env.AGNES_GENERATOR_SELECTOR
      else process.env.AGNES_GENERATOR_SELECTOR = originalSelector
    }
  })
}

for (const invalid of [false, true, "invalid_score", "refused"]) {
  test(`ranking-only mode uses verified GPU evidence and ${invalid ? `falls back (${invalid})` : 'records Sys1 scores'}`, async () => {
    const oldFetch = globalThis.fetch
    const oldEnabled = process.env.KERNELBENCH_SYS1_ENABLED
    const oldRoute = process.env.AGNES_SYS1_ROUTE
    process.env.KERNELBENCH_SYS1_ENABLED = 'true'
    process.env.AGNES_SYS1_ROUTE = 'test/sys1'
    const requests = []
    const candidates = [
      { candidate_id: 'fast', code: 'fast kernel', gate: { passed: true }, evaluations: [{ status: 'passed', results: [{ shape: [17], passed: true, speedup: 2 }] }] },
      { candidate_id: 'stable', code: 'stable kernel', gate: { passed: true }, evaluations: [{ status: 'passed', results: [{ shape: [17], passed: true, speedup: 1.2 }] }] },
      { candidate_id: 'failed', code: 'failed kernel', gate: { passed: true }, evaluations: [{ status: 'failed', results: [{ shape: [17], passed: false, speedup: 5 }] }] },
      { candidate_id: 'missing', code: 'missing evidence', gate: { passed: true }, evaluations: [{ status: 'passed', results: [] }] },
      { candidate_id: 'ungated', code: 'ungated kernel', gate: { passed: false }, evaluations: [{ status: 'passed', results: [{ shape: [17], passed: true, speedup: 3 }] }] },
    ]
    globalThis.fetch = async (url, init) => {
      const path = new URL(url).pathname
      requests.push({ path, body: init.body ? JSON.parse(init.body) : undefined })
      assert.ok(['/runs/run-ranked', '/runs/run-ranked/model-calls', '/runs/run-ranked/sys1-decisions'].includes(path))
      return new Response(JSON.stringify(path === '/runs/run-ranked' ? { spec: { shapes: [{ shape: [17] }] }, candidates } : {}))
    }
    const ctx = { sideCall: {
      prepare: async request => {
        assert.equal(request.label, 'kernelbench.sys1.rank')
        assert.equal(request.messages, undefined)
        assert.equal(request.system, undefined)
        const text = JSON.stringify(request.payload)
        assert.match(text, /speedup/)
        assert.ok(Buffer.byteLength(JSON.stringify({ model: 'agnes-sys1-1.0', ...request.payload })) < 8192)
        assert.ok(!text.includes('failed kernel') && !text.includes('missing evidence') && !text.includes('ungated kernel'))
        return request
      },
      invoke: async () => invalid === 'refused' ? { status: 'refused', reason: 'fixture', invocationId: 'fixture' } : ({ status: 'ok', text: '{}', latencyMs: 1, json: invalid === true ? {} : {
        rank_0: { type: 'score', score: invalid === 'invalid_score' ? 99 : 1.2 }, risk_0: { type: 'noul', noul: 0.2 },
        rank_1: { type: 'score', score: 3.6 }, risk_1: { type: 'noul', noul: 0.1 },
      } }),
    } }
    try {
      const result = await optimizeStage.run(ctx, { input: '{"kernelbench_ranking_run_id":"run-ranked"}' }, new AbortController().signal)
      assert.equal(result.status, 'ranked')
      const ranked = requests.find(request => request.path.endsWith('/sys1-decisions')).body
      assert.equal(ranked.decisions.length, 2)
      const call = requests.find(request => request.path.endsWith('/model-calls')).body
      assert.ok(Number.isFinite(call.latency_ms))
      assert.ok(JSON.parse(call.prompt).questions.rank_0)
      if (invalid) {
        assert.equal(ranked.model, 'rule-fallback')
        assert.equal(ranked.decisions[0].candidate_id, 'fast')
      } else {
        assert.ok(ranked.decisions[1].rank_score > ranked.decisions[0].rank_score)
      }
    } finally {
      globalThis.fetch = oldFetch
      if (oldEnabled === undefined) delete process.env.KERNELBENCH_SYS1_ENABLED
      else process.env.KERNELBENCH_SYS1_ENABLED = oldEnabled
      if (oldRoute === undefined) delete process.env.AGNES_SYS1_ROUTE
      else process.env.AGNES_SYS1_ROUTE = oldRoute
    }
  })
}
