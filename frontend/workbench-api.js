import { beginApiActivity, finishApiActivity } from './api-activity.js';
export const runUrl = (page, id) => `/workbench/${page}?run=${encodeURIComponent(id)}`;
export const runPath = id => `/runs/${encodeURIComponent(id)}`;
export const pretty = value => JSON.stringify(value, null, 2);

export async function api(path, body) {
  const activityId=beginApiActivity(path,body===undefined ? "GET" : "POST");
  try {
  let response;
  try {
    const options = body === undefined
      ? { cache: 'no-store', signal: AbortSignal.timeout(15000) }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    response = await fetch('/api' + path, options);
  } catch {
    throw new Error('The request could not reach KernelBench. Check the connection before retrying.');
  }
  let data;
  try { data = await response.json(); } catch { throw new Error('The server did not return an API response.'); }
  if (!response.ok) {
    const detail = data.detail ?? data;
    const message = typeof detail === 'string' ? detail
      : Array.isArray(detail) ? detail.map(item => `${item.loc?.join('.')}: ${item.msg}`).join(', ')
      : detail?.message ? [detail.message, ...(detail.reasons ?? [])].join(': ') : pretty(detail);
    throw new Error(message || 'Request failed.');
  }
  finishApiActivity(activityId,"completed");
  return data;
  } catch (error) {
    finishApiActivity(activityId,"failed");
    throw error;
  }
}

export async function loadPage(page, runId) {
  if (page === 'setup') {
    const [overview, playbook] = await Promise.allSettled([api('/overview'), api('/playbook?include_inactive=false')]);
    return {
      recentRuns: overview.status === 'fulfilled' ? overview.value.runs ?? [] : [],
      recentRunsUnavailable: overview.status !== 'fulfilled',
      activeRules: playbook.status === 'fulfilled' ? playbook.value.rules ?? [] : [],
      playbookUnavailable: playbook.status !== 'fulfilled',
    };
  }
  if (page === 'playbook') return { rules: (await api('/playbook')).rules };
  if (page === 'home' || page === 'overview' || page === 'runs') {
    const [summary, readiness] = await Promise.allSettled([api('/overview'), page !== 'runs' ? api('/ready') : null]);
    const connected = summary.status === 'fulfilled' && Array.isArray(summary.value.runs);
    let overview;
    try {
      if (connected) sessionStorage.setItem('kernelbench-system-overview', JSON.stringify(summary.value));
      else overview = JSON.parse(sessionStorage.getItem('kernelbench-system-overview'));
    } catch {}
    return { overview: connected ? summary.value : overview, connected, readiness: readiness.value };
  }
  if (page === 'replay' && runId) return { events: (await api(runPath(runId) + '/replay')).events };
  if (runId && ['candidates', 'evaluation', 'workspace'].includes(page)) {
    const [run, readiness] = await Promise.all([
      api(runPath(runId)),
      ['candidates', 'evaluation'].includes(page) ? api('/ready').catch(() => null) : null,
    ]);
    return { run, readiness };
  }
  return {};
}
