import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Value } from '@sinclair/typebox/value'
import { getRun, main, replayRun, submitCandidate } from '../src/index.ts'

test('registers the declared tools and calls the local API with validated inputs', async () => {
  const originalFetch = globalThis.fetch
  const tools = new Map()
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/runs\/run-demo$/)
    assert.equal(init?.method, 'GET')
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
    assert.equal(tools.size, 9)
    assert.equal(Value.Check(getRun.parameters, { run_id: '' }), false)
    const result = await getRun.execute({ run_id: 'run-demo' }, { signal: new AbortController().signal })
    assert.deepEqual(result.structured, { run_id: 'run-demo', status: 'created' })
    assert.equal(tools.has(submitCandidate.name), true)
    assert.equal(tools.has(replayRun.name), true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('reports structured and malformed backend responses consistently', async () => {
  const originalFetch = globalThis.fetch
  const signal = new AbortController().signal
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ detail: { message: 'conflict' } }), { status: 409 })
    const conflict = await getRun.execute({ run_id: 'run-demo' }, { signal })
    assert.match(JSON.stringify(conflict), /conflict/)
    globalThis.fetch = async () => new Response('not json', { status: 200 })
    const malformed = await getRun.execute({ run_id: 'run-demo' }, { signal })
    assert.match(JSON.stringify(malformed), /invalid JSON/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
