const $ = (selector) => document.querySelector(selector);
let run = null;
let busy = false;
let generationReady = false;
const json = (value) => JSON.stringify(value, null, 2);
const runPath = () => `/runs/${encodeURIComponent(run.run_id)}`;
const nextRound = () => Math.max(-1, ...run.candidates.map((candidate) => candidate.round_index)) + 1;

function updateGeneration() {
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
    if (run) { $('#refresh-run').disabled = false; $('#load-replay').disabled = false; }
    updateGeneration();
  }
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
  $('#run-id').value = run.run_id;
  $('#run-summary').textContent = `${run.spec.operator_id} · ${run.run_id} · ${run.status.replaceAll('_', ' ')}`;
  $('#run-spec').textContent = json(run.spec);
  $('#approvals').textContent = run.approvals.length ? json(run.approvals) : 'No decisions recorded.';
  const selected = $('#review-candidate').value;
  $('#review-candidate').replaceChildren(new Option('No candidate selected', ''));
  $('#candidates').replaceChildren();
  for (const candidate of run.candidates) {
    $('#review-candidate').add(new Option(candidate.candidate_id, candidate.candidate_id));
    const row = node('article', undefined, 'candidate');
    row.append(node('h4', candidate.candidate_id));
    row.append(node('span', candidate.gate?.passed ? 'Pre-compile gate passed' : 'Pre-compile gate rejected', candidate.gate?.passed ? 'gate-pass' : 'gate-fail'));
    if (candidate.strategy_note) row.append(node('p', candidate.strategy_note));
    for (const reason of candidate.gate?.reasons || []) row.append(node('p', reason, 'gate-fail'));
    const latest = candidate.evaluations?.at(-1);
    if (latest) {
      row.append(node('p', `Latest evaluation: ${latest.status}`));
      if (latest.reason) row.append(node('p', latest.reason));
      if (latest.results?.length) {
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
        const number = (value) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(3) : '—';
        for (const result of latest.results) {
          const tr = node('tr');
          for (const value of [result.shape?.join(' × '), result.passed ? 'Passed' : 'Failed', number(result.baseline?.median_ms), number(result.candidate?.median_ms), number(result.speedup)]) tr.append(node('td', value));
          body.append(tr);
        }
        table.append(caption, head, body); wrap.append(table); row.append(wrap);
      }
    }
    const detail = node('details');
    detail.append(node('summary', 'Candidate code & evidence'), node('pre', candidate.code), node('pre', json({ gate: candidate.gate, evaluations: candidate.evaluations || [] })));
    row.append(detail);
    const evaluate = node('button', 'Evaluate on GPU');
    evaluate.disabled = !candidate.gate?.passed;
    evaluate.addEventListener('click', () => action(evaluate, 'Evaluating on GPU. This may take several minutes; keep this page open.', async () => {
      let failure;
      try { await api(`${runPath()}/candidates/${encodeURIComponent(candidate.candidate_id)}/evaluate`, {}); }
      catch (error) { failure = error; }
      await refreshRun();
      if (failure) throw failure;
      status('Evaluation recorded. Review the correctness and timing evidence.');
    }));
    row.append(evaluate);
    $('#candidates').append(row);
  }
  $('#review-candidate').value = selected;
  if (!run.candidates.length) $('#candidates').append(node('p', 'No candidates yet. Submit the first candidate to inspect its gate result.', 'empty'));
  renderEvents(run.events);
  const url = new URL(location.href); url.searchParams.set('run', run.run_id);
  history.replaceState(null, '', url);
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

async function checkConnection() {
  try {
    await api('/health');
    $('#connection').textContent = 'KernelBench connected · checking execution readiness…';
    const readiness = await api('/ready');
    generationReady = Boolean(readiness.checks?.http_generation?.configured);
    $('#generation-connection').textContent = generationReady ? 'Agnes model connection configured.' : 'Model generation is not configured on the backend.';
    updateGeneration();
    $('#connection').textContent = readiness.ready ? 'KernelBench connected · execution ready' : 'KernelBench connected · execution setup incomplete';
    $('#readiness').textContent = json(readiness);
  } catch (error) {
    generationReady = false;
    $('#generation-connection').textContent = 'Model connection unavailable. Check the backend connection.';
    updateGeneration();
    $('#connection').textContent = 'Backend connection unavailable';
    $('#readiness').textContent = error.message;
  }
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

$('#create-form').addEventListener('submit', (event) => {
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
    renderRun(data); status(`Created ${data.run_id}. Submit a candidate next.`);
    $('#workspace').scrollIntoView();
  });
});

$('#open-form').addEventListener('submit', (event) => {
  event.preventDefault();
  action(event.currentTarget.querySelector('button'), 'Opening run…', async () => {
    renderRun(await api(`/runs/${encodeURIComponent($('#run-id').value.trim())}`));
    status('Run loaded from the ledger.');
  });
});

$('#candidate-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  action(form.querySelector('button'), 'Submitting candidate and checking the pre-compile gate…', async () => {
    const fields = Object.fromEntries(new FormData(form));
    await api(`${runPath()}/candidates`, { ...fields, code: $('#candidate-code').value, round_index: Number(fields.round_index) });
    await refreshRun();
    status('Candidate recorded. Inspect the gate result before evaluating.');
  });
});

$('#approval-form').addEventListener('submit', (event) => {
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

$('#generate-candidates').addEventListener('click', () => action($('#generate-candidates'), 'Generating three Triton candidates with Agnes 3.0 Flash. This may take a few minutes…', async () => {
  const round = nextRound();
  let generated;
  try { generated = await api(`${runPath()}/generate`, { round_index: round }); }
  catch (error) { await refreshRun(); throw error; }
  renderRun(generated);
  const passed = generated.candidates.filter((candidate) => candidate.round_index === round && candidate.gate?.passed).length;
  status(`Generated three candidates; ${passed} passed the pre-compile gate. Inspect their source, then evaluate a passing candidate on GPU.`);
}));

$('#connection-refresh').addEventListener('click', () => action($('#connection-refresh'), 'Checking connection…', async () => { await checkConnection(); status('Connection check complete.'); }));
$('#refresh-run').addEventListener('click', () => action($('#refresh-run'), 'Refreshing run…', async () => { await refreshRun(); status('Run refreshed.'); }));
$('#load-replay').addEventListener('click', () => action($('#load-replay'), 'Loading recorded evidence…', async () => { renderEvents((await api(`${runPath()}/replay`)).events); status('Replay loaded. No GPU work was rerun.'); }));
$('#load-playbook').addEventListener('click', () => action($('#load-playbook'), 'Loading Playbook…', async () => { await loadPlaybook(); status('Playbook refreshed.'); }));

await Promise.allSettled([checkConnection(), loadPlaybook().catch((error) => { $('#rules').textContent = error.message; })]);
const initialRun = new URL(location.href).searchParams.get('run');
if (initialRun) await action($('#refresh-run'), 'Opening linked run…', async () => { renderRun(await api(`/runs/${encodeURIComponent(initialRun)}`)); status('Run loaded from the ledger.'); });
