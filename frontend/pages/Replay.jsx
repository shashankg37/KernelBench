import DropdownSelect from '../DropdownSelect';
import CodePanel from '../CodePanel';
import { useState, useEffect } from 'react';
import useAction from '../useAction';
import { api, pretty, runPath, runUrl } from '../workbench-api';

export default function Replay({ initial, embedded = false }) {
  const [refreshed, setRefreshed] = useState();
  const action = useAction();
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [filter, setFilter] = useState("");
  const [speed, setSpeed] = useState(1);
  const events = refreshed ?? initial.events;
  const visible = (events ?? []).filter(e=>e.event_type.toLowerCase().includes(filter.toLowerCase()));
  const index = Math.min(selected, Math.max(0,visible.length-1));
  const current = visible[index];
  useEffect(()=>{ if (!playing) return; const timer=setInterval(()=>setSelected(i=>{if(i>=visible.length-1){setPlaying(false);return i;}return i+1;}),1500/speed);return ()=>clearInterval(timer);},[playing,speed,visible.length]);
  const load = () => action.perform('Loading recorded evidence…', async () => {
    setRefreshed((await api(runPath(initial.runId) + '/replay')).events);
    return 'Replay loaded.';
  });
  useEffect(()=>{
    if (!embedded || !initial.runId) return;
    action.perform('Loading recorded activity…',async()=>{
      setRefreshed((await api(runPath(initial.runId)+'/replay')).events);
      return 'Activity loaded.';
    });
  },[embedded,initial.runId]);
  const Container = embedded ? "section" : "main";
  return <Container id={embedded ? "run-activity" : "main"}>
    <div className="heading"><div>{embedded ? <h2>Activity &amp; evidence</h2> : <h1>Replay the evidence</h1>}</div></div>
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
      <div className="replay-controls">
        <button onClick={()=>setSelected(Math.max(0,index-1))} disabled={!current || index===0}>Previous</button>
        <button onClick={()=>{if(index===visible.length-1)setSelected(0);setPlaying(!playing);}} disabled={!current}>{playing ? 'Pause' : 'Play'}</button>
        <button onClick={()=>setSelected(Math.min(visible.length-1,index+1))} disabled={!current || index===visible.length-1}>Next</button>
        <label>Speed<DropdownSelect value={speed} onChange={e=>setSpeed(Number(e.target.value))}><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option></DropdownSelect></label>
        <label>Filter events<input value={filter} onChange={e=>{setFilter(e.target.value);setSelected(0);setPlaying(false);}} placeholder="Search event types"/></label>
        <button disabled={!events?.length} onClick={()=>{const url=URL.createObjectURL(new Blob([pretty(events)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="optimization-evidence.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Export evidence</button><span aria-live="polite">{visible.length ? index+1 : 0} / {visible.length}</span>
      </div>
      <div className="replay-layout"><nav className="event-timeline" aria-label="Recorded events">{visible.map((event,i)=><button key={event.event_id ?? i} aria-current={i===index ? 'step' : undefined} onClick={()=>{setSelected(i);setPlaying(false);}}><strong>{event.event_type.replaceAll('.',' ').replaceAll('_',' ')}</strong><small>{new Date(event.created_at).toLocaleTimeString()}</small></button>)}</nav>
      <div id="events">{current ? <section className="event"><h2>{current.event_type.replaceAll('.',' ').replaceAll('_',' ')}</h2><time dateTime={current.created_at}>{new Date(current.created_at).toLocaleString()}</time><p>Recorded event {index+1} of {visible.length}. Inspect the evidence below.</p><CodePanel label="Selected event evidence">{pretty(current.data)}</CodePanel></section> : <p className="empty">{initial.loading ? 'Loading evidence…' : initial.runId ? 'No matching events to display.' : 'Open a run to inspect its ledger.'}</p>}</div></div>
    </section>
  </Container>;
}
