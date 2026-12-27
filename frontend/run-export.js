export function runExport(run, format) {
  if (!run?.run_id || !Array.isArray(run.events)) throw new Error('Load the complete run before exporting.');
  if (format === 'json') return JSON.stringify(run, null, 2) + '\n';
  if (format !== 'md') throw new Error('Unsupported export format.');
  const fence = (value, language) => {
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    const longest = Array.from(text.matchAll(/`+/g), match => match[0].length).reduce((max, length) => Math.max(max, length), 2);
    const marker = '`'.repeat(longest + 1);
    return `${marker}${language}\n${text}\n${marker}`;
  };
  const lines = [`# KernelBench run ${run.run_id}`, `Status: ${run.status}`, '## Run specification', fence(run.spec, 'json')];
  for (const candidate of run.candidates ?? []) {
    lines.push(`## Candidate ${candidate.candidate_id}`, fence(candidate.code, 'python'),
      '### Screening and evaluations', fence({ gate: candidate.gate, evaluations: candidate.evaluations ?? [], sys1: candidate.sys1 }, 'json'));
  }
  lines.push('## Review decisions', fence(run.approvals ?? [], 'json'), '## Recorded events', fence(run.events, 'json'));
  return lines.join('\n\n') + '\n';
}

export function downloadRun(run, format) {
  const content = runExport(run, format);
  const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${run.run_id.replace(/[^a-zA-Z0-9_-]/g, '_')}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
