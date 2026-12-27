import {
  defineTool, defineWorkflowLoop, readOnlyTool, writeTool, toolError, workflowModelText,
  type WorkflowData, type WorkflowStage,
} from '@agnes/plugin-runtime'
import { Type } from '@sinclair/typebox'
import { modelId, request } from './client.js'
import { runFeedback } from './feedback.js'

function result(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structured: value }
}

const health = defineTool({
  name: 'layer_b_health', description: 'Read Layer B integration health.',
  parameters: Type.Object({}, { additionalProperties: false }), meta: readOnlyTool,
  async execute(_args, ctx) {
    try { return result(await request('/health', 'GET', undefined, ctx.signal)) }
    catch { return toolError('Layer B API unavailable') }
  },
})
const clusters = defineTool({
  name: 'layer_b_clusters', description: 'Read ranked Layer B failure clusters.',
  parameters: Type.Object({}, { additionalProperties: false }), meta: readOnlyTool,
  async execute(_args, ctx) {
    try { return result(await request('/clusters', 'GET', undefined, ctx.signal)) }
    catch { return toolError('Layer B cluster request failed') }
  },
})
const inspect = defineTool({
  name: 'layer_b_inspect_patch', description: 'Read a patch, diagnosis and verification results for human review.',
  parameters: Type.Object({ patch_id: Type.String({ minLength: 1 }) }, { additionalProperties: false }), meta: readOnlyTool,
  async execute({ patch_id }, ctx) {
    try { return result(await request(`/patches/${encodeURIComponent(patch_id)}`, 'GET', undefined, ctx.signal)) }
    catch { return toolError('Layer B patch request failed') }
  },
})
const evaluate = defineTool({
  name: 'layer_b_evaluate_patch', description: 'Replay a draft against failing and sealed passing datasets.',
  parameters: Type.Object({ patch_id: Type.String({ minLength: 1 }) }, { additionalProperties: false }), meta: writeTool,
  async execute({ patch_id }, ctx) {
    try { return result(await request(`/patches/${encodeURIComponent(patch_id)}/evaluate`, 'POST', {}, ctx.signal)) }
    catch { return toolError('Layer B evaluation request failed') }
  },
})

export const feedbackStage: WorkflowStage = {
  name: 'observe-diagnose-propose-verify',
  async run(ctx, state, signal): Promise<WorkflowData> {
    const view = await ctx.turn.view()
    if (!view?.model?.id?.endsWith(modelId())) {
      throw new Error(`Select ${modelId()} as the primary Agnes Harness model for Layer B`)
    }
    const output = await runFeedback(state.input, request,
      (system, data, abort) => workflowModelText(ctx, system, data, abort), signal)
    return output as unknown as WorkflowData
  },
}

const workflow = defineWorkflowLoop({
  id: 'kernelbench.layer-b', version: '0.1.0', name: 'Layer B trace feedback',
  stages: [feedbackStage], tools: [health, clusters, inspect, evaluate],
  skills: [{
    name: 'layer-b', description: 'Diagnose and verify Layer B configuration fixes.',
    body: 'Run kernelbench.layer-b with "demo" for synthetic traces, or a cluster ID for one cluster. Review patches through the Layer B CLI or API. Never approve on behalf of a human. Sealed passing cases remain inside the evaluator.',
  }],
})
export const main = workflow.main
export const loop = workflow.factory

