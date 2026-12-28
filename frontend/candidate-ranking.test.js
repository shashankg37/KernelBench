import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankCandidates } from './candidate-ranking.js';
const candidate = (id, speed, score, status = 'passed') => ({ candidate_id: id, gate: { passed: true },
  evaluations: [{ status, results: [{ speedup: speed }] }],
  ...(score === undefined ? {} : { sys1: { rank_score: score } }) });

test('Sys1 changes review order without mutating candidate evidence or approvals', () => {
  const pool = [candidate('fast', 2, 0.2), candidate('stable', 1.2, 0.9), candidate('failed', 10, 1, 'failed')];
  const before = structuredClone(pool);
  assert.deepEqual(rankCandidates(pool).map(c => c.candidate_id), ['stable', 'fast', 'failed']);
  assert.deepEqual(pool, before);
});

test('missing current scores use measured ordering for the whole pool', () => {
  const pool = [candidate('slow', 0.9, 1), candidate('fast', 2), candidate('pending', 0, undefined, 'pending')];
  assert.deepEqual(rankCandidates(pool).map(c => c.candidate_id), ['fast', 'slow', 'pending']);
});

test('equal scores fall back to measured speedup', () => {
  assert.equal(rankCandidates([candidate('slow', 1, 0.5), candidate('fast', 2, 0.5)])[0].candidate_id, 'fast');
});
