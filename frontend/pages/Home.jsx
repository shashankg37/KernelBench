import { runUrl } from '../workbench-api';

export default function Home({ initial }) {
  const runs = initial.overview?.runs ?? [];
  return <main id="main">
    <div className="heading"><div><h1>Workbench</h1><p>Start an optimization or pick up a recent run.</p></div></div>
    <a className="flow-primary" href="/workbench/setup.html">New optimization →</a>
    <section id="history">
      <div className="section-heading"><h2>Activity</h2><a href="/workbench/runs.html">View all runs →</a></div>
      <div id="recent-activity" aria-live="polite">
        {initial.error ? <p>Run history is unavailable. {initial.error}</p>
          : initial.loading ? <p>Loading run history…</p>
          : !runs.length ? <p>Your runs will appear here after you start an optimization.</p>
          : runs.slice(0, 5).map(run => <a key={run.run_id} className="history-row" href={runUrl('candidates', run.run_id)}>
              <strong>{run.operator_id}</strong><span>{run.status.replaceAll('_', ' ')}</span>
              <time dateTime={run.updated_at}>{new Date(run.updated_at).toLocaleDateString(undefined, {month:'short', day:'numeric'})}</time>
            </a>)}
      </div>
    </section>
  </main>;
}
