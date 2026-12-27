import test from 'node:test';
import assert from 'node:assert/strict';
import { parseShapeCases, tolerancePresets } from './run-spec.js';

test('shape arrays use the default seed and explicit cases retain their seeds', () => {
  assert.deepEqual(parseShapeCases('[[4], {"shape":[2,3],"seed":42}]', '7'), [
    { shape: [4], seed: 7 }, { shape: [2, 3], seed: 42 },
  ]);
});

test('invalid shape cases and seeds are rejected', () => {
  for (const text of ['[]', '[[0]]', '[{"shape":[2],"seeb":1}]', '[{"shape":[2],"seed":1.5}]', 'invalid']) {
    assert.throws(() => parseShapeCases(text, 0));
  }
  assert.throws(() => parseShapeCases('[[1]]', '1.5'));
  assert.throws(() => parseShapeCases('[[1],[1]]', 0), /unique/);
});

test('all supported dtypes have editable tolerance starting points', () => {
  assert.deepEqual(Object.keys(tolerancePresets), ['fp32', 'fp16', 'bf16']);
  for (const preset of Object.values(tolerancePresets)) {
    assert.ok(Number(preset.rtol) >= 0 && Number(preset.atol) >= 0);
  }
});
