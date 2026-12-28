export function selectTraces(
  snapshot,
  {
    agent = "all",
    range = "all",
    status = "all",
    query = "",
    errorType = "all",
    now = Date.now(),
  } = {},
) {
  return snapshot.traces.filter(
    (t) =>
      (agent === "all" || t.agent_id === agent) &&
      (status === "all" || t.execution_status === status) &&
      (errorType === "all" || (t.steps || []).some(s => s.error === errorType)) &&
      (range === "all" ||
        Date.parse(t.timestamp) >= now - Number(range) * 86400000) &&
      JSON.stringify(t).toLowerCase().includes(query.toLowerCase()),
  );
}
export function traceTokens(trace) {
  return (trace.steps || []).reduce((sum, step) => sum + (Number(step.tokens) || 0), 0);
}
export function ragMeasurements(snapshot, traces) {
  const byTrace = new Map((snapshot.agent_runs || []).map(run => [run.trace_id, run]));
  const runs = traces.map(trace => byTrace.get(trace.id)).filter(Boolean);
  const timed = runs.filter(run => Number.isFinite(run.latency));
  const metered = runs.filter(run => Number.isFinite(run.cost));
  return {
    runs: runs.length,
    averageLatency: timed.length ? timed.reduce((sum, run) => sum + run.latency, 0) / timed.length : null,
    timedCases: timed.length,
    knownCost: metered.length ? metered.reduce((sum, run) => sum + run.cost, 0) : null,
    meteredCases: metered.length,
    byTrace,
  };
}
export function sortTraces(rows, key='timestamp', direction='desc') {
  const value = row => key === 'tokens' ? traceTokens(row) : key === 'timestamp' ? Date.parse(row.timestamp) || 0 : String(row[key] || '');
  return [...rows].sort((a,b) => {
    const x=value(a), y=value(b);
    const order=typeof x==='number'?x-y:x.localeCompare(y);
    return (direction==='asc'?1:-1)*order || String(a.id).localeCompare(String(b.id));
  });
}
export function replayPreferences(value) {
  const parts=String(value.seeds || '').split(',').map(s=>s.trim());
  const seeds=parts.map(Number);
  if(parts.some(s=>!s)||seeds.some(s=>!Number.isSafeInteger(s))||seeds.length<2||seeds.length>20||new Set(seeds).size!==seeds.length)
    throw Error('Enter 2–20 distinct integer seeds, separated by commas.');
  return {seeds:seeds.join(','),judge:value.judge===true};
}
export function workspaceActivity(snapshot, agent='all', range='all', now=Date.now()) {
  const link=(id,relation)=>snapshot.links?.find(l=>l.source===id&&l.relation===relation)?.target;
  const patches=new Map((snapshot.patches || []).map(p=>[p.id,p]));
  const clusters=new Map((snapshot.clusters || []).map(c=>[c.id,c]));
  const events=[];
  const add=(kind,records,page,label,resolve)=>{
    for(const record of records || []){
      const context=resolve(record) || {};
      if(agent!=='all'&&context.agent_id!==agent)continue;
      const timestamp=record.created_at || record.timestamp;
      if(!Number.isFinite(Date.parse(timestamp)))continue;
      if(range!=='all'&&Date.parse(timestamp)<now-Number(range)*86400000)continue;
      events.push({id:record.id,kind,page,label:label(record),timestamp,record,...context});
    }
  };
  add('cluster',snapshot.clusters,'Failure Analysis',r=>`Failure cluster identified: ${r.error_type}`,r=>({agent_id:r.agent_id,clusterId:r.id}));
  add('diagnosis',snapshot.diagnoses,'Failure Analysis',()=> 'Diagnosis completed',r=>({agent_id:clusters.get(link(r.id,'cluster'))?.agent_id,clusterId:link(r.id,'cluster')}));
  add('patch',snapshot.patches,'Optimization Workspace',r=>`Patch proposed: revision ${r.revision}`,r=>({agent_id:r.agent_id,patchId:r.id}));
  add('evaluation',snapshot.evaluations,'Evaluations',r=>r.eligible?'Replay evaluation passed':'Replay evaluation requires changes',r=>({agent_id:patches.get(r.patch_id)?.agent_id,patchId:r.patch_id}));
  add('version',(snapshot.versions || []).filter(v=>v.status!=='baseline'),'Version History',r=>`Configuration v${r.number} approved`,r=>({agent_id:r.agent_id,versionId:r.id}));
  add('rag_baseline',snapshot.baseline_evaluations,'RAG Benchmarks',r=>`RAG baseline ${r.status}`,r=>({agent_id:r.agent_id,ragStage:1}));
  add('rag_bottleneck',snapshot.bottlenecks,'RAG Benchmarks',r=>`Bottleneck analysis ${r.status}`,r=>({agent_id:r.agent_id,ragStage:2}));
  add('rag_strategy',snapshot.strategies,'RAG Benchmarks',r=>`Strategy plan ${r.status}`,r=>({agent_id:r.agent_id,ragStage:3}));
  add('rag_candidate',snapshot.candidates,'RAG Benchmarks',r=>`Candidate ${r.status}`,r=>({agent_id:r.agent_id,ragStage:4}));
  const candidates=new Map((snapshot.candidates || []).map(row=>[row.id,row]));
  add('rag_comparison',snapshot.comparisons,'RAG Benchmarks',r=>r.eligible?'Candidate comparison passed':'Candidate comparison requires changes',r=>({agent_id:candidates.get(r.candidate_id)?.agent_id,ragStage:4}));
  return events.sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp)||a.id.localeCompare(b.id)).slice(0,15);
}
export function scopedClusters(snapshot, traces) {
  const byId = new Map(traces.map((t) => [t.id, t]));
  return snapshot.clusters
    .map((c) => {
      const matched = c.trace_ids.filter((id) => byId.has(id)),
        rows = matched.map((id) => byId.get(id));
      const cost = rows.reduce(
        (sum, t) => sum + t.steps.reduce((n, s) => n + s.cost, 0),
        0,
      );
      return {
        ...c,
        trace_ids: matched,
        frequency: matched.length,
        cost,
        score: matched.length * cost,
        averageLatency: rows.length
          ? rows.reduce(
              (n, t) => n + t.steps.reduce((s, r) => s + r.latency, 0),
              0,
            ) / rows.length
          : 0,
      };
    })
    .filter((c) => c.frequency)
    .sort((a, b) => b.score - a.score);
}
export function sourceSearch(snapshot, query) {
  if (!query.trim()) return [];
  const groups = [
    ["traces", "Trace Explorer"],
    ["agents", "Agents"],
    ["clusters", "Failure Analysis"],
    ["patches", "Optimization Workspace"],
    ["versions", "Version History"],
    ["evaluations", "Evaluations"],
    ["baseline_evaluations", "RAG Benchmarks"],
    ["bottlenecks", "RAG Benchmarks"],
    ["strategies", "RAG Benchmarks"],
    ["candidates", "RAG Benchmarks"],
    ["comparisons", "RAG Benchmarks"],
  ];
  return groups
    .flatMap(([kind, page]) =>
      (snapshot[kind] || []).map((record) => ({
        kind,
        page,
        record,
        label:
          kind === "clusters"
            ? record.error_type + " · " + record.id
            : record.id,
      })),
    )
    .filter((item) => item.label.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 8);
}
export function displayRecord(value){
 if(Array.isArray(value))return value.map(displayRecord);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,key==='latency'?'Not measured':key==='cost'?'Not metered':key==='confidence'?'Not estimated':displayRecord(item)]));
 return value;
}
