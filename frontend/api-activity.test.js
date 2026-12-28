import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from './workbench-api.js';
import { getApiActivity, subscribeApiActivity } from './api-activity.js';

test('request activity reflects real pending and completed requests without recording payloads or query strings',async()=>{
  const original=globalThis.fetch;
  let release;
  const response=new Promise(resolve=>{release=resolve;});
  const notifications=[];
  const unsubscribe=subscribeApiActivity(entries=>notifications.push(entries.at(-1).state));
  try {
    globalThis.fetch=async()=>response;
    const request=api('/runs/run-test/candidates/c-test/evaluate?private=hidden',{secret:'never-log'});
    const pending=getApiActivity().at(-1);
    assert.equal(pending.state,'running');
    assert.equal(pending.method,'POST');
    assert.equal(pending.label,'Evaluate candidate on GPU');
    assert.equal(pending.path,'/runs/run-test/candidates/c-test/evaluate');
    assert.ok(!JSON.stringify(pending).includes('never-log'));
    release(Response.json({status:'passed'}));
    await request;
    assert.equal(pending.state,'running');
    const finished=getApiActivity().at(-1);
    assert.equal(finished.state,'completed');
    assert.ok(finished.finishedAt>=finished.startedAt);
    assert.deepEqual(notifications,['running','completed']);
  } finally {unsubscribe();globalThis.fetch=original;}
});
test('request activity records failure while preserving the API error',async()=>{
 const original=globalThis.fetch;
 try {
  globalThis.fetch=async()=>Response.json({detail:'Runner unavailable'},{status:503});
  await assert.rejects(api('/runs/test/candidates/test/evaluate',{}),/Runner unavailable/);
  assert.equal(getApiActivity().at(-1).state,'failed');
 } finally {globalThis.fetch=original;}
});
