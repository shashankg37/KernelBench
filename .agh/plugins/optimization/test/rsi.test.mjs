import assert from 'node:assert/strict'
import { test } from 'node:test'
import { optimizeStage } from '../src/index.ts'

for (const mode of ['promote', 'reject', 'infrastructure_failure', 'resume']) {
  test(`Dev optimization automatically runs isolated held-out validation (${mode})`, async () => {
    const oldFetch = globalThis.fetch
    const oldSelector = process.env.AGNES_GENERATOR_SELECTOR
    const oldSys1 = process.env.KERNELBENCH_SYS1_ENABLED
    process.env.AGNES_GENERATOR_SELECTOR = 'account/agnes-3.0-flash'
    process.env.KERNELBENCH_SYS1_ENABLED = 'false'
    const spec = { operator_id: 'dev', split: 'dev', reference_code: 'def reference(x): return x',
      shapes: [{ shape: [17], seed: 0 }], iteration_budget: 1, gpu_time_budget_seconds: 60,
      playbook_rule_ids: [] }
    const source = 'run-dev'
    const runs = new Map([[source, { spec, candidates: [], events: [] }]])
    const requests = []
    const generatedPrompts = []
    let extractionCalls = 0
    let job
    globalThis.fetch = async (url, init) => {
      const path = new URL(url).pathname
      const body = init?.body ? JSON.parse(init.body) : undefined
      requests.push({ path, body })
      const respond = (value, status = 200) => new Response(JSON.stringify(value), { status })
      if (path === '/playbook') return respond({ rules: job ? [{ rule_id: 'pb-rule', status: 'candidate', pattern: 'Use partial tile masking' }] : [] })
      if (path === '/playbook/proposals') {
        assert.deepEqual(body.evidence_run_ids, [source])
        assert.equal(body.rules.length, 1)
        return respond({ created: [{ rule_id: 'pb-rule' }], validation_rule_limit: 1 })
      }
      if (path === `/runs/${source}/playbook/validation`) {
        if (!job) {
          const pairs = ['a', 'b'].map(operator => {
            const pair = { control_run_id: `run-control-${operator}`, playbook_run_id: `run-playbook-${operator}` }
            for (const [arm, id] of Object.entries(pair)) {
              runs.set(id, { spec: { ...spec, split: 'held_out', operator_id: operator,
                playbook_rule_ids: arm === 'control_run_id' ? [] : ['pb-rule'] }, candidates: [],
                events: mode === 'resume' && arm === 'control_run_id' ? [{ event_type: 'run.finished' }] : [] })
            }
            return pair
          })
          job = { rule_id: 'pb-rule', status: 'pending', pairs }
        }
        return respond(job)
      }
      if (path.endsWith('/pb-rule/complete')) {
        assert.ok([...runs.values()].every(run => run.events.some(e => e.event_type === 'run.finished')))
        job = { ...job, status: 'completed', promoted: mode !== 'reject' }
        return respond(job)
      }
      if (path.endsWith('/pb-rule/failed')) {
        assert.match(body.reason, /unavailable/)
        job = { ...job, status: 'failed', reason: body.reason }
        return respond(job)
      }
      const runId = path.split('/')[2]
      const run = runs.get(runId)
      assert.ok(run, `Unexpected request ${path}`)
      if (path === `/runs/${runId}`) return respond(run)
      if (path.endsWith('/harness/claim')) run.events.push({ event_type: 'harness.claimed' })
      else if (path.endsWith('/candidates')) {
        const candidate = { ...body, candidate_id: `${runId}-c${run.candidates.length}`, gate: { passed: true } }
        run.candidates.push(candidate)
        return respond(candidate)
      } else if (path.endsWith('/evaluate')) {
        const candidate = run.candidates.find(c => c.candidate_id === path.split('/')[4])
        if (mode === 'infrastructure_failure' && runId !== source) {
          candidate.evaluations = [{ status: 'not_configured', reason: 'GPU unavailable' }]
          return respond({ detail: 'GPU unavailable' }, 503)
        }
        const speedup = runId === source || run.spec.playbook_rule_ids.length ? 1.2 : 1.0
        candidate.evaluations = [{ status: 'passed', elapsed_seconds: 1,
          results: [{ shape: [17], seed: 0, passed: true, speedup }] }]
        return respond(candidate.evaluations[0])
      } else if (path.endsWith('/finish')) run.events.push({ event_type: 'run.finished' })
      else assert.ok(path.endsWith('/model-calls') || path.endsWith('/planner-output'), path)
      return respond({})
    }
    const ctx = {
      sessionKey: 'rsi-integration',
      turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) },
      prepareRequest: async request => request,
      model: { complete: async request => {
        extractionCalls++
        assert.match(request.system, /Dev evidence/)
        assert.ok(!JSON.stringify(request).includes('run-control-'))
        return [{ type: 'text_delta', delta: JSON.stringify({ rules: [{ pattern: 'Use partial tile masking', applies_when: 'Tail blocks' }] }) }]
      } },
      sideCall: { prepare: async request => request, invoke: async request => {
        generatedPrompts.push(request.messages[0].content[0].text)
        return { status: 'ok', latencyMs: 1, text: JSON.stringify({ candidates: [0, 1, 2].map(i => ({ code: `source-${generatedPrompts.length}-${i}` })) }) }
      } },
    }
    const state = { input: JSON.stringify({ kernelbench_confirmed_run_id: source }) }
    try {
      const result = await optimizeStage.run(ctx, state, new AbortController().signal)
      assert.equal(extractionCalls, 1) // Never learns rules from held-out runs.
      assert.equal(result.status, 'awaiting_human_approval')
      assert.equal(result.playbook_validations.length, 1)
      assert.equal(result.playbook_validations[0].status, mode === 'infrastructure_failure' ? 'failed' : 'completed')
      assert.equal(requests.some(r => r.path.includes('/approval')), false)
      assert.equal(requests.filter(r => r.path === '/playbook/proposals').length, 1)
      if (mode === 'infrastructure_failure') {
        assert.equal(requests.some(r => r.path.endsWith('/pb-rule/complete')), false)
      } else {
        assert.equal(result.playbook_validations[0].promoted, mode !== 'reject')
        assert.equal(generatedPrompts.length, mode === 'resume' ? 3 : 5)
        for (const prompt of generatedPrompts.slice(1)) {
          if (prompt.includes('"playbook_rule_ids":["pb-rule"]')) assert.match(prompt, /Use partial tile masking/)
          else assert.ok(!prompt.includes('Use partial tile masking'))
        }
      }
      const count = requests.length
      const repeated = await optimizeStage.run(ctx, { input: JSON.stringify({
        kernelbench_playbook_validation: { run_id: source, rule_id: 'pb-rule' },
      }) }, new AbortController().signal)
      assert.equal(repeated.status, job.status)
      assert.equal(requests.length, count + 1) // Terminal campaigns never spend twice.
    } finally {
      globalThis.fetch = oldFetch
      if (oldSelector === undefined) delete process.env.AGNES_GENERATOR_SELECTOR
      else process.env.AGNES_GENERATOR_SELECTOR = oldSelector
      if (oldSys1 === undefined) delete process.env.KERNELBENCH_SYS1_ENABLED
      else process.env.KERNELBENCH_SYS1_ENABLED = oldSys1
    }
  })
}

test('validation input cannot supply arbitrary specifications or extra authority', async () => {
  const oldSelector = process.env.AGNES_GENERATOR_SELECTOR
  process.env.AGNES_GENERATOR_SELECTOR = 'account/agnes-3.0-flash'
  const ctx = { turn: { view: async () => ({ model: { id: 'agnes-3.0-flash' } }) } }
  try {
    for (const input of [
      { kernelbench_playbook_validation: { run_id: 'run-dev', rule_id: 'pb-rule', spec: {} } },
      { kernelbench_playbook_validation: { run_id: '../other', rule_id: 'pb-rule' } },
      { kernelbench_playbook_validation: { run_id: 'run-dev', rule_id: 'pb-rule' }, extra: true },
    ]) {
      await assert.rejects(optimizeStage.run(ctx, { input: JSON.stringify(input) }, new AbortController().signal), /Invalid Playbook validation/)
    }
  } finally {
    if (oldSelector === undefined) delete process.env.AGNES_GENERATOR_SELECTOR
    else process.env.AGNES_GENERATOR_SELECTOR = oldSelector
  }
})
