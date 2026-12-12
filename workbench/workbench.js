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
    response = await fetch(`/api${path}`, body === undefined ? {} : {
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
  const review = $('#review-candidate');
  const selected = review?.value;
  const best = run.candidates.filter(candidate => candidate.gate?.passed && medianSpeedup(candidate) > 1)
    .sort((a, b) => medianSpeedup(b) - medianSpeedup(a))[0];
  if (review) {
    review.replaceChildren(new Option('Choose a candidate', ''));
    $('#approvals').textContent = run.approvals.length ? json(run.approvals) : 'No decisions recorded.';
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
  for (const candidate of candidates) {
    if (shownRound !== candidate.round_index) {
      shownRound = candidate.round_index;
      list.append(node('h3', `Round ${shownRound + 1}`, 'candidate-round'));
    }
    review?.add(new Option(candidate.candidate_id, candidate.candidate_id));
    const row = node('article', undefined, 'candidate');
    row.append(node('h4', candidate.candidate_id));
    row.append(node('span', candidate.gate?.passed ? 'Pre-compile gate passed' : 'Pre-compile gate rejected', candidate.gate?.passed ? 'gate-pass' : 'gate-fail'));
    if (candidate.strategy_note) row.append(node('p', candidate.strategy_note));
    for (const reason of candidate.gate?.reasons || []) row.append(node('p', reason, 'gate-fail'));
    const latest = candidate.evaluations?.at(-1);
    if (!latest) row.append(node('p', candidate.gate?.passed ? 'Awaiting GPU evaluation.' : 'Excluded from GPU evaluation by the pre-compile gate.'));
    if (latest) {
      row.append(node('p', `Latest evaluation: ${latest.status.replaceAll('_', ' ')}`));
      if (latest.reason) {
        const reason = latest.reason.replace(/\x1b\[[0-9;]*m/g, '');
        const diagnostic = reason.split('\n').reverse().find(line => /^\s*\w+(Error|Exception):/.test(line));
        row.append(node('p', diagnostic?.trim() || reason.split('\n')[0].slice(0, 230), 'gate-fail'));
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
        table.append(caption, head, body); wrap.append(table); row.append(wrap);
      }
    }
    const detail = node('details');
    detail.append(node('summary', 'Candidate code & evidence'), node('pre', candidate.code), node('pre', json(isEvaluation ? latest || {} : candidate.gate || {})));
    row.append(detail);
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
    row.append(evaluate);
    list.append(row);
  }
  if (review) review.value = selected || best?.candidate_id || '';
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

$('#approval-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  action(form.querySelector('button'), 'Recording reviewer decision…', async () => {
    const fields = Object.fromEntries(new FormData(form));
    const candidate = $('#review-candidate').value;
    if (fields.decision === 'approve' && !candidate) throw new Error('Select a candidate to approve.');
    await api(`${runPath()}/approval`, { ...fields, candidate_id: candidate || null });
    await refreshRun(); status('Reviewer decision recorded in the ledger.');
  });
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
