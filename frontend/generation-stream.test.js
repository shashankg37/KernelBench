import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partialCandidates, candidatesWithPreviews, newestRun } from './generation-stream.js';

test('previews decode every prefix without exposing JSON escapes as source', () => {
  const candidates = [
    { code: 'import torch\ndef kernel(x):\n    return "a\\b" # ☃ 😀', strategy_note: 'first "strategy"' },
    { code: 'second\nline', strategy_note: '' },
    { code: 'third\tline', strategy_note: 'last' },
  ];
  const output = JSON.stringify({ candidates });
  for (let end = 0; end <= output.length; end++) {
    const preview = partialCandidates(output.slice(0, end));
    assert.ok(preview.length <= 3);
    preview.forEach((candidate, i) => {
      assert.ok(candidates[i].code.startsWith(candidate.code));
      assert.ok(candidates[i].strategy_note.startsWith(candidate.strategy_note));
    });
  }
  assert.deepEqual(partialCandidates(output), candidates);
  assert.deepEqual(partialCandidates('```json\n' + output + '\n```'), candidates);
  assert.equal(partialCandidates('{"candidates":[{"code":"a\\u26')[0].code, 'a');
  assert.equal(partialCandidates('{"candidates":[{"code":"a\\u2603')[0].code, 'a☃');
  assert.deepEqual(partialCandidates('Here is some prose'), []);
});

test('recorded candidates replace previews by round and slot without trusting draft code', () => {
  const run = { candidates: [], generation_streams: [{ round_index: 1, state: 'running',
    output: '{"candidates":[{"code":"first"},{"code":"sec' }] };
  let cards = candidatesWithPreviews(run);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].stream_state, 'running');
  assert.equal(cards[0].gate, undefined);
  run.candidates.push({ candidate_id: 'real', round_index: 1, code: 'first', gate: { passed: true } });
  cards = candidatesWithPreviews(run);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].candidate_id, 'real');
  assert.equal(cards[1].code, 'sec');
  run.generation_streams[0].state = 'failed';
  assert.equal(candidatesWithPreviews(run)[1].stream_state, 'failed');
});

test('late snapshots cannot replace a more recent generation result', () => {
  const older = { events: [{ event_id: 2 }] };
  const newer = { events: [{ event_id: 5 }] };
  assert.equal(newestRun(null, newer, older), newer);
});
