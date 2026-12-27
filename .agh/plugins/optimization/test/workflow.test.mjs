import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

process.env.KERNELBENCH_PLUGIN_CONFIG_FILE = fileURLToPath(new URL('./absent-runtime.json', import.meta.url))
process.env.AGNES_GENERATOR_SELECTOR = 'test/agnes-3.0-flash'
const { optimizeStage } = await import('../src/index.ts')

test('RSI continues past the first gain and retains the best verified source', async () => {
  const originalFetch = globalThis.fetch
  const prompts = []
  let round = 0
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    if (path === '/playbook') return Response.json({ rules: [] })
    if (path === '/runs') return Response.json({ run_id: 'rsi-test' })
    if (path === '/runs/rsi-test') return Response.json({ spec: {}, candidates: [] })
    if (path.endsWith('/rsi-context')) return Response.json({ incumbent: {
      run_id: 'prior-run', candidate_id: 'prior-candidate', code: 'prior verified source',
      median_speedup: 1.1, shape_speedups: [1.1],
    } })
    if (path.endsWith('/candidate-batches')) {
      round++
      return Response.json({ candidates: JSON.parse(init.body).candidates.map((candidate, index) => ({
        ...candidate, candidate_id: `r${round}c${index}`, gate: { passed: true },
      })) })
    }
    if (path.endsWith('/evaluate')) return Response.json({
      status: 'passed', elapsed_seconds: 1, results: [{ speedup: round === 1 ? 1.5 : 1.2 }],
    })
    return Response.json({ ok: true })
  }
  const context = {
    sessionKey: 'test', turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
    sideCall: {
      prepare: async (request) => request,
      invoke: async (request) => {
        const prompt = request.messages[0].content[0].text
        let text
        if (request.label === 'kernelbench.plan') text = JSON.stringify({
          run_spec: { operator_id: 'demo', split: 'dev', iteration_budget: 2, rsi_enabled: true },
          initial_strategy: 'baseline',
        })
        else if (request.label === 'kernelbench.generate') {
          prompts.push(prompt)
          text = JSON.stringify({ candidates: [1, 2, 3].map((n) => ({ code: `source ${prompts.length} ${n}` })) })
        } else if (request.label === 'kernelbench.refine') text = 'Try another tile size'
        else throw new Error(`Unexpected call ${request.label}`)
        return { status: 'ok', latencyMs: 1, text }
      },
    },
  }
  try {
    const result = await optimizeStage.run(context, { input: 'RSI demo' }, new AbortController().signal)
    assert.equal(round, 2)
    assert.equal(result.best_candidate.candidate_id, 'r1c0')
    assert.match(prompts[0], /prior verified source/)
    assert.match(prompts[0], /prior-run/)
    assert.match(prompts[1], /source 1 1/)
    assert.match(prompts[1], /"median_speedup":1.5/)
    assert.equal(result.stop_reason, 'iteration budget reached')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('records a run failure when workflow persistence fails', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    calls.push({ path, body: init?.body && JSON.parse(init.body) })
    if (path === '/playbook') return Response.json({ rules: [] })
    if (path === '/runs') return Response.json({ run_id: 'run-test' })
    if (path.endsWith('/model-calls')) return Response.json({ detail: 'write failed' }, { status: 503 })
    if (path.endsWith('/fail')) return Response.json({ status: 'failed' })
    throw new Error(`Unexpected request ${path}`)
  }
  const context = {
    sessionKey: 'test',
    turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
    sideCall: {
      prepare: async (request) => request,
      invoke: async () => ({
        status: 'ok', latencyMs: 1,
        text: JSON.stringify({ run_spec: { operator_id: 'demo' }, initial_strategy: 'baseline' }),
      }),
    },
  }
  try {
    await assert.rejects(optimizeStage.run(context, { input: 'demo' }, new AbortController().signal), /write failed/)
    assert.deepEqual(calls.at(-1), { path: '/runs/run-test/fail', body: { reason: 'Workflow interrupted' } })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('coordinates a complete run using recorded evaluation results', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    calls.push({ path, method: init?.method, body: init?.body && JSON.parse(init.body) })
    if (path === '/playbook') return Response.json({ rules: [] })
    if (path === '/runs') return Response.json({ run_id: 'run-test' })
    if (path === '/runs/run-test') return Response.json({ spec: {}, candidates: [] })
    if (path.endsWith('/candidate-batches')) return Response.json({ candidates: JSON.parse(init.body).candidates.map((candidate, index) => ({
      ...candidate, candidate_id: `c${index + 1}`, gate: { passed: true },
    })) })
    if (path.endsWith('/evaluate')) return Response.json({ status: 'passed', elapsed_seconds: 1, results: [{ speedup: 1.5 }] })
    return Response.json({ ok: true })
  }
  const context = {
    sessionKey: 'test',
    turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
    sideCall: {
      prepare: async (request) => request,
      invoke: async (request) => {
        const response = request.label === 'kernelbench.plan'
          ? { run_spec: { operator_id: 'demo', split: 'user', iteration_budget: 1 }, initial_strategy: 'baseline' }
          : request.label === 'kernelbench.generate'
            ? { candidates: [1, 2, 3].map((n) => ({ code: `candidate ${n}` })) }
            : { decisions: [] }
        return { status: 'ok', latencyMs: 1, text: JSON.stringify(response), json: response }
      },
    },
  }
  try {
    const result = await optimizeStage.run(context, { input: 'demo' }, new AbortController().signal)
    assert.equal(result.status, 'awaiting_human_approval')
    assert.equal(result.best_candidate.median_speedup, 1.5)
    assert.equal(calls.filter((call) => call.path.endsWith('/evaluate')).length, 3)
    assert.equal(calls.filter((call) => call.path.endsWith('/finish')).length, 1)
    assert.equal(calls.some((call) => call.path.endsWith('/fail')), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('does not reuse an old result when evaluation is already running', async () => {
  const originalFetch = globalThis.fetch
  let snapshots = 0
  globalThis.fetch = async (url) => {
    const path = new URL(String(url)).pathname
    if (path === '/playbook') return Response.json({ rules: [] })
    if (path === '/runs') return Response.json({ run_id: 'run-test' })
    if (path === '/runs/run-test') { snapshots++; return Response.json({ spec: {}, candidates: [] }) }
    if (path.endsWith('/candidate-batches')) return Response.json({ candidates: [1, 2, 3].map((n) => ({
      candidate_id: `c${n}`, code: `candidate ${n}`, gate: { passed: true },
    })) })
    if (path.endsWith('/evaluate')) return Response.json({ detail: 'already in progress' }, { status: 409 })
    return Response.json({ ok: true })
  }
  const context = {
    sessionKey: 'test', turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
    sideCall: {
      prepare: async (request) => request,
      invoke: async (request) => ({ status: 'ok', latencyMs: 1, text: JSON.stringify(
        request.label === 'kernelbench.plan'
          ? { run_spec: { operator_id: 'demo', split: 'user', iteration_budget: 1 }, initial_strategy: 'test' }
          : { candidates: [1, 2, 3].map((n) => ({ code: `candidate ${n}` })) },
      ) }),
    },
  }
  try {
    await assert.rejects(optimizeStage.run(context, { input: 'demo' }, new AbortController().signal), /already in progress/)
    assert.equal(snapshots, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('ranks only verified candidates using strategy and benchmark evidence', async () => {
  const originalFetch = globalThis.fetch
  const previousEnabled = process.env.KERNELBENCH_SYS1_ENABLED
  const previousRoute = process.env.AGNES_SYS1_ROUTE
  process.env.KERNELBENCH_SYS1_ENABLED = 'true'
  process.env.AGNES_SYS1_ROUTE = 'test/agnes-sys1-1.0'
  const calls = []
  let rankingPrompt = ''
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    const body = init?.body && JSON.parse(init.body)
    calls.push({ path, body })
    if (path === '/playbook') return Response.json({ rules: [] })
    if (path === '/runs') return Response.json({ run_id: 'rank-test' })
    if (path === '/runs/rank-test') return Response.json({ spec: { dtype: 'fp32', rtol: 0.001, atol: 0.001 }, candidates: [] })
    if (path.endsWith('/candidate-batches')) return Response.json({ candidates: body.candidates.map((candidate, index) => ({
      ...candidate, candidate_id: `c${index + 1}`, gate: { passed: true },
    })) })
    if (path.endsWith('/c1/evaluate')) return Response.json({ status: 'passed', results: [{ speedup: 2, candidate: { iqr_ms: 0.1 } }] })
    if (path.endsWith('/c2/evaluate')) return Response.json({ status: 'passed', results: [{ speedup: 1.5 }] })
    if (path.endsWith('/c3/evaluate')) return Response.json({ status: 'failed_verification', results: [] })
    return Response.json({ ok: true })
  }
  const context = {
    sessionKey: 'test', turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
    sideCall: {
      prepare: async (request) => request,
      invoke: async (request) => {
        let response
        if (request.label === 'kernelbench.plan') response = {
          run_spec: { operator_id: 'demo', split: 'user', iteration_budget: 1 }, initial_strategy: 'reduce memory traffic',
        }
        else if (request.label === 'kernelbench.generate') response = {
          candidates: [1, 2, 3].map((n) => ({ code: `candidate ${n}`, strategy_note: `tile ${n}` })),
        }
        else if (request.label === 'kernelbench.sys1.rank') {
          rankingPrompt = request.messages[0].content[0].text
          response = { decisions: [
            { candidate_id: 'c1', rank_score: 0.5, risk_score: 0.4, action: 'refine', reason: 'Higher timing variability' },
            { candidate_id: 'c2', rank_score: 0.9, risk_score: 0.1, action: 'compile', reason: 'More consistent strategy' },
          ] }
        } else throw new Error(`Unexpected call ${request.label}`)
        return { status: 'ok', latencyMs: 1, text: JSON.stringify(response), json: response }
      },
    },
  }
  try {
    const result = await optimizeStage.run(context, { input: 'demo' }, new AbortController().signal)
    assert.match(rankingPrompt, /reduce memory traffic/)
    assert.match(rankingPrompt, /tile 1/)
    assert.match(rankingPrompt, /"speedup":2/)
    assert.doesNotMatch(rankingPrompt, /candidate 3/)
    assert.equal(result.best_candidate.candidate_id, 'c2')
    assert.equal(result.best_candidate.median_speedup, 1.5)
    const ranking = calls.find((call) => call.path.endsWith('/sys1-decisions'))
    assert.deepEqual(ranking.body.decisions.map((decision) => decision.candidate_id), ['c1', 'c2'])
    assert.equal(result.candidates.find((candidate) => candidate.candidate_id === 'c2').rank, 1)
  } finally {
    globalThis.fetch = originalFetch
    if (previousEnabled === undefined) delete process.env.KERNELBENCH_SYS1_ENABLED
    else process.env.KERNELBENCH_SYS1_ENABLED = previousEnabled
    if (previousRoute === undefined) delete process.env.AGNES_SYS1_ROUTE
    else process.env.AGNES_SYS1_ROUTE = previousRoute
  }
})

test('falls back to measured speedup when Sys1 returns invalid decisions', async () => {
  const originalFetch = globalThis.fetch
  const enabled = process.env.KERNELBENCH_SYS1_ENABLED
  const route = process.env.AGNES_SYS1_ROUTE
  process.env.KERNELBENCH_SYS1_ENABLED = 'true'
  process.env.AGNES_SYS1_ROUTE = 'test/agnes-sys1-1.0'
  let ranking
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname
    if (path === '/playbook') return Response.json({ rules: [] })
    if (path === '/runs') return Response.json({ run_id: 'fallback' })
    if (path === '/runs/fallback') return Response.json({ spec: {}, candidates: [] })
    if (path.endsWith('/candidate-batches')) return Response.json({
      candidates: JSON.parse(init.body).candidates.map((candidate, index) => ({
        ...candidate, candidate_id: `c${index + 1}`, gate: { passed: true },
      })),
    })
    if (path.endsWith('/evaluate')) return Response.json({
      status: 'passed', results: [{ speedup: path.includes('/c2/') ? 3 : 1.2 }],
    })
    if (path.endsWith('/sys1-decisions')) ranking = JSON.parse(init.body)
    return Response.json({ ok: true })
  }
  const context = {
    sessionKey: 'test', turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
    sideCall: {
      prepare: async (request) => request,
      invoke: async (request) => {
        const response = request.label === 'kernelbench.plan'
          ? { run_spec: { operator_id: 'demo', split: 'user', iteration_budget: 1 }, initial_strategy: 'test' }
          : request.label === 'kernelbench.generate'
            ? { candidates: [1, 2, 3].map((n) => ({ code: `candidate ${n}` })) }
            : { decisions: [] }
        return { status: 'ok', latencyMs: 1, text: JSON.stringify(response), json: response }
      },
    },
  }
  try {
    const result = await optimizeStage.run(context, { input: 'demo' }, new AbortController().signal)
    assert.equal(ranking.model, 'rule-fallback')
    assert.equal(ranking.decisions[0].candidate_id, 'c2')
    assert.equal(result.best_candidate.candidate_id, 'c2')
  } finally {
    globalThis.fetch = originalFetch
    if (enabled === undefined) delete process.env.KERNELBENCH_SYS1_ENABLED
    else process.env.KERNELBENCH_SYS1_ENABLED = enabled
    if (route === undefined) delete process.env.AGNES_SYS1_ROUTE
    else process.env.AGNES_SYS1_ROUTE = route
  }
})
