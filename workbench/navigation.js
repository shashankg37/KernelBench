const path = '/workbench/';
const current = document.body.dataset.page;
const links = [
  ['home', '', 'Home', '⌂'],
  ['setup', 'setup.html', 'New optimization', '+'],
  ['overview', 'dashboard.html', 'Overview', '▥'],
  ['runs', 'runs.html', 'My runs', '▤'],
  ['workspace', 'studio.html', 'Workspace', '▦'],
  ['candidates', 'candidates.html', 'Candidates & review', '◇'],
  ['evaluation', 'evaluation.html', 'Evaluation & benchmarks', '↗'],
  ['replay', 'replay.html', 'Replay the evidence', '↺'],
  ['playbook', 'playbook.html', 'Playbook', '▧'],
];
const requiresRun = new Set(['workspace', 'candidates', 'evaluation', 'replay']);
let runId = new URLSearchParams(location.search).get('run');
try { runId ||= sessionStorage.getItem('kernelbench-active-run'); } catch {}

const sidebar = document.createElement('aside');
sidebar.className = 'workbench-sidebar';
sidebar.innerHTML = '<a class="workbench-brand" href="/workbench/"><img src="/kernelbench-logo.svg?v=kernel-mark" alt="KernelBench"></a><nav aria-label="Workbench"></nav><a class="landing-link" href="/">← Landing page</a>';
const nav = sidebar.querySelector('nav');
function renderLinks() {
  nav.replaceChildren();
  for (const [id, file, label, icon] of links) {
    const link = document.createElement('a');
    const params = requiresRun.has(id) && runId ? '?run=' + encodeURIComponent(runId) : '';
    link.href = path + file + params;
    link.title = label;
    link.setAttribute('aria-label', label);
    if (current === id) link.setAttribute('aria-current', 'page');
    const mark = document.createElement('span');
    mark.setAttribute('aria-hidden', 'true');
    mark.className = 'nav-symbol';
    mark.textContent = icon;
    const text = document.createElement('span');
    text.className = 'nav-text';
    text.textContent = label;
    link.append(mark, text);
    nav.append(link);
  }
}
function rememberRun(id) {
  runId = id;
  try { sessionStorage.setItem('kernelbench-active-run', runId); } catch {}
  renderLinks();
}
if (runId) rememberRun(runId);
else renderLinks();
document.addEventListener('kernelbench:run', event => rememberRun(event.detail));
document.body.prepend(sidebar);
