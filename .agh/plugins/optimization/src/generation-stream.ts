import type { LoopContext } from '@agnes/plugin-runtime'

export type PreviewPacket = {
  attempt_id: string
  generation_id?: string
  round_index: number
  sequence: number
  state: 'running' | 'completed' | 'failed'
  delta: string
}

// Flush the first token immediately; coalesce subsequent tokens to bound ledger writes.
export function generationPreview(
  identity: Pick<PreviewPacket, 'attempt_id' | 'generation_id' | 'round_index'>,
  send: (packet: PreviewPacket) => Promise<unknown>,
) {
  let sequence = 0
  let pending = ''
  let lastFlush = 0
  let length = 0
  async function flush(state: PreviewPacket['state']) {
    while (pending.length > 16384) {
      await send({ ...identity, sequence, state: 'running', delta: pending.slice(0, 16384) })
      sequence++
      pending = pending.slice(16384)
    }
    await send({ ...identity, sequence, state, delta: pending })
    sequence++
    pending = ''
    lastFlush = Date.now()
  }
  return {
    async text(delta: string) {
      length += delta.length
      if (length > 200000) throw new Error('Model returned oversized text')
      pending += delta
      if (lastFlush === 0 || Date.now() - lastFlush >= 100 || pending.length >= 16384) await flush('running')
    },
    finish: (state: 'completed' | 'failed') => flush(state),
  }
}

export async function streamGeneratorText(
  ctx: LoopContext,
  system: string,
  prompt: string,
  invocationId: string,
  signal: AbortSignal,
  onText: (delta: string) => Promise<void>,
): Promise<string> {
  const request = await ctx.prepareRequest({
    slot: 'primary', system, tools: [], invocationId,
    messages: [{ role: 'user', content: [{ type: 'text', text: JSON.stringify({ prompt }) }] }],
  })
  let text = ''
  let done = false
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(120000)])
  for await (const event of ctx.model.stream(request, bounded)) {
    bounded.throwIfAborted()
    if (event.type === 'error') throw new Error('Harness model generation failed')
    if (event.type === 'text_delta') {
      text += event.delta
      await onText(event.delta)
    }
    if (event.type === 'done') done = true
  }
  bounded.throwIfAborted()
  if (!done || !text.trim()) throw new Error('Harness generation ended without a complete response')
  return text
}
