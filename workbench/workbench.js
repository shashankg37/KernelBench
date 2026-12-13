const $ = (selector) => document.querySelector(selector);
const page = document.body.dataset.page;
const isEvaluation = page === 'evaluation';
let run = null;
const runUrl = (page, id) => `/workbench/${page}.html?run=${encodeURIComponent(id)}`;
function medianSpeedup(candidate) {
  const evaluation = candidate.evaluations?.at(-1);
  if (evaluation?.status !== 'passed') return null;
  const speeds = evaluation.results.map(result => result.speedup).filter(Number.isFinite).sort((a, b) => a - b);
  if (!speeds.length) return null;
  const mid = Math.floor(speeds.length / 2);
  return speeds.length % 2 ? speeds[mid] : (speeds[mid - 1] + speeds[mid]) / 2;
}
async function evaluateCandidate(candidate) {
  return api(`${runPath()}/candidates/${encodeURIComponent(candidate.candidate_id)}/evaluate`, {});
}
let busy = false;
let generationReady = false;
const json = (value) => JSON.stringify(value, null, 2);
const runPath = () => `/runs/${encodeURIComponent(run.run_id)}`;
const nextRound = () => Math.max(-1, ...run.candidates.map((candidate) => candidate.round_index)) + 1;

function updateGeneration() {
  if (!$('#generate-candidates')) return;
  const exhausted = run && nextRound() >= run.spec.iteration_budget;
  $('#generate-candidates').disabled = busy || !run || !generationReady || exhausted;
  $('#generation-summary').textContent = exhausted
    ? 'The iteration budget is used. You can still evaluate and review the recorded candidates.'
    : `Generate three distinct candidates${run ? ` for round ${nextRound() + 1} of ${run.spec.iteration_budget}` : ''}. Prior gate and GPU results inform refinement.`;
}

export function errorMessage(detail) {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((item) => `${(item.loc || []).join('.')}: ${item.msg || json(item)}`).join('; ');
  if (detail?.message) return [detail.message, ...(detail.reasons || [])].join(': ');
  return json(detail) || 'Request failed.';
}

async function api(path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, body === undefined ? { signal: AbortSignal.timeout(15000) } : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Connection lost. Check the server, then refresh the run before retrying a submission.');
  }
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Expected an API response. Start this frontend with python server.py.'); }
  if (!response.ok) throw new Error(errorMessage(data.detail ?? data));
  return data;
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function status(message, error = false) {
  $('#status').textContent = message;
  $('#status').classList.toggle('error', error);
}

async function action(button, message, work) {
  if (busy) return;
  busy = true;
  const label = button.textContent;
  const buttons = [...document.querySelectorAll('button')];
  const disabled = buttons.map((item) => item.disabled);
  buttons.forEach((item) => { item.disabled = true; });
  button.textContent = 'Working…';
  status(message);
  try { await work(); } catch (error) { status(error.message, true); }
  finally {
    busy = false;
    button.textContent = label;
    buttons.forEach((item, index) => { item.disabled = disabled[index]; });
    if (run && $('#refresh-run')) $('#refresh-run').disabled = false;
    updateBatchEvaluation();
    updateGeneration();
  }
}

function updateBatchEvaluation() {
  const button = $('#evaluate-all');
  if (button) button.disabled = busy || !run?.candidates.some(candidate => candidate.gate?.passed && !candidate.evaluations?.length);
}

const decisionLabels = { approve: 'Approve', revise: 'Request revision', reject: 'Reject' };
const recordedLabels = { approve: 'Approved', revise: 'Revision requested', reject: 'Rejected' };
let pendingReview;

function reviewActions(candidate, best) {
  const panel = node('div', undefined, 'candidate-review');
  panel.append(node('h4', 'Review decision'));
  const latest = run.approvals.findLast(item => item.candidate_id === candidate.candidate_id);
  if (latest) {
    panel.append(node('p', `${recordedLabels[latest.decision]} by ${latest.reviewer}`));
    if (latest.note) panel.append(node('p', latest.note));
  }
  if (candidate === best) panel.append(node('p', 'Best verified candidate', 'gate-pass'));
  const buttons = node('div', undefined, 'decision-buttons');
  for (const [decision, label] of Object.entries(decisionLabels)) {
    const button = node('button', label, decision === 'approve' ? 'primary' : undefined);
    button.type = 'button';
    button.dataset.decision = decision;
    button.disabled = decision === 'approve' && !(candidate.gate?.passed && medianSpeedup(candidate) > 1);
    button.addEventListener('click', () => {
      if (busy) return;
      pendingReview = { candidate_id: candidate.candidate_id, decision, trigger: button };
      $('#approval-form').reset();
      $('#review-title').textContent = `${label} candidate`;
      $('#review-target').textContent = candidate.candidate_id;
      $('#review-error').textContent = '';
      $('#review-dialog').showModal();
    });
    buttons.append(button);
  }
  panel.append(buttons);
  if (buttons.firstElementChild.disabled) panel.append(node('p', 'Approval requires a passed GPU evaluation and median speedup above 1×.'));
  return panel;
}

function renderRun(data) {
  run = data;
  try {
    const key = 'kernelbench-recent-runs';
    const recent = JSON.parse(localStorage.getItem(key) || '[]');
    localStorage.setItem(key, JSON.stringify([run.run_id, ...recent.filter((id) => id !== run.run_id)].slice(0, 20)));
  } catch { /* Browser storage is optional. */ }
  updateGeneration();
  $('#run-content').hidden = false;
  document.dispatchEvent(new CustomEvent('kernelbench:run', { detail: run.run_id }));
  $('#run-summary').textContent = `${run.spec.operator_id} · ${run.run_id} · ${run.status.replaceAll('_', ' ')}`;
  $('#baseline-code').textContent = run.spec.reference_code;
  $('#baseline-meta').textContent = `${run.spec.dtype.toUpperCase()} · ${run.spec.shapes.map(item => item.shape.join(' × ')).join(', ')}`;
  if ($('#evaluation-link')) $('#evaluation-link').href = runUrl('evaluation', run.run_id);
  const best = run.candidates.filter(candidate => candidate.gate?.passed && medianSpeedup(candidate) > 1)
    .sort((a, b) => medianSpeedup(b) - medianSpeedup(a))[0];
  if (isEvaluation) {
    $('#recommendation').textContent = best
      ? `Best verified candidate so far: ${best.candidate_id} · ${medianSpeedup(best).toFixed(2)}× median speedup. Review the results before recording your decision.`
      : 'No verified candidate has exceeded the baseline yet.';
  }
  const list = $('#candidates');
  list.replaceChildren();
  const count = $('#candidate-count');
  if (count) count.textContent = `${run.candidates.length} ${run.candidates.length === 1 ? 'candidate' : 'candidates'} across all rounds`;
  const candidates = [...run.candidates].sort((a, b) => a.round_index - b.round_index);
  let shownRound;
  let group;
  for (const candidate of candidates) {
    if (shownRound !== candidate.round_index) {
      shownRound = candidate.round_index;
      list.append(node('h3', `Round ${shownRound + 1}`, 'candidate-round'));
      group = node('div', undefined, 'round-candidates');
      list.append(group);
    }
    const row = node('article', undefined, 'candidate');
    row.dataset.candidateId = candidate.candidate_id;
    const intro = node('div', undefined, 'candidate-intro');
    intro.append(node('h4', candidate.candidate_id));
    if (candidate.strategy_note) intro.append(node('p', candidate.strategy_note));
    const evidence = node('div', undefined, 'candidate-evidence');
    evidence.append(node('span', candidate.gate?.passed ? 'Pre-compile gate passed' : 'Pre-compile gate rejected', candidate.gate?.passed ? 'gate-pass' : 'gate-fail'));
    for (const reason of candidate.gate?.reasons || []) evidence.append(node('p', reason, 'gate-fail'));
    const latest = candidate.evaluations?.at(-1);
    if (!latest) evidence.append(node('p', candidate.gate?.passed ? 'Awaiting GPU evaluation.' : 'Excluded from GPU evaluation by the pre-compile gate.'));
    if (latest) {
      evidence.append(node('p', `Latest evaluation: ${latest.status.replaceAll('_', ' ')}`));
      if (latest.reason) {
        const reason = latest.reason.replace(/\x1b\[[0-9;]*m/g, '');
        const diagnostic = reason.split('\n').reverse().find(line => /^\s*\w+(Error|Exception):/.test(line));
        evidence.append(node('p', diagnostic?.trim() || reason.split('\n')[0].slice(0, 230), 'gate-fail'));
      }
      if (isEvaluation && latest.results?.length) {
        const wrap = node('div', undefined, 'table-wrap');
        const table = node('table');
        const caption = node('caption', 'Per-shape GPU benchmark');
        const head = node('thead');
        const heading = node('tr');
        for (const label of ['Shape', 'Correct', 'Baseline ms', 'Candidate ms', 'Speedup']) {
          const th = node('th', label); th.scope = 'col'; heading.append(th);
        }
        head.append(heading);
        const body = node('tbody');
        const number = (value, digits = 6) => Number.isFinite(value) ? value.toFixed(digits) : '—';
        for (const result of latest.results) {
          const tr = node('tr');
          for (const value of [result.shape?.join(' × '), result.passed ? 'Passed' : 'Failed', number(result.baseline?.median_ms), number(result.candidate?.median_ms), number(result.speedup, 2)]) tr.append(node('td', value));
          body.append(tr);
        }
        table.append(caption, head, body); wrap.append(table); evidence.append(wrap);
      }
    }
    if (isEvaluation) {
      const detail = node('details');
      detail.append(node('summary', 'Candidate code & evidence'), node('pre', candidate.code), node('pre', json(latest || {})));
      evidence.append(detail);
    }
    const evaluate = node('button', 'Evaluate on GPU');
    evaluate.type = 'button';
    evaluate.setAttribute('aria-label', `Evaluate on GPU: ${candidate.candidate_id}`);
    evaluate.disabled = !candidate.gate?.passed;
    evaluate.addEventListener('click', () => action(evaluate, 'Evaluating on GPU. This may take several minutes; keep this page open.', async () => {
      let failure;
      try { await evaluateCandidate(candidate); }
      catch (error) { failure = error; }
      await refreshRun();
      if (failure) throw failure;
      status('Evaluation recorded. Review the correctness and timing evidence.');
    }));
    evidence.append(evaluate);
    if (isEvaluation) {
      const comparison = node('div', undefined, 'candidate-comparison');
      comparison.append(intro, evidence);
      row.append(comparison, reviewActions(candidate, best));
    } else {
      const source = node('pre', undefined, 'candidate-source');
      source.tabIndex = 0;
      source.setAttribute('aria-label', `Source for ${candidate.candidate_id}`);
      source.append(node('code', candidate.code));
      row.append(intro, source, evidence);
    }
    group.append(row);
  }
  if (!candidates.length) list.append(node('p', 'No candidates yet. Generate candidates to start the comparison.', 'empty'));
  updateBatchEvaluation();
}

async function refreshRun() { renderRun(await api(runPath())); }

function renderEvents(events) {
  $('#events').replaceChildren();
  for (const event of events) {
    const details = node('details', undefined, 'event');
    const summary = node('summary');
    const time = node('time', new Date(event.created_at).toLocaleString()); time.dateTime = event.created_at;
    summary.append(node('span', event.event_type), time);
    details.append(summary, node('pre', json(event.data)));
    $('#events').append(details);
  }
}

async function checkGeneration() {
  try {
    const readiness = await api('/ready');
    generationReady = Boolean(readiness.checks?.http_generation?.configured);
    $('#generation-connection').textContent = generationReady ? '' : 'Model generation is unavailable. You can submit a candidate manually.';
  } catch {
    $('#generation-connection').textContent = 'Model generation is unavailable right now.';
  }
  updateGeneration();
}

async function loadPlaybook() {
  const data = await api('/playbook');
  $('#rules').replaceChildren();
  for (const rule of data.rules) {
    const item = node('article', undefined, 'rule');
    item.append(node('h3', rule.pattern), node('p', rule.applies_when), node('code', `${rule.rule_id} · ${rule.status}`));
    $('#rules').append(item);
  }
  if (!data.rules.length) $('#rules').append(node('p', 'No Playbook rules yet. Rules proposed from Dev runs will appear here.', 'empty'));
}

$('#create-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  action(form.querySelector('button'), 'Creating the run…', async () => {
    const fields = Object.fromEntries(new FormData(form));
    let shapes;
    try { shapes = JSON.parse(fields.shapes); } catch { throw new Error('Shapes must be JSON, for example [[1024], [32, 64]].'); }
    if (!Array.isArray(shapes) || !shapes.length || shapes.length > 32 || !shapes.every((shape) => Array.isArray(shape) && shape.length > 0 && shape.length <= 8 && shape.every((n) => Number.isSafeInteger(n) && n > 0))) throw new Error('Provide 1–32 shapes with 1–8 positive integer dimensions each.');
    const data = await api('/runs', {
      ...fields, shapes: shapes.map((shape) => ({ shape })),
      iteration_budget: Number(fields.iteration_budget), gpu_time_budget_seconds: Number(fields.gpu_time_budget_seconds),
      playbook_rule_ids: fields.playbook_rule_ids.split(',').map((id) => id.trim()).filter(Boolean),
    });
    location.assign(runUrl('candidates', data.run_id));
  });
});

$('#open-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  action(event.currentTarget.querySelector('button'), 'Opening run…', async () => {
    const id = $('#run-id').value.trim();
    if (page === 'replay') location.assign(runUrl('replay', id));
    else {
      const existing = await api(`/runs/${encodeURIComponent(id)}`);
      location.assign(runUrl('candidates', existing.run_id));
    }
  });
});

$('#candidate-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  action(form.querySelector('button'), 'Submitting candidate and checking the pre-compile gate…', async () => {
    const fields = Object.fromEntries(new FormData(form));
    await api(`${runPath()}/candidates`, { ...fields, code: $('#candidate-code').value, round_index: Number(fields.round_index) });
    await refreshRun();
    status('Candidate recorded. Inspect the gate result before evaluating.');
  });
});

$('#review-cancel')?.addEventListener('click', () => $('#review-dialog').close());
$('#review-dialog')?.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
$('#review-dialog')?.addEventListener('close', () => {
  const review = pendingReview;
  pendingReview = undefined;
  if (!review) return;
  if (review.trigger.isConnected) review.trigger.focus();
  else {
    const card = [...document.querySelectorAll('.candidate')].find(item => item.dataset.candidateId === review.candidate_id);
    card?.querySelector(`[data-decision="${review.decision}"]`)?.focus();
  }
});

$('#approval-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy || !pendingReview) return;
  const form = event.currentTarget;
  const { candidate_id, decision } = pendingReview;
  const fields = Object.fromEntries(new FormData(form));
  const reviewer = fields.reviewer.trim();
  const errorMessage = $('#review-error');
  errorMessage.textContent = '';
  if (!reviewer) {
    errorMessage.textContent = 'Enter your name to record the decision.';
    form.elements.reviewer.focus();
    return;
  }
  busy = true;
  const buttons = [...form.querySelectorAll('button')];
  buttons.forEach(button => { button.disabled = true; });
  try {
    await api(`${runPath()}/approval`, { candidate_id, decision, reviewer, note: fields.note.trim() });
    try {
      await refreshRun();
      status('Reviewer decision recorded in the ledger.');
    } catch {
      status('Decision recorded. Refresh the run to see the updated result.', true);
    }
    $('#review-dialog').close();
  } catch (error) {
    errorMessage.textContent = error.message;
  } finally {
    busy = false;
    buttons.forEach(button => { button.disabled = false; });
    updateBatchEvaluation();
  }
});

$('#generate-candidates')?.addEventListener('click', () => action($('#generate-candidates'), 'Generating three Triton candidates with Agnes 3.0 Flash. This may take a few minutes…', async () => {
  const round = nextRound();
  let generated;
  try { generated = await api(`${runPath()}/generate`, { round_index: round }); }
  catch (error) { await refreshRun(); throw error; }
  renderRun(generated);
  const passed = generated.candidates.filter((candidate) => candidate.round_index === round && candidate.gate?.passed).length;
  status(`Generated three candidates; ${passed} passed the pre-compile gate. Inspect their source, then evaluate a passing candidate on GPU.`);
}));

const initialRun = new URL(location.href).searchParams.get('run');
$('#refresh-run')?.addEventListener('click', () => action($('#refresh-run'), 'Refreshing run…', refreshRun));

async function loadReplay() {
  const data = await api(`/runs/${encodeURIComponent(initialRun)}/replay`);
  renderEvents(data.events);
  status('Replay loaded.');
}

$('#load-replay')?.addEventListener('click', () => action($('#load-replay'), 'Loading recorded evidence…', loadReplay));
$('#load-playbook')?.addEventListener('click', () => action($('#load-playbook'), 'Loading Playbook…', loadPlaybook));
$('#evaluate-all')?.addEventListener('click', () => action($('#evaluate-all'), 'Starting GPU comparisons…', async () => {
  const eligible = run.candidates.filter(candidate => candidate.gate?.passed && !candidate.evaluations?.length);
  let failures = 0;
  for (const [index, candidate] of eligible.entries()) {
    status(`Evaluating candidate ${index + 1} of ${eligible.length} on GPU. Keep this page open.`);
    try { await evaluateCandidate(candidate); }
    catch { failures += 1; }
    await refreshRun();
  }
  status(failures ? `${failures} evaluation requests failed. See recorded results below or retry a candidate.` : 'GPU comparisons recorded. Review the results below.', Boolean(failures));
}));

if (page === 'playbook') {
  try { await loadPlaybook(); } catch (error) { $('#rules').textContent = error.message; }
}
if (page === 'replay' && initialRun) {
  $('#run-id').value = initialRun;
  $('#load-replay').disabled = false;
  await action($('#load-replay'), 'Loading recorded evidence…', loadReplay);
}
if (page === 'candidates' || isEvaluation) {
  if (!initialRun) status('Choose a run from My runs to continue.');
  else {
    const open = action($('#refresh-run'), 'Opening run…', async () => {
      renderRun(await api(`/runs/${encodeURIComponent(initialRun)}`));
      status('');
    });
    if (page === 'candidates') await Promise.all([open, checkGeneration()]);
    else await open;
  }
}
