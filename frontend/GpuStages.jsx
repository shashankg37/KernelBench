import { useEffect, useState } from 'react';
const labels = {
 provisioning:'Provisioning GPU sandbox',
 preparing:'Preparing evaluation files',
 compiling:'Compiling and first kernel launch',
 correctness:'Checking correctness',
 benchmarking:'Benchmarking',
};
export default function GpuStages({ request }) {
 const [events,setEvents]=useState([]);
 const [unavailable,setUnavailable]=useState(false);
 const [now,setNow]=useState(Date.now);
 const match=request.path.match(/^\/runs\/([^/]+)\/candidates\/([^/]+)\/evaluate$/);
 const runId=match?.[1];
 const candidateId=decodeURIComponent(match?.[2] ?? '');
 useEffect(()=>{
  if(!runId)return;
  let active=true;
  let timer;
  const controller=new AbortController();
  async function poll(){
   try {
    const response=await fetch('/api/runs/'+runId+'/replay',{cache:'no-store',signal:controller.signal});
    if(!response.ok)throw new Error('Progress unavailable');
    const data=await response.json();
    if(active){setEvents((data.events ?? []).filter(e=>e.event_type==='evaluation.progress' && e.data?.candidate_id===candidateId && Date.parse(e.created_at)>=request.startedAt-1000));setUnavailable(false);}
   }catch{if(active)setUnavailable(true);}
   if(active)timer=setTimeout(poll,1000);
  }
  poll();
  const clock=setInterval(()=>setNow(Date.now()),1000);
  return ()=>{active=false;controller.abort();clearTimeout(timer);clearInterval(clock);};
 },[runId,candidateId,request.id,request.startedAt]);
 const attempt=events.at(-1)?.data?.attempt_id;
 const stages=new Map();
 for(const event of events){
  if(event.data.attempt_id!==attempt || !labels[event.data.stage])continue;
  const key=event.data.key;
  const previous=stages.get(key);
  stages.set(key,{...event.data,startedAt:previous?.startedAt ?? Date.parse(event.created_at)});
 }
 const current=[...stages.values()].filter(stage=>stage.state==='running').at(-1) ?? [...stages.values()].at(-1);
 function elapsed(stage){
  const seconds=Number.isFinite(stage.elapsed_seconds) ? stage.elapsed_seconds : stage.state==='running' ? Math.max(0,(now-stage.startedAt)/1000) : null;
  if(seconds===null)return '—';
  return seconds<60 ? seconds.toFixed(1)+'s' : Math.floor(seconds/60)+'m '+Math.floor(seconds%60)+'s';
 }
 return <section className="gpu-stage-log" aria-label="Current GPU stage"><h3>Current GPU stage</h3>
  {!stages.size && <p>{unavailable ? 'Live stage updates are temporarily unavailable. Evaluation continues.' : 'Waiting for runner stage updates…'}</p>}
  {!!stages.size && <ol>{(current ? [[current.key,current]] : []).map(([key,stage])=><li key={key} data-state={stage.state}><span className="activity-mark" aria-hidden="true">{stage.state==='completed' ? '✓' : stage.state==='failed' ? '!' : stage.state==='skipped' ? '−' : '›_'}</span><div><strong>{labels[stage.stage]}</strong>{stage.shape && <small>Shape {stage.shape.join(' × ')}</small>}<span className="activity-state">{({running:'Running',completed:'Finished',failed:'Failed',skipped:'Skipped'})[stage.state]}</span></div><span className="stage-duration" aria-hidden="true">{elapsed(stage)}</span></li>)}</ol>}
  {unavailable && !!stages.size && <p>Reconnecting to stage updates…</p>}
 </section>;
}
