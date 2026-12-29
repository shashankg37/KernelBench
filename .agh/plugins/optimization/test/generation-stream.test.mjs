import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generationPreview, streamGeneratorText } from '../src/generation-stream.ts'

test('the first Harness text delta reaches the backend before the model is released', async () => {
  let release
  const held = new Promise(resolve => { release = resolve })
  let first
  const delivered = new Promise(resolve => { first = resolve })
  const packets = []
  const preview = generationPreview({ attempt_id: 'test', round_index: 0 }, async packet => {
    packets.push(packet)
    first()
  })
  const ctx = {
    prepareRequest: async request => {
      assert.equal(request.slot, 'primary')
      assert.deepEqual(request.tools, [])
      return request
    },
    model: { async *stream() {
      yield { type: 'text_delta', delta: '{"candidates":[{"code":"import torch' }
      await held
      yield { type: 'text_delta', delta: '\\ndef kernel(x): return x"}]}' }
      yield { type: 'done' }
    } },
  }
  let finished = false
  const generation = streamGeneratorText(ctx, 'system', 'prompt', 'test', new AbortController().signal,
    delta => preview.text(delta)).then(async text => {
      await preview.finish('completed')
      finished = true
      return text
    })
  try {
    await delivered
    assert.equal(finished, false)
    assert.equal(packets[0].sequence, 0)
    assert.equal(packets[0].delta, '{"candidates":[{"code":"import torch')
    assert.equal(packets[0].state, 'running')
  } finally { release() }
  assert.equal(await generation, packets.map(p => p.delta).join(''))
  assert.equal(packets.at(-1).state, 'completed')
})

test('progress bounds packets, preserves text and isolates retry identities', async () => {
  const packets = []
  for (const attempt_id of ['first', 'retry']) {
    const preview = generationPreview({ attempt_id, round_index: 0 }, async packet => packets.push(packet))
    await preview.text('x'.repeat(40000))
    await preview.finish(attempt_id === 'first' ? 'failed' : 'completed')
  }
  for (const id of ['first', 'retry']) {
    const attempt = packets.filter(p => p.attempt_id === id)
    assert.equal(attempt.map(p => p.delta).join(''), 'x'.repeat(40000))
    attempt.forEach((packet, index) => {
      assert.equal(packet.sequence, index)
      assert.ok(packet.delta.length <= 16384)
    })
  }
})

test('provider errors, truncation, cancellation and oversized output never succeed', async () => {
  for (const events of [
    [{ type: 'text_delta', delta: 'partial' }],
    [{ type: 'text_delta', delta: 'partial' }, { type: 'error', message: 'private diagnostic' }],
  ]) {
    const ctx = { prepareRequest: async x => x, model: { async *stream() { yield* events } } }
    await assert.rejects(streamGeneratorText(ctx, '', '', 'test', new AbortController().signal, async () => {}))
  }
  const controller = new AbortController()
  const ctx = { prepareRequest: async x => x, model: { async *stream() {
    yield { type: 'text_delta', delta: 'partial' }
    controller.abort()
    yield { type: 'done' }
  } } }
  await assert.rejects(streamGeneratorText(ctx, '', '', 'test', controller.signal, async () => {}))
  const preview = generationPreview({ attempt_id: 'large', round_index: 0 }, async () => {})
  await assert.rejects(preview.text('x'.repeat(200001)), /oversized/)
})
