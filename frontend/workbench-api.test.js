import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPage } from './workbench-api.js';

test('setup loads recorded runs without starting a run', async () => {
  const original = globalThis.fetch;
  const runs = [{ run_id: 'run-existing', operator_id: 'relu', status: 'created' }];
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(options.method, undefined);
      if (url === '/api/overview') return Response.json({ runs });
      assert.equal(url, '/api/playbook?include_inactive=false');
      return Response.json({ rules: [{ rule_id: 'pb-active', status: 'active', pattern: 'Mask tails' }] });
    };
    assert.deepEqual(await loadPage('setup'), { recentRuns: runs, recentRunsUnavailable: false,
      activeRules: [{ rule_id: 'pb-active', status: 'active', pattern: 'Mask tails' }], playbookUnavailable: false });
  } finally { globalThis.fetch = original; }
});

test('recent-run failure leaves manual opening and creation available', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('Offline'); };
    assert.deepEqual(await loadPage('setup'), { recentRuns: [], recentRunsUnavailable: true,
      activeRules: [], playbookUnavailable: true });
  } finally { globalThis.fetch = original; }
});
