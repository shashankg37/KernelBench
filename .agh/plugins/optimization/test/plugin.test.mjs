import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createPluginTestHost } from '@agnes/host/author-testkit'
import { getRun, main, replayRun, submitCandidate } from '../src/index.ts'

test('registers backend tools and calls the local API with validated inputs', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/runs\/run-demo$/)
    assert.equal(init?.method, 'GET')
    return new Response(JSON.stringify({ run_id: 'run-demo', status: 'created' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  const host = await createPluginTestHost(main, {
    packageDir: fileURLToPath(new URL('../', import.meta.url)),
    services: { skills: { register() { return () => {} } } },
  })
  try {
    assert.equal(host.tools.size, 6)
    assert.deepEqual((await host.invoke(getRun.name, { run_id: 'run-demo' })).structured, {
      run_id: 'run-demo',
      status: 'created',
    })
    assert.equal((await host.invoke(getRun.name, { run_id: '' })).isError, true)
    assert.equal(submitCandidate.name, 'kernelbench_submit_candidate')
    assert.equal(replayRun.name, 'kernelbench_replay_run')
  } finally {
    await host.dispose()
    globalThis.fetch = originalFetch
  }
  assert.equal(host.tools.size, 0)
})
