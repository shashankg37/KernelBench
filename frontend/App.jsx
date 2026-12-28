import './workbench-ui.css';
import NavButton from './NavButton';
import { motion } from 'motion/react';
import { Fragment, useEffect, useState } from 'react';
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
  evaluation: { url: 'workbench/evaluation.html', View: Evaluation, label: 'Evaluation & benchmarks', icon: '▥', run: true },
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

function SignOut({ className }) {
  return <button className={className} type="button" aria-label="Sign out" title="Sign out" onClick={async () => {
    const response = await fetch('/api/auth/logout', { method: 'POST' });
    if (response.ok) location.assign('/sign-in/');
  }}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M14 8l4 4-4 4M8 12h13" />
    </svg>
    <span className="nav-text">Sign out</span>
  </button>;
}

function Sidebar({ page, activeRun }) {
  const [runId, setRunId] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [recentRuns,setRecentRuns] = useState([]);
  useEffect(()=>{
    try { setExpanded(localStorage.getItem('kernelbench-navigation-expanded') === 'true'); } catch {}
    const shortcut = event => { if ((event.ctrlKey || event.metaKey) && event.key === '\\') { event.preventDefault(); setExpanded(value=>!value); } if (event.key === 'Escape') setExpanded(false); };
    document.addEventListener('keydown',shortcut);
    return ()=>document.removeEventListener('keydown',shortcut);
  },[]);
  useEffect(()=>{
    if (!expanded) return;
    let active=true;
    api('/overview').then(data=>{if(active)setRecentRuns(data.runs ?? []);}).catch(()=>{});
    return ()=>{active=false;};
  },[expanded]);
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
    <aside className={"workbench-sidebar" + (expanded ? " expanded" : "")} aria-label="Application navigation"><button className="navigation-toggle" aria-expanded={expanded} aria-controls="workbench-navigation" onClick={()=>{setExpanded(!expanded);try {localStorage.setItem("kernelbench-navigation-expanded",String(!expanded));} catch {}}}>{expanded ? "Close" : "Menu"}</button>
      <div className="sidebar-header">
        <NavButton className="workbench-brand" href="/workbench/" aria-label="KernelBench home" title="KernelBench home">
          <img className="sidebar-logo-full" src="/kernelbench-logo.svg?v=transparent-mark" alt="" />
          <img className="sidebar-logo-mark" src="/sign-in/mark.svg?v=transparent-mark" alt="" />
        </NavButton>
      </div>
      {expanded && <label className="sidebar-run-picker">Current run<select aria-label="Current optimization run" value={runId ?? ''} onChange={event=>{const id=event.target.value;setRunId(id);try{sessionStorage.setItem(activeRunKey,id);}catch{}location.assign(runUrl(pages[page].run ? page : 'candidates',id));}}><option value="" disabled>Choose a run</option>{runId && !recentRuns.some(r=>r.run_id===runId) && <option value={runId}>{runId}</option>}{recentRuns.map(r=><option key={r.run_id} value={r.run_id}>{r.operator_id}</option>)}</select></label>}
      <nav id="workbench-navigation" aria-label="Workbench">
        {navigationOrder.map(id => {
          const entry = pages[id];
          const path = id === 'overview' ? '/workbench/' : '/' + entry.url.replace(/\.html$/, '');
          const query = entry.run && runId ? '?run=' + encodeURIComponent(runId) : '';
          return (
            <Fragment key={id}>{["overview","candidates","playbook"].includes(id) && <span className="navigation-group">{id==="overview" ? "General" : id==="candidates" ? "Optimization" : "Knowledge"}</span>}<NavButton href={path + query} title={entry.label} aria-label={entry.label}
              aria-current={page === id || (page === 'home' && id === 'overview') ? 'page' : undefined}>
              <motion.span variants={{ rest: { rotate: 0, scale: 1 }, hover: { rotate: [0, -10, 8, 0], scale: 1.12 }, tap: { scale: 0.9 } }} transition={{ duration: 0.35 }} aria-hidden="true" className="nav-symbol"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><use href={'/workbench/dashboard-icons.svg#' + ({overview:'cloud',runs:'boxes',setup:'plus',candidates:'scan-box',evaluation:'bolt',workspace:'spline',replay:'refresh',playbook:'hard-drive'}[id] || 'cloud')} /></svg></motion.span>
              <span className="nav-text">{entry.label}</span>
            </NavButton></Fragment>
          );
        })}
      </nav>
      <SignOut className="sidebar-signout" />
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
    {page !== 'signin' && <Sidebar page={page} activeRun={initial.runId} />}
    {page !== 'signin' && <PageSkeleton page={page} visible={showSkeleton} />}
    {initial.runId && pages[page].run && <nav className="run-progress" aria-label="Optimization progress">{[["setup","Input"],["candidates","Generate"],["evaluation","Verify & review"],["replay","Evidence"],["playbook","Learn"]].map(([id,label]) => <a key={id} aria-current={page === id ? "step" : undefined} href={runUrl(id,initial.runId)}>{label}</a>)}</nav>}<View initial={initial} />
  </>;
}
