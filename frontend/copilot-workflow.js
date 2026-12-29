export function runWork(status) {
  const events = status?.run?.events ?? [];
  if (events.some(event => event.event_type === 'run.failed')) return { phase: 'failed', page: 'evaluation', text: status.explanation || 'Optimization stopped. Inspect the recorded error.' };
  if (status?.done || status?.review) return { phase: 'review', page: 'evaluation', text: status.explanation || 'Optimization finished. Review the recorded benchmark results.' };
  for (const event of [...events].reverse()) {
    const type = event.event_type;
    if (['evaluation.progress', 'harness.gpu_reserved', 'candidate.evaluated'].includes(type)) return { phase: 'evaluation', page: 'evaluation', text: typeof event.data?.message === 'string' ? event.data.message : 'Verifying correctness and benchmarking candidates on the GPU…' };
    if (['generation.started', 'generation.completed', 'model.call', 'candidate.submitted', 'gate.decided'].includes(type)) return { phase: 'generation', page: 'candidates', text: type === 'generation.started' || type === 'model.call' ? 'Generating candidate kernels from the reference operator…' : 'Reviewing generated candidates and source-gate results…' };
  }
  return { phase: 'starting', page: 'studio', text: 'Starting the optimization workflow with the confirmed reference code and settings…' };
}
