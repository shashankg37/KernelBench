import CodePanel from '../CodePanel';
import { useState } from 'react';
import useAction from '../useAction';
import { api, pretty, runPath, runUrl } from '../workbench-api';

export default function Replay({ initial }) {
  const [refreshed, setRefreshed] = useState();
  const action = useAction();
  const events = refreshed ?? initial.events;
  const load = () => action.perform('Loading recorded evidence…', async () => {
    setRefreshed((await api(runPath(initial.runId) + '/replay')).events);
    return 'Replay loaded.';
  });
  return <main id="main">
    <div className="heading"><div><h1>Replay the evidence</h1></div></div>
    <p id="status" role="status" className={initial.error || action.error ? 'error' : undefined}>{action.message || initial.error}</p>
    <form id="open-form" className="flow-card" onSubmit={event => {
      event.preventDefault();
      location.assign(runUrl('replay', new FormData(event.currentTarget).get('run_id').trim()));
    }}>
      <label htmlFor="run-id">Run ID</label>
      <div className="inline"><input key={initial.runId ?? 'empty'} id="run-id" name="run_id" required placeholder="run-…" defaultValue={initial.runId ?? ''} /><button>Open replay</button></div>
    </form>
    <section id="replay">
      <div className="section-heading"><div><h2>Run ledger</h2></div>
        <button id="load-replay" disabled={!initial.runId || initial.loading || action.busy} onClick={load}>Load replay</button>
      </div>
      <div id="events">{events?.length ? events.map(event => <section className="event" key={event.event_id}>
        <h3><span>{event.event_type}</span><time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time></h3>
        <CodePanel>{pretty(event.data)}</CodePanel>
      </section>) : <p className="empty">{initial.runId ? 'No events to display.' : 'Open a run to inspect its ledger.'}</p>}</div>
    </section>
  </main>;
}
