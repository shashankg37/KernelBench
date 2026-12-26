import test from "node:test";
import assert from "node:assert/strict";
import {
  selectTraces,
  scopedClusters,
  sourceSearch,
  displayRecord,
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
test("connected search resolves versions, agents and trace records", () => {
  assert.equal(sourceSearch(snapshot, "version-a")[0].page, "Version History");
  assert.equal(sourceSearch(snapshot, "a1")[0].record.agent_id, "a");
  assert.deepEqual(sourceSearch(snapshot, ""), []);
});

test('unmeasured source fields are not displayed as measured figures',()=>{
 const record={id:'trace',latency:.3,cost:.02,diagnosis:{confidence:.95},steps:[{latency:.1}]};
 const visible=displayRecord(record);
 assert.equal(visible.latency,'Not measured');assert.equal(visible.cost,'Not metered');assert.equal(visible.diagnosis.confidence,'Not estimated');
 assert.equal(visible.id,'trace');assert.equal(record.latency,.3);
});
