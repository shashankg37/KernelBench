import test from "node:test";
import assert from "node:assert/strict";
import {
  selectTraces,
  scopedClusters,
  sourceSearch,
  displayRecord,
  sortTraces,traceTokens,replayPreferences,workspaceActivity,ragMeasurements,
} from "./connected-data.js";
const snapshot = {
  traces: [
    {
      id: "a1",
      agent_id: "a",
      timestamp: "2026-12-26",
      execution_status: "failed",
      steps: [{ cost: 0.1, latency: 1 }],
    },
    {
      id: "b1",
      agent_id: "b",
      timestamp: "2026-12-25",
      execution_status: "failed",
      steps: [{ cost: 0.2, latency: 2 }],
    },
  ],
  clusters: [
    { id: "c1", agent_id: "a", error_type: "wrong_tool", trace_ids: ["a1"] },
    { id: "c2", agent_id: "b", error_type: "wrong_tool", trace_ids: ["b1"] },
  ],
  agents: [{ id: "a" }, { id: "b" }],
  versions: [{ id: "version-a" }],
};
test("cluster evidence is scoped to the selected agent and date", () => {
  const rows = selectTraces(snapshot, { agent: "a" }),
    clusters = scopedClusters(snapshot, rows);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].id, "c1");
  assert.equal(clusters[0].score, 0.1);
  assert.equal(
    selectTraces(snapshot, { range: "1", now: Date.parse("2026-12-26T12:00Z") })
      .length,
    1,
  );
});

test('trace error filters and numeric token sorting preserve source records',()=>{
  const data={traces:[{id:'a',timestamp:'2026-12-26',steps:[{tokens:10,error:'schema_validation'}]},{id:'b',timestamp:'2026-12-25',steps:[{tokens:2}]}]};
  assert.equal(selectTraces(data,{errorType:'schema_validation'})[0].id,'a');
  assert.equal(sortTraces(data.traces,'tokens','asc')[0].id,'b');
  assert.equal(sortTraces(data.traces)[0].id,'a');
  assert.equal(data.traces[0].id,'a');assert.equal(traceTokens({}),0);
});
test('replay preferences reject duplicate, blank, fractional and unsafe seeds',()=>{
  assert.deepEqual(replayPreferences({seeds:' 11, 22 ',judge:true}),{seeds:'11,22',judge:true});
  for(const seeds of ['','1','1,1','1,','1.5,2','9007199254740992,2',Array.from({length:21},(_,i)=>i).join(',')])assert.throws(()=>replayPreferences({seeds}));
});
test('activity resolves agent lineage, limits dates, and preserves evaluation target',()=>{
  const data={clusters:[{id:'c',agent_id:'a',error_type:'wrong_tool',created_at:'2026-12-25'}],diagnoses:[{id:'d',created_at:'2026-12-26'}],patches:[{id:'p',agent_id:'a',revision:1,created_at:'2026-12-26'}],evaluations:[{id:'e',patch_id:'p',eligible:true,created_at:'2026-12-27'}],versions:[{id:'v',agent_id:'b',status:'approved',number:2,created_at:'2026-12-27'}],links:[{source:'d',relation:'cluster',target:'c'}]};
  const events=workspaceActivity(data,'a');
  assert.equal(events[0].id,'e');assert.equal(events[0].patchId,'p');
  assert.equal(events.find(e=>e.id==='d').clusterId,'c');assert.equal(events.length,4);
  assert.equal(workspaceActivity(data,'a','1',Date.parse('2026-12-27T12:00Z')).length,1);
});
test('RAG activity keeps its agent and workflow stage',()=>{
 const data={baseline_evaluations:[{id:'baseline',agent_id:'rag',status:'completed',created_at:'2026-12-25'}],bottlenecks:[{id:'analysis',agent_id:'rag',status:'completed',created_at:'2026-12-26'}],strategies:[{id:'plan',agent_id:'rag',status:'proposed',created_at:'2026-12-27'}],candidates:[{id:'candidate',agent_id:'rag',status:'verified',created_at:'2026-12-28'}],comparisons:[{id:'comparison',candidate_id:'candidate',eligible:true,created_at:'2026-12-29'}]};
 const events=workspaceActivity(data,'rag');
 assert.deepEqual(events.map(event=>event.ragStage),[4,4,3,2,1]);
 assert(events.every(event=>event.page==='RAG Benchmarks'&&event.agent_id==='rag'));
 assert.deepEqual(workspaceActivity(data,'other'),[]);
});
test("connected search resolves versions, agents and trace records", () => {
  assert.equal(sourceSearch(snapshot, "version-a")[0].page, "Version History");
  assert.equal(sourceSearch(snapshot, "a1")[0].record.agent_id, "a");
  assert.deepEqual(sourceSearch(snapshot, ""), []);
});

test('RAG measurements use case runs and retain unknown cost coverage',()=>{
 const runs=[{trace_id:'rag-1',latency:.25,cost:0,tokens:40},{trace_id:'rag-2',latency:.75,cost:null,tokens:null}];
 const measured=ragMeasurements({agent_runs:runs},[{id:'rag-1'},{id:'rag-2'},{id:'demo'}]);
 assert.equal(measured.runs,2);
 assert.equal(measured.averageLatency,.5);
 assert.equal(measured.knownCost,0);
 assert.equal(measured.meteredCases,1);
 assert.equal(measured.byTrace.get('rag-2').cost,null);
});
test('unmeasured source fields are not displayed as measured figures',()=>{
 const record={id:'trace',latency:.3,cost:.02,diagnosis:{confidence:.95},steps:[{latency:.1}]};
 const visible=displayRecord(record);
 assert.equal(visible.latency,'Not measured');assert.equal(visible.cost,'Not metered');assert.equal(visible.diagnosis.confidence,'Not estimated');
 assert.equal(visible.id,'trace');assert.equal(record.latency,.3);
});
