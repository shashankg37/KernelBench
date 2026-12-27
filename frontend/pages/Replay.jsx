import { useState } from 'react';
import useAction from '../useAction';
import RunExport from '../RunExport';
import { api, pretty, runPath, runUrl } from '../workbench-api';

export default function Replay({ initial }) {
  const [refreshed, setRefreshed] = useState();
  const action = useAction();
  const replay = refreshed ?? initial.replay;
  const events = replay?.events ?? initial.events;
  const load = () => action.perform('Loading recorded evidence…', async () => {
    setRefreshed(await api(runPath(initial.runId) + '/replay'));
    return 'Replay loaded.';
  });
  return <main id="main">
    <div className="heading"><div><h1>Replay the evidence</h1><p>Inspect the recorded decisions and measurements for an existing run.</p></div></div>
    <p id="status" role="status" className={initial.error || action.error ? 'error' : undefined}>{action.message || initial.error}</p>
    <form id="open-form" className="flow-card" onSubmit={event => {
      event.preventDefault();
      location.assign(runUrl('replay', new FormData(event.currentTarget).get('run_id').trim()));
    }}>
      <label htmlFor="run-id">Run ID</label>
      <div className="inline"><input key={initial.runId ?? 'empty'} id="run-id" name="run_id" required placeholder="run-…" defaultValue={initial.runId ?? ''} /><button>Open replay</button></div>
    </form>
    <section id="replay">
      <div className="section-heading"><div><h2>Run ledger</h2><p>Read the recorded event stream without rerunning GPU work.</p></div>
        <button id="load-replay" disabled={!initial.runId || initial.loading || action.busy} onClick={load}>Load replay</button>
      </div>
      <RunExport run={replay} />
      <div id="events">{events?.length ? events.map(event => <details className="event" key={event.event_id}>
        <summary><span>{event.event_type}</span><time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time></summary>
        <pre>{pretty(event.data)}</pre>
      </details>) : <p className="empty">{initial.runId ? 'No events to display.' : 'Open a run to inspect its ledger.'}</p>}</div>
    </section>
  </main>;
}
