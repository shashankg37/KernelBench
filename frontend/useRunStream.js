import { useEffect, useState } from 'react';
import { api, runPath } from './workbench-api';
import { newestRun } from './generation-stream';

export default function useRunStream(runId) {
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    if (!runId) return;
    let active = true;
    let timer;
    let polling = false;
    const path = runPath(runId);
    const stream = new EventSource('/api' + path + '/stream');
    const receive = run => {
      if (active && run?.run_id === runId) setSnapshot(previous =>
        newestRun(previous?.run_id === runId ? previous : null, run));
    };
    async function poll() {
      try { receive(await api(path)); } catch { /* EventSource keeps reconnecting too. */ }
      if (active && polling) timer = setTimeout(poll, 1500);
    }
    stream.onmessage = event => {
      try {
        receive(JSON.parse(event.data));
        polling = false;
        clearTimeout(timer);
      } catch { fallback(); }
    };
    function fallback() {
      if (!active || polling) return;
      polling = true;
      void poll();
    }
    stream.onerror = fallback;
    return () => { active = false; polling = false; clearTimeout(timer); stream.close(); };
  }, [runId]);
  return snapshot?.run_id === runId ? snapshot : null;
}
