import { useCallback, useEffect, useRef, useState } from 'react';
import { loadPage, runUrl } from '../workbench-api';

export const icon = name => <svg aria-hidden="true"><use href={'/workbench/dashboard-icons.svg#' + name} /></svg>;
export const date = value => new Date(value).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
});
export const speed = value => Number.isFinite(value) ? value.toFixed(2) + '×' : '—';
const attention = run => ['failed', 'rejected', 'revision_requested', 'failed_verification'].includes(run.status)
  || (run.status === 'evaluated' && !run.verified_kernels);
const matches = (run, filter) => filter === 'all' || (filter === 'verified' ? run.verified_kernels > 0
  : filter === 'attention' ? attention(run) : filter === 'approved' ? !!run.approved : run.status === filter);

export function OpenRun({ run }) {
  return <a className="row-open" href={runUrl('candidates', run.run_id)} aria-label={`Open ${run.operator_id} run ${run.run_id}`}>{icon('arrow')}</a>;
}

export function useOverview(initial, page) {
  const [snapshot, setSnapshot] = useState();
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('recent');
  const [query, setQuery] = useState('');
  const pending = useRef(false);
  const refresh = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try { setSnapshot(await loadPage(page)); }
    finally { pending.current = false; setBusy(false); }
  }, [page]);
  useEffect(() => {
    if (initial.loading || initial.error) return;
    const interval = setInterval(() => { if (!document.hidden) refresh(); }, 30000);
    return () => clearInterval(interval);
  }, [initial.loading, initial.error, refresh]);
  const data = snapshot ?? initial;
  const overview = data.overview;
  const term = query.trim().toLowerCase();
  const rows = (overview?.runs ?? []).filter(run => matches(run, filter) && `${run.operator_id} ${run.run_id}`.toLowerCase().includes(term));
  rows.sort((a, b) => sort === 'speedup' ? (b.best_speedup ?? -1) - (a.best_speedup ?? -1)
    : sort === 'oldest' ? a.updated_at.localeCompare(b.updated_at) : b.updated_at.localeCompare(a.updated_at));
  return { ...data, busy, refresh, filter, setFilter, sort, setSort, query, setQuery,
    rows: page === 'runs' ? rows : rows.slice(0, 6) };
}

export function OverviewStatus({ data }) {
  const { connected, overview, loading, busy, refresh } = data;
  return <div className={'system-strip' + (!connected && !loading ? ' offline' : '')}>
    <span id="api-status" role="status">{loading ? 'Connecting to optimization system…' : connected
      ? ' System connected , Reading the optimization ledger' : overview
        ? 'Offline , Showing saved snapshot from ' + date(overview.as_of) : 'System unavailable , Check the backend connection and refresh'}</span>
    <button id="refresh" className="secondary-action" onClick={refresh} disabled={loading || busy}>{icon('refresh')} {busy ? 'Refreshing…' : 'Refresh'}</button>
  </div>;
}

export function RunTable({ data }) {
  const { rows, overview, loading } = data;
  const empty = loading ? 'Loading optimization activity…' : !overview ? 'Optimization data is unavailable.'
    : overview.runs.length ? 'No runs match these filters. Try another search or status.' : 'No optimization runs yet. Start a new optimization to see activity here.';
  return <div className="table-scroll"><table>
    <caption className="sr-only">Optimization runs</caption>
    <thead><tr>{['Operator / Run', 'Status', 'Candidates', 'Best speedup', 'Last activity'].map(label => <th key={label} scope="col">{label}</th>)}<th scope="col"><span className="sr-only">Open</span></th></tr></thead>
    <tbody id="run-rows">{rows.length ? rows.map(run => {
      const label = run.approved ? 'Approved' : run.verified_kernels ? 'Verified' : attention(run) ? 'Needs attention'
        : {created: 'Created', candidate_submitted: 'Candidates ready'}[run.status] || run.status.replaceAll('_', ' ');
      return <tr key={run.run_id}>
        <td><a href={runUrl('candidates', run.run_id)}>{run.operator_id}</a><span className="run-id">{run.run_id.slice(0, 14)}</span></td>
        <td><span className={'badge ' + (run.approved || run.verified_kernels ? 'success' : attention(run) ? 'warning' : 'purple')}>{label}</span></td>
        <td>{run.candidate_count}</td><td className={run.best_speedup ? 'speedup' : undefined}>{speed(run.best_speedup)}</td>
        <td>{date(run.updated_at)}</td><td><OpenRun run={run} /></td>
      </tr>;
    }) : <tr><td colSpan={6} className="empty">{empty}</td></tr>}</tbody>
  </table></div>;
}
