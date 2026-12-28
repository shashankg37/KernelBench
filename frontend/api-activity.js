let sequence = 0;
let entries = [];
const listeners = new Set();

export function describeRequest(path) {
  if (path.endsWith('/evaluate')) return { label: 'Evaluate candidate on GPU', detail: 'Waiting for correctness checks, benchmark timings and the recorded result.' };
  if (path.endsWith('/generate')) return { label: 'Generate Triton candidates', detail: 'Waiting for model generation and source-gate results.' };
  if (path.endsWith('/approval')) return { label: 'Record review decision', detail: 'Saving the reviewer decision to the run ledger.' };
  if (path.endsWith('/replay')) return { label: 'Load recorded activity', detail: 'Reading recorded optimization events.' };
  if (/^\/runs\/[^/]+\/candidates$/.test(path)) return { label: 'Submit candidate source', detail: 'Waiting for source validation and the pre-compile gate.' };
  if (/^\/runs\/[^/]+$/.test(path)) return { label: 'Load optimization results', detail: 'Reading candidates, measurements and review decisions.' };
  if (path === '/runs') return { label: 'Create optimization', detail: 'Saving the reference operator and configuration.' };
  if (path === '/ready') return { label: 'Check runner readiness', detail: 'Checking configured GPU and model services.' };
  if (path === '/auth/me') return { label: 'Check signed-in session', detail: 'Verifying access to the workbench.' };
  if (path === '/overview') return { label: 'Load optimization overview', detail: 'Reading recorded runs and system metrics.' };
  if (path.startsWith('/playbook')) return { label: 'Load learned strategies', detail: 'Reading the optimization Playbook.' };
  return { label: 'Request workbench data', detail: 'Waiting for the service response.' };
}

export function getApiActivity() { return entries; }
export function subscribeApiActivity(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function publish() { for (const listener of listeners) listener(entries); }
export function beginApiActivity(path, method) {
  const id = ++sequence;
  entries = [...entries, { id, method, path: path.split('?')[0], ...describeRequest(path.split('?')[0]), startedAt: Date.now(), state: 'running' }].slice(-20);
  publish();
  return id;
}
export function finishApiActivity(id, state) {
  entries = entries.map(entry => entry.id === id ? { ...entry, state, finishedAt: Date.now() } : entry);
  publish();
}
