const $ = (selector) => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const runId = params.get('run');
let run = null, activeFile = 'reference', terminalTab = 'events';
const pretty = (value) => JSON.stringify(value, null, 2);
const files = {
  reference: { name: 'reference.py', content: () => run?.spec?.reference_code || 'import torch\n\ndef reference(x):\n    return torch.relu(x)' },
  candidate: { name: 'candidate.py', content: () => run?.candidates?.at(-1)?.code || '# No candidate has been submitted yet.\n# Generate candidates in the run console.' },
  evidence: { name: 'evidence.json', content: () => pretty(run ? { run_id: run.run_id, status: run.status, candidates: run.candidates?.map(({ candidate_id, gate, evaluations }) => ({ candidate_id, gate, evaluations })) || [], approvals: run.approvals } : { message: 'Open a run to inspect evidence.' }) },
  events: { name: 'run.log', content: () => (run?.events || []).map((event) => `[${event.created_at}] ${event.event_type}  ${pretty(event.data)}`).join('\n') || '# No events recorded yet.' },
};
function renderEditor() {
  const file = files[activeFile], content = file.content();
  $('#active-file-name').textContent = file.name; $('#breadcrumb-file').textContent = file.name;
  $('#code-view code').textContent = content;
  $('#line-numbers').textContent = Array.from({ length: content.split('\n').length }, (_, index) => index + 1).join('\n');
  document.querySelectorAll('[data-file]').forEach((button) => button.classList.toggle('active', button.dataset.file === activeFile));
}
function renderTerminal() {
  const events = run?.events || [];
  let content;
  if (terminalTab === 'events') content = events.map((event) => `❯ ${event.event_type}    ${new Date(event.created_at).toLocaleTimeString()}`).join('\n') || '❯ Select a run to inspect its ledger.';
  else if (terminalTab === 'output') content = run ? `Run: ${run.run_id}\nOperator: ${run.spec.operator_id}\nCandidates: ${run.candidates?.length || 0}\nStatus: ${run.status}` : 'No run output yet.';
  else content = (run?.candidates || []).flatMap((candidate) => candidate.gate?.reasons || []).join('\n') || 'No candidate issues recorded.';
  $('#terminal-content').textContent = content;
  document.querySelectorAll('[data-terminal]').forEach((button) => button.classList.toggle('active', button.dataset.terminal === terminalTab));
}
function renderRun() {
  if (!run) return;
  $('#top-run-name').textContent = run.spec.operator_id;
  $('#breadcrumb-run').textContent = run.run_id;
  $('#status-run').textContent = run.run_id;
  $('#agent-run-status').textContent = run.status?.replaceAll('_', ' ') || 'Created';
  $('#step-operator').textContent = `${run.spec.operator_id} · ${run.spec.dtype}`;
  $('#step-candidates').textContent = `${run.candidates?.length || 0} candidate(s)`;
  const evaluations = (run.candidates || []).flatMap((candidate) => candidate.evaluations || []);
  $('#step-evaluation').textContent = evaluations.length ? `${evaluations.length} evaluation(s)` : 'Awaiting evaluation';
  $('#step-approval').textContent = run.approvals?.length ? `${run.approvals.length} decision(s)` : 'Awaiting decision';
  $('#console-link').href = $('#agent-console-link').href = '/workbench/?run=' + encodeURIComponent(run.run_id);
  $('#agent-candidates').replaceChildren();
  for (const candidate of run.candidates || []) {
    const card = document.createElement('div'); card.className = 'agent-candidate';
    const title = document.createElement('strong'); title.textContent = candidate.candidate_id;
    const description = document.createElement('span'); description.textContent = run.approvals?.some((item) => item.candidate_id === candidate.candidate_id && item.decision === 'approve')
      ? 'Approved for promotion'
      : candidate.evaluations?.length
        ? `Evaluated · ${candidate.evaluations.at(-1).status}`
        : candidate.gate?.passed ? 'Gate passed · ready to evaluate' : 'Gate rejected';
    card.append(title, description); $('#agent-candidates').append(card);
  }
  if (!run.candidates?.length) { const p = document.createElement('p'); p.textContent = 'No candidates to show.'; $('#agent-candidates').append(p); }
  renderEditor(); renderTerminal();
}
async function loadRun() {
  if (!runId) { renderEditor(); return; }
  $('#studio-connection').textContent = 'Loading run…';
  try {
    const response = await fetch('/api/runs/' + encodeURIComponent(runId), { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Run unavailable');
    run = await response.json(); $('#studio-connection').textContent = 'Run connected'; renderRun();
  } catch { $('#studio-connection').textContent = 'Backend offline'; $('#agent-run-status').textContent = 'Could not load ' + runId; renderEditor(); }
}
document.querySelectorAll('[data-file]').forEach((button) => button.addEventListener('click', () => { activeFile = button.dataset.file; renderEditor(); }));
document.querySelectorAll('[data-terminal]').forEach((button) => button.addEventListener('click', () => { terminalTab = button.dataset.terminal; renderTerminal(); }));
$('#folder-toggle').addEventListener('click', () => { const expanded = $('#folder-toggle').getAttribute('aria-expanded') === 'true'; $('#folder-toggle').setAttribute('aria-expanded', String(!expanded)); $('#file-list').hidden = expanded; });
$('#rail-search').addEventListener('click', () => { $('#file-list').hidden = false; $('#folder-toggle').setAttribute('aria-expanded', 'true'); $('#file-list button').focus(); });
$('#agent-refresh').addEventListener('click', loadRun);
await loadRun();
