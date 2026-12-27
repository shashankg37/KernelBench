import test from 'node:test';
import assert from 'node:assert/strict';
import { runExport } from './run-export.js';

const run = {
  run_id: 'run-example', status: 'evaluated', spec: { reference_code: 'def reference(x): return x' },
  candidates: [{ candidate_id: 'c1', code: '# ``` example\ndef kernel(x): return x',
    gate: { passed: true }, evaluations: [{ status: 'passed', results: [{ speedup: 1.5 }] }] }],
  approvals: [], events: [{ event_type: 'candidate.evaluated', data: { speedup: 1.5 } }],
};

test('JSON export preserves the complete recorded run', () => {
  assert.deepEqual(JSON.parse(runExport(run, 'json')), run);
});

test('Markdown includes evidence and safely fences embedded backticks', () => {
  const report = runExport(run, 'md');
  assert.match(report, /````python\n# ``` example/);
  assert.match(report, /candidate.evaluated/);
  assert.match(report, /1.5/);
});

test('exports require a loaded run and supported format', () => {
  assert.throws(() => runExport({ run_id: 'run-example' }, 'json'));
  assert.throws(() => runExport(run, 'pdf'));
});
