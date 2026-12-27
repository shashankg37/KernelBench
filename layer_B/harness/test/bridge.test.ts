import test from 'node:test'
import assert from 'node:assert/strict'
import { runFeedback } from '../src/feedback.js'
import { request } from '../src/client.js'

test('Layer B API bridge completes the demo with a simulated model', {
  skip: process.env.LAYER_B_INTEGRATION !== '1',
}, async () => {
  const model = async (_instruction: string, data: unknown) => {
    const payload = data as Record<string, any>
    if (payload.error_type) {
      const category: Record<string, string> = {
        ambiguous_instruction: 'ambiguous_instruction', output_validation: 'malformed_output',
        retry_loop: 'retry_loop', missing_fields: 'missing_instruction',
      }
      return JSON.stringify({
        failure_description: 'Test failure', root_cause: category[payload.error_type],
        affected_step: payload.step, fault_category: category[payload.error_type],
        evidence: ['Observed error'], confidence: 0.9, recommended_correction: 'Restore defaults',
      })
    }
    const config = { ...payload.baseline }
    switch (payload.diagnosis.fault_category) {
      case 'ambiguous_instruction': config.task_description = 'Explain support policies and setup instructions.'; break
      case 'malformed_output': config.output_mode = 'valid'; break
      case 'retry_loop': config.max_retries = 0; break
      case 'missing_instruction': config.system_prompt = 'Answer support requests with a summary and next_step.'; break
    }
    return JSON.stringify({ config, reason: 'Restore defaults', expected_improvement: 'Valid response' })
  }
  const base = process.env.LAYER_B_INTEGRATION_API
  const api: typeof request = base ? async <T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal) => {
    const response = await fetch(base + path, { method, signal, headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    if (!response.ok) throw new Error(`Layer B ${method} ${path} returned HTTP ${response.status}`)
    return await response.json() as T
  } : request
  const result = await runFeedback('demo', api, model, new AbortController().signal)
  assert.equal(result.status, 'awaiting_human_review')
  assert.equal(result.patches.length, 4)
  assert.ok(result.patches.every(p => p.eligible))
})

