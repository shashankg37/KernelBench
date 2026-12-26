import test from 'node:test';
import assert from 'node:assert/strict';
import {countBy, executionTimeline} from './chart-data.js';
test('chart status totals preserve every stored record, including unknown status',()=>{
  const rows=countBy([{status:'approved'},{status:'approved'},{status:'rejected'},{}],'status');
  assert.equal(rows.reduce((n,r)=>n+r.value,0),4);
  assert.deepEqual(rows[0],{label:'approved',value:2});
  assert.equal(rows.find(r=>r.label==='Unknown').value,1);
});
test('daily chart uses UTC, fills missing dates, and separates unknown outcomes',()=>{
  const result=executionTimeline([{timestamp:'2026-12-24T23:30:00-02:00',execution_status:'success'},{timestamp:'2026-12-27T00:00:00Z',execution_status:'failed'},{timestamp:'2026-12-27T03:00:00Z',execution_status:'pending'},{timestamp:'invalid'}]);
  assert.deepEqual(result.rows.map(r=>[r.label,r.success,r.failed,r.other]),[['2026-12-25',1,0,0],['2026-12-26',0,0,0],['2026-12-27',0,1,1]]);
  assert.equal(result.undated,1);
});
test('daily chart caps window and reports records omitted from it',()=>{
  const result=executionTimeline([{timestamp:'2026-10-01',execution_status:'success'},{timestamp:'2026-12-27',execution_status:'failed'}]);
  assert.equal(result.rows.length,14);assert.equal(result.omitted,1);
  assert.deepEqual(executionTimeline([]),{rows:[],undated:0,omitted:0});
});
