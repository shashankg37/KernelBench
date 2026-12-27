import test from 'node:test'
import assert from 'node:assert/strict'
import { parseObject, runFeedback } from '../src/feedback.js'

test('parseObject accepts fenced JSON and rejects non objects', () => {
  assert.deepEqual(parseObject('```json\n{"ok":true}\n```'), { ok: true })
  assert.throws(() => parseObject('[]'))
})

test('demo workflow only processes its own clusters and stops for review', async () => {
  const calls: string[] = []
  const api = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    calls.push(`${method} ${path}`)
    let response: unknown
    if (path === '/harness/demo/observe') response = { run_id: 'run' }
    else if (path === '/clusters') response = [
      { id: 'cluster-one', agent_id: 'demo-run-fault' },
      { id: 'cluster-other', agent_id: 'other' },
    ]
    else if (path.endsWith('/context') && path.includes('/clusters/')) response = { step: 'respond', error_type: 'missing_fields' }
    else if (path.endsWith('/diagnosis')) response = { id: 'diagnosis' }
    else if (path.endsWith('/context')) response = { diagnosis: { root_cause: 'missing' }, baseline: { system_prompt: 'summary' }, base_version: 'base' }
    else if (path.endsWith('/proposal')) {
      assert.equal((body as { base_version: string }).base_version, 'base')
      response = { id: 'patch' }
    } else if (path.endsWith('/evaluate')) response = { id: 'evaluation', eligible: true }
    else throw new Error('Unexpected request')
    return response as T
  }
  let models = 0
  const result = await runFeedback('demo', api, async (_system, data) => {
    models++
    assert.doesNotMatch(JSON.stringify(data), /sealed_passing/)
    return '{"ok":true}'
  }, new AbortController().signal)
  assert.equal(models, 2)
  assert.equal(result.status, 'awaiting_human_review')
  assert.equal(result.patches.length, 1)
  assert.equal(result.patches[0].patch_id, 'patch')
  assert.ok(calls.some(c => c.includes('/evaluate')))
  assert.ok(calls.every(c => !c.includes('/decide') && !c.includes('cluster-other')))
})

