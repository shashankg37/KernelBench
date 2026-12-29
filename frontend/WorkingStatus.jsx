import GpuStages from './GpuStages';
import { useEffect, useState } from 'react';
import { getApiActivity, subscribeApiActivity } from './api-activity';

function duration(entry, now) {
  const seconds=Math.max(0,Math.floor(((entry.finishedAt ?? now)-entry.startedAt)/1000));
  return seconds<60 ? seconds+'s' : Math.floor(seconds/60)+'m '+seconds%60+'s';
}
export default function WorkingStatus({ message, startedAt, compact = false }) {
  const [entries,setEntries]=useState(getApiActivity);
  const [now,setNow]=useState(Date.now);
  useEffect(()=> {
    const unsubscribe=subscribeApiActivity(setEntries);
    setEntries(getApiActivity());
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>{unsubscribe();clearInterval(timer);};
  },[]);
  const visible=compact ? [] : entries.filter(entry=>!startedAt || entry.startedAt>=startedAt);
  const gpuRequest=visible.findLast(entry=>/^\/runs\/[^/]+\/candidates\/[^/]+\/evaluate$/.test(entry.path));
  const running=visible.filter(entry=>entry.state==='running').length;
  return <div className={`working-status${compact ? ' working-status-compact' : ''}`} aria-busy="true">
    <details open><summary><span className="working-orb" aria-hidden="true"/><span className="working-label">Working</span>{visible.length>0 && <span className="working-count">{running ? running+' request'+(running===1 ? '' : 's')+' running' : visible.length+' request'+(visible.length===1 ? '' : 's')+' finished'}</span>}</summary>
      <p role="status" aria-live="polite">{message}</p>
      {visible.length>0 && <ol className="working-activity" aria-label="Background requests">{visible.map(entry=><li key={entry.id} data-state={entry.state}>
        <span className="activity-mark" aria-hidden="true">{entry.state==='completed' ? '✓' : entry.state==='failed' ? '!' : '›_'}</span>
        <div className="activity-description"><div><strong>{entry.label}</strong><span className="activity-state">{entry.state==='running' ? 'Running' : entry.state==='failed' ? 'Failed' : 'Finished'}</span></div><code>{entry.method} /api{entry.path}</code><small>{entry.state==='running' ? entry.detail : entry.state==='completed' ? 'Service response received.' : 'The request did not complete successfully.'}</small></div>
        <span className="activity-duration" aria-hidden="true">{duration(entry,now)}</span>
      </li>)}</ol>}
      {gpuRequest && <GpuStages key={gpuRequest.id} request={gpuRequest}/>}
    </details>
  </div>;
}
