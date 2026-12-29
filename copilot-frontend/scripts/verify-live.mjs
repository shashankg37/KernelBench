import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

// Real backend/model/GPU calls. Creates one account and one bounded smoke run.
const base = process.env.KERNELBENCH_FRONTEND_URL || 'http://127.0.0.1:5180';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const evidence = { passed: false, mockedBackend: false, frontend: base };
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await mkdir('artifacts', { recursive: true });
try {
  await page.goto(base);
  await page.getByRole('button', { name: 'Run settings', exact: true }).click();
  await page.getByRole('button', { name: 'New here? Create an account', exact: true }).click();
  const email = `wiring-${randomBytes(6).toString('hex')}@example.invalid`;
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(randomBytes(24).toString('hex'));
  const registration = page.waitForResponse(r => r.url().endsWith('/auth/register'));
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  const registered = await registration;
  assert.ok(registered.ok(), `Registration: ${registered.status()} ${await registered.text()}`);
  await page.getByText(`Signed in as ${email}`).waitFor();
  const ready = await context.request.get(`${base}/api/ready`, { timeout: 60_000 });
  assert.ok(ready.ok(), `Readiness HTTP ${ready.status()}`);
  evidence.readiness = await ready.json();
  console.log('Runtime readiness:', JSON.stringify(evidence.readiness));
  await page.getByLabel(/Input shapes/).fill('128\n1024\n513');
  await page.getByRole('button', { name: 'Save configuration', exact: true }).click();
  await page.getByRole('button', { name: 'model.py', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'PyTorch reference code' }).fill('import torch\n\ndef reference(x):\n    return torch.relu(x)\n');
  await page.getByRole('button', { name: 'Optimize this operator', exact: true }).click();
  const generatedResponse = page.waitForResponse(r => /\/runs\/[^/]+\/generate$/.test(r.url()), { timeout: 600_000 });
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  const generated = await generatedResponse;
  assert.ok(generated.ok(), `Generation: ${generated.status()} ${await generated.text()}`);
  const run = await generated.json();
  evidence.run_id = run.run_id;
  evidence.candidates = run.candidates.length;
  evidence.model_calls = run.events.filter(e => e.event_type === 'model.call').length;
  console.log('Generated:', JSON.stringify({ run_id: run.run_id, candidates: evidence.candidates, model_calls: evidence.model_calls }));
  assert.equal(run.candidates.length, 3);
  assert.ok(evidence.model_calls > 0);
  await page.getByText(/Generated 3 candidate implementations/).waitFor();
  await page.getByRole('button', { name: 'Benchmark results', exact: true }).click();
  const evaluatedResponse = page.waitForResponse(r => r.url().endsWith('/evaluate'), { timeout: 600_000 });
  await page.getByRole('button', { name: 'Verify & benchmark candidate 1', exact: true }).click();
  const evaluated = await evaluatedResponse;
  evidence.evaluation_http_status = evaluated.status();
  evidence.evaluation = await evaluated.json();
  assert.ok(evaluated.ok(), `Evaluation: ${evaluated.status()} ${JSON.stringify(evidence.evaluation)}`);
  const persisted = await context.request.get(`${base}/api/runs/${run.run_id}`);
  const finalRun = await persisted.json();
  const result = finalRun.candidates[0].evaluations.at(-1);
  evidence.evaluation = result;
  assert.equal(result.status, 'passed', JSON.stringify(result));
  assert.equal(result.results.length, 3);
  assert.deepEqual(errors, []);
  evidence.passed = true;
} catch (error) {
  evidence.error = error.message;
  if (evidence.run_id) {
    try {
      const response = await context.request.get(`${base}/api/runs/${evidence.run_id}`, { timeout: 15_000 });
      if (response.ok()) {
        const run = await response.json();
        evidence.lastEvaluation = run.candidates[0]?.evaluations?.at(-1);
        evidence.recentProgress = run.events.filter(e => e.event_type === 'evaluation.progress').slice(-5);
      }
    } catch { /* Preserve the original failure if the backend is unavailable. */ }
  }
  process.exitCode = 1;
} finally {
  evidence.browserErrors = errors;
  await page.screenshot({ path: 'artifacts/live-e2e.png', fullPage: true });
  await writeFile('artifacts/live-e2e.json', JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
  await browser.close();
}
