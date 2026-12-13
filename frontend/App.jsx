import { useEffect, useState } from 'react';
import Candidates from './pages/Candidates';
import Dashboard from './pages/Dashboard';
import Evaluation from './pages/Evaluation';
import Home from './pages/Home';
import Playbook from './pages/Playbook';
import Replay from './pages/Replay';
import Runs from './pages/Runs';
import Setup from './pages/Setup';
import SignIn from './pages/SignIn';
import Studio from './pages/Studio';

export const pages = {
  home: { url: 'workbench/index.html', View: Home, script: 'home.js', label: 'Home', icon: '⌂' },
  setup: { url: 'workbench/setup.html', View: Setup, script: 'workbench.js', label: 'New optimization', icon: '+' },
  overview: { url: 'workbench/dashboard.html', View: Dashboard, script: 'dashboard.js', label: 'Overview', icon: '▥' },
  runs: { url: 'workbench/runs.html', View: Runs, script: 'dashboard.js', label: 'My runs', icon: '▤' },
  workspace: { url: 'workbench/studio.html', View: Studio, script: 'studio.js', label: 'Workspace', icon: '▦', run: true },
  candidates: { url: 'workbench/candidates.html', View: Candidates, script: 'workbench.js', label: 'Candidates & review', icon: '◇', run: true },
  evaluation: { url: 'workbench/evaluation.html', View: Evaluation, script: 'workbench.js', label: 'Evaluation & benchmarks', icon: '↗', run: true },
  replay: { url: 'workbench/replay.html', View: Replay, script: 'workbench.js', label: 'Replay the evidence', icon: '↺', run: true },
  playbook: { url: 'workbench/playbook.html', View: Playbook, script: 'workbench.js', label: 'Playbook', icon: '▧' },
  signin: { url: 'sign-in/index.html', View: SignIn },
};

const activeRunKey = 'kernelbench-active-run';

function Sidebar({ page }) {
  const [runId, setRunId] = useState(null);
  useEffect(() => {
    function remember(id) {
      setRunId(id);
      try { sessionStorage.setItem(activeRunKey, id); } catch {}
    }

    let initial = new URLSearchParams(location.search).get('run');
    try { initial ||= sessionStorage.getItem(activeRunKey); } catch {}
    if (initial) remember(initial);
    const onRun = event => remember(event.detail);
    document.addEventListener('kernelbench:run', onRun);
    return () => document.removeEventListener('kernelbench:run', onRun);
  }, []);

  return (
    <aside className="workbench-sidebar">
      <a className="workbench-brand" href="/workbench/">
        <img src="/kernelbench-logo.svg?v=kernel-mark" alt="KernelBench" />
      </a>
      <nav aria-label="Workbench">
        {Object.entries(pages).filter(([, entry]) => entry.label).map(([id, entry]) => {
          const path = id === 'home' ? '/workbench/' : '/' + entry.url;
          const query = entry.run && runId ? '?run=' + encodeURIComponent(runId) : '';
          return (
            <a key={id} href={path + query} title={entry.label} aria-label={entry.label}
              aria-current={page === id ? 'page' : undefined}>
              <span aria-hidden="true" className="nav-symbol">{entry.icon}</span>
              <span className="nav-text">{entry.label}</span>
            </a>
          );
        })}
      </nav>
      <a className="landing-link" href="/">← Landing page</a>
    </aside>
  );
}

export default function App({ page }) {
  const { View, script } = pages[page];
  useEffect(() => {
    if (!script) return;
    // The existing run controllers bind to the React-rendered forms and result containers.
    import('/workbench/' + script + '?v=react1').catch(error => {
      console.error(error);
      const status = document.querySelector('#status, #api-status, #studio-connection');
      if (status) status.textContent = 'Workbench controls could not load. Refresh to try again.';
    });
  }, [script]);

  return <>
    {page !== 'signin' && page !== 'workspace' && <Sidebar page={page} />}
    <View />
  </>;
}
