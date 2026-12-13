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
const skeletonDelay = 400;

function PageSkeleton({ page, visible }) {
  const hasCards = ['overview', 'candidates', 'evaluation'].includes(page);
  const hasEditor = ['workspace', 'setup'].includes(page);
  return <div className="page-skeleton" hidden={!visible} role="status">
    <span className="skeleton-label">Loading {pages[page].label.toLowerCase()}…</span>
    <div className="skeleton-shapes" aria-hidden="true">
      <div className="skeleton-bar skeleton-title" />
      <div className="skeleton-bar skeleton-subtitle" />
      {hasCards && <div className="skeleton-cards">
        <div className="skeleton-bar" />
        <div className="skeleton-bar" />
        <div className="skeleton-bar" />
      </div>}
      {hasEditor ? <div className="skeleton-bar skeleton-editor" /> :
        <div className="skeleton-rows">
          <div className="skeleton-bar" />
          <div className="skeleton-bar" />
          <div className="skeleton-bar" />
        </div>}
    </div>
  </div>;
}

function SignOut() {
  return <button type="button" onClick={async () => {
    const response = await fetch('/api/auth/logout', { method: 'POST' });
    if (response.ok) location.assign('/sign-in/');
  }}>Sign out</button>;
}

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
      <SignOut />
      <a className="landing-link" href="/">← Landing page</a>
    </aside>
  );
}

export default function App({ page }) {
  const { View, script } = pages[page];
  const [showSkeleton, setShowSkeleton] = useState(false);
  useEffect(() => {
    if (!script) return;
    let active = true;
    const timer = setTimeout(() => setShowSkeleton(true), skeletonDelay);
    // The existing run controllers bind to the React-rendered forms and result containers.
    fetch('/api/auth/me', { cache: 'no-store', signal: AbortSignal.timeout(15000) }).then(response => {
      if (!active) return;
      if (response.status === 401) {
        location.replace('/sign-in/');
        return;
      }
      if (!response.ok) throw new Error('Unable to verify your session.');
      return import('/workbench/' + script + '?v=delayed-skeleton');
    }).catch(error => {
      if (!active) return;
      console.error(error);
      const status = document.querySelector('#status, #api-status, #studio-connection');
      if (status) status.textContent = 'Workbench controls could not load. Refresh to try again.';
    }).finally(() => {
      clearTimeout(timer);
      if (active) setShowSkeleton(false);
    });
    return () => { active = false; clearTimeout(timer); };
  }, [script]);

  return <>
    {page !== 'signin' && page !== 'workspace' && <Sidebar page={page} />}
    {script && <PageSkeleton page={page} visible={showSkeleton} />}
    <View />
    {page === 'workspace' && <div className="workspace-signout"><SignOut /></div>}
  </>;
}
