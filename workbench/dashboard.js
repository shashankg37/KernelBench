const $ = (selector) => document.querySelector(selector);
const RECENTS = 'kernelbench-recent-runs';
const recentIds = () => { try { return JSON.parse(localStorage.getItem(RECENTS) || '[]').filter((id) => typeof id === 'string').slice(0, 20); } catch { return []; } };
const formatDate = (date) => { const value = new Date(date); return Number.isNaN(value.valueOf()) ? '—' : value.toLocaleString(); };
const cell = (text) => { const td = document.createElement('td'); td.textContent = String(text); return td; };

async function refresh() {
  const ids = recentIds();
  $('#nav-run-count').textContent = ids.length;
  $('#run-rows').replaceChildren();
  let candidates = 0, approved = 0, loaded = 0;
  if (!ids.length) {
    const row = document.createElement('tr'), td = cell('No runs in this browser yet. Create your first run to begin.');
    td.colSpan = 6; td.className = 'empty-cell'; row.append(td); $('#run-rows').append(row);
  }
  for (const id of ids) {
    const row = document.createElement('tr');
    try {
      const response = await fetch('/api/runs/' + encodeURIComponent(id));
      if (!response.ok) throw new Error('Unavailable');
      const run = await response.json();
      loaded++; candidates += run.candidates?.length || 0;
      approved += (run.approvals || []).filter((item) => item.decision === 'approve').length;
      const link = document.createElement('a'); link.href = '/workbench/studio.html?run=' + encodeURIComponent(id); link.textContent = id;
      const nameCell = document.createElement('td'); nameCell.append(link);
      const statusCell = cell((run.status || 'created').replaceAll('_', ' '));
      const dot = document.createElement('span'); dot.className = 'status-dot' + (run.status === 'failed' ? ' muted' : ''); statusCell.prepend(dot);
      row.append(nameCell, cell(run.spec?.operator_id || '—'), cell(formatDate(run.events?.[0]?.created_at)), cell(run.candidates?.length || 0), statusCell);
      const action = document.createElement('td'), open = document.createElement('a'); open.href = link.href; open.textContent = 'Open →'; action.append(open); row.append(action);
    } catch {
      row.append(cell(id), cell('—'), cell('—'), cell('—'), cell('Unavailable'), cell(''));
    }
    $('#run-rows').append(row);
  }
  $('#stat-runs').textContent = ids.length;
  $('#stat-candidates').textContent = candidates;
  $('#stat-approved').textContent = approved;
  try {
    const response = await fetch('/api/ready');
    if (!response.ok) throw new Error();
    const ready = await response.json();
    $('#api-status').textContent = 'Backend connected'; $('#api-status').classList.add('online');
    $('#stat-backend').textContent = ready.ready ? 'Ready' : 'Connected';
    $('#backend-detail').textContent = ready.ready ? 'Evaluation available' : 'Check backend configuration';
  } catch {
    $('#api-status').textContent = 'Backend offline'; $('#api-status').classList.add('offline');
    $('#stat-backend').textContent = 'Offline'; $('#backend-detail').textContent = 'Start python server.py';
  }
  if (ids.length && !loaded) $('#backend-detail').textContent = 'Run data unavailable';
}
$('#refresh-runs').addEventListener('click', refresh);
refresh();
