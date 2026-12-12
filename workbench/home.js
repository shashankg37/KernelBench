const params = new URLSearchParams(location.search);
const legacy = {
  '#setup': 'setup.html',
  '#workspace': 'candidates.html',
  '#replay': 'replay.html',
  '#playbook': 'playbook.html',
};
const target = legacy[location.hash] || (params.has('run') && 'candidates.html');
if (target) {
  location.replace('/workbench/' + target + location.search);
} else {
  const activity = document.querySelector('#recent-activity');
  try {
    const response = await fetch('/api/overview', { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('History unavailable');
    const { runs } = await response.json();
    activity.replaceChildren();
    for (const run of runs.slice(0, 5)) {
      const row = document.createElement('a');
      row.className = 'history-row';
      row.href = '/workbench/candidates.html?run=' + encodeURIComponent(run.run_id);
      const name = document.createElement('strong');
      name.textContent = run.operator_id;
      const state = document.createElement('span');
      state.textContent = run.status.replaceAll('_', ' ');
      const time = document.createElement('time');
      time.dateTime = run.updated_at;
      time.textContent = new Date(run.updated_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      row.append(name, state, time);
      activity.append(row);
    }
    if (!runs.length) activity.textContent = 'Your runs will appear here after you start an optimization.';
  } catch {
    activity.textContent = 'Run history is unavailable right now.';
  }
}
