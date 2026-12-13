import { useEffect, useState } from 'react';
import Candidates from './pages/Candidates';
import Dashboard from './pages/Dashboard';
import Evaluation from './pages/Evaluation';
import Playbook from './pages/Playbook';
import Replay from './pages/Replay';
import Runs from './pages/Runs';
import Setup from './pages/Setup';
import SignIn from './pages/SignIn';
import Studio from './pages/Studio';
import { api, loadPage, runUrl } from './workbench-api';

export const pages = {
  home: { url: 'workbench/index.html', View: Dashboard, label: 'Overview', icon: '⌂' },
  setup: { url: 'workbench/setup.html', View: Setup, label: 'New optimization', icon: '+' },
  overview: { url: 'workbench/dashboard.html', View: Dashboard, label: 'Overview', icon: '▥' },
  runs: { url: 'workbench/runs.html', View: Runs, label: 'My runs', icon: '▤' },
  workspace: { url: 'workbench/studio.html', View: Studio, label: 'Workspace', icon: '▦', run: true },
  candidates: { url: 'workbench/candidates.html', View: Candidates, label: 'Candidates & review', icon: '◇', run: true },
  evaluation: { url: 'workbench/evaluation.html', View: Evaluation, label: 'Evaluation & benchmarks', icon: '↗', run: true },
  replay: { url: 'workbench/replay.html', View: Replay, label: 'Replay the evidence', icon: '↺', run: true },
  playbook: { url: 'workbench/playbook.html', View: Playbook, label: 'Playbook', icon: '▧' },
  signin: { url: 'sign-in/index.html', View: SignIn },
};

const activeRunKey = 'kernelbench-active-run';
const navigationOrder = [
  'overview',
  'runs',
  'setup',
  'candidates',
  'evaluation',
  'workspace',
  'replay',
  'playbook',
];
const skeletonDelay = 400;

function PageSkeleton({ page, visible }) {
  const hasCards = ['home', 'overview', 'candidates', 'evaluation'].includes(page);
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

function Sidebar({ page, activeRun }) {
  const [runId, setRunId] = useState(null);
  useEffect(() => {
    function remember(id) {
      setRunId(id);
      try { sessionStorage.setItem(activeRunKey, id); } catch {}
    }

    let initial = activeRun;
    try { initial ||= sessionStorage.getItem(activeRunKey); } catch {}
    if (initial) remember(initial);
  }, [activeRun]);

  return (
    <aside className="workbench-sidebar">
      <a className="workbench-brand" href="/workbench/">
        <img src="/kernelbench-logo.svg?v=kernel-mark" alt="KernelBench" />
      </a>
      <nav aria-label="Workbench">
        {navigationOrder.map(id => {
          const entry = pages[id];
          const path = id === 'overview' ? '/workbench/' : '/' + entry.url.replace(/\.html$/, '');
          const query = entry.run && runId ? '?run=' + encodeURIComponent(runId) : '';
          return (
            <a key={id} href={path + query} title={entry.label} aria-label={entry.label}
              aria-current={page === id || (page === 'home' && id === 'overview') ? 'page' : undefined}>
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
  const { View } = pages[page];
  const [initial, setInitial] = useState({ loading: true });
  const [showSkeleton, setShowSkeleton] = useState(false);
  useEffect(() => {
    if (page === 'signin') return;
    let active = true;
    const runId = new URLSearchParams(location.search).get('run');
    const legacy = { '#setup': 'setup', '#workspace': 'candidates', '#replay': 'replay', '#playbook': 'playbook' };
    const destination = page === 'home' ? legacy[location.hash] || (runId && 'candidates')
      : page === 'overview' && location.hash === '#runs' ? 'runs' : null;
    if (destination) {
      location.replace(runId ? runUrl(destination, runId) : '/workbench/' + destination);
      return;
    }
    const timer = setTimeout(() => setShowSkeleton(true), skeletonDelay);
    api('/auth/me').then(async () => {
      if (!active) return;
      const data = await loadPage(page, runId);
      if (active) setInitial({ ...data, runId, loading: false });
    }).catch(error => {
      if (active) setInitial({ error: error.message, runId, loading: false });
    }).finally(() => {
      clearTimeout(timer);
      if (active) setShowSkeleton(false);
    });
    return () => { active = false; clearTimeout(timer); };
  }, [page]);

  return <>
    {page !== 'signin' && page !== 'workspace' && <Sidebar page={page} activeRun={initial.runId} />}
    {page !== 'signin' && <PageSkeleton page={page} visible={showSkeleton} />}
    <View initial={initial} />
    {page === 'workspace' && <div className="workspace-signout"><SignOut /></div>}
  </>;
}
