import { useEffect, useState } from 'react';
import { api } from './workbench-api';
import { runWork } from './copilot-workflow';

export function isCopilotRunFinished(status) {
  return !!status?.done || (status?.run?.events ?? []).some(event => ['copilot.completed', 'run.failed'].includes(event.event_type));
}

export default function useCopilotRun(initialRun) {
  const id = initialRun?.run_id;
  const managed = !!initialRun?.events?.some(event => event.event_type === 'copilot.confirmed');
  const [snapshot, setSnapshot] = useState(null);
  const [reconnecting, setReconnecting] = useState(false);
  const status = id && snapshot?.run?.run_id === id ? snapshot : { run: initialRun };
  const working = managed && !isCopilotRunFinished(status);

  useEffect(() => {
    if (!managed || !id || isCopilotRunFinished({ run: initialRun })) return;
    let active = true;
    let timer;
    let polling = false;
    const stream = new EventSource(`/api/copilot/runs/${encodeURIComponent(id)}/stream`);
    function receive(next) {
      if (!active || next?.run?.run_id !== id) return false;
      setSnapshot(next);
      setReconnecting(false);
      if (isCopilotRunFinished(next)) { stream.close(); clearTimeout(timer); return false; }
      return true;
    }
    async function poll() {
      try {
        const next = await api(`/copilot/runs/${encodeURIComponent(id)}/status`);
        if (!receive(next)) return;
      } catch {
        if (!active) return;
        setReconnecting(true);
      }
      if (active) timer = setTimeout(poll, 2500);
    }
    stream.onmessage = event => {
      try { receive(JSON.parse(event.data)); } catch { fallback(); }
    };
    function fallback() {
      stream.close();
      if (!active || polling) return;
      polling = true;
      setReconnecting(true);
      void poll();
    }
    stream.onerror = fallback;
    return () => { active = false; clearTimeout(timer); stream.close(); };
  }, [id, managed]);

  return { run: status.run, working, message: reconnecting && working ? 'Reconnecting to run progress. Optimization is still working…' : runWork(status).text, status };
}
