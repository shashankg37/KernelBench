import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getCodeContext, serverCodeContext, subscribeCodeContext, getActiveRun, resolveCodeSource } from './copilot-context';
import { api, runUrl } from './workbench-api';
import { runWork } from './copilot-workflow';
import { getApiActivity, subscribeApiActivity } from './api-activity';
import './copilot.css';
import './copilot-reference.css';

const noActivity = [];
const serverActivity = () => noActivity;

function Icon({ name, size = 16 }) {
  const paths = { spark: 'm12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3Z', close: 'm6 6 12 12M6 18 18 6', minus: 'M5 12h14', send: 'M12 19V5m-6 6 6-6 6 6', plus: 'M12 5v14M5 12h14', file: 'M14 2H6a2 2 0 0 0-2 2v16h16V8l-6-6Zm0 0v6h6M8 13h8M8 17h5', attach: 'm8 12 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l8-8', play: 'm8 5 11 7-11 7V5Z', check: 'm5 12 4 4L19 6', arrow: 'M7 17 17 7M7 7h10v10' };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.spark}/></svg>;
}

function MessageText({ text }) {
  return text.split(/(```[\s\S]*?```)/g).map((part, index) => part.startsWith('```')
    ? <pre key={index}><code>{part.replace(/^```[^\n]*\n?/, '').replace(/```$/, '')}</code></pre>
    : <span className="kb-chat-prose" key={index}>{part}</span>);
}

function CopilotOrb() {
  return <div className="kb-orb-stage" aria-hidden="true"><div className="kb-purple-orb"/></div>;
}

export default function Copilot({ page, initial }) {
  const [open, setOpen] = useState(false);
  const [workingOn, setWorkingOn] = useState('');
  const apiActivity = useSyncExternalStore(subscribeApiActivity, getApiActivity, serverActivity);
  const processActivity = apiActivity.filter(item => item.method === 'POST' && /^\/runs(?:\/|$)/.test(item.path)).slice(-4);
  useEffect(() => { try { setOpen(sessionStorage.getItem('kernelbench-copilot-open') === 'true'); } catch {} }, []);
  const [messages, setMessages] = useState([]);
  const [conversation, setConversation] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [plan, setPlan] = useState(null);
  const [status, setStatus] = useState(null);
  const work = status ? runWork(status) : null;
  const [attachment, setAttachment] = useState(null);
  const [includeCode, setIncludeCode] = useState(true);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const code = useSyncExternalStore(subscribeCodeContext, getCodeContext, serverCodeContext);
  const [savedRun] = useState(getActiveRun);
  const [contextRun, setContextRun] = useState(null);
  const [contextLoading, setContextLoading] = useState(false);
  const list = useRef(null);
  const input = useRef(null);
  const launcher = useRef(null);
  const upload = useRef(null);
  const requestController = useRef(null);
  const activeRun = page === 'setup' ? undefined : initial.run?.run_id || initial.runId || savedRun || plan?.run_id;
  const attachedRun = initial.run || (contextRun?.run_id === activeRun ? contextRun : null);
  const source = resolveCodeSource(attachment, code, attachedRun);
  useEffect(() => {
    if (!activeRun || initial.run?.run_id === activeRun) { setContextLoading(false); return; }
    let active = true;
    setContextLoading(true);
    void api(`/runs/${encodeURIComponent(activeRun)}`).then(run => { if (active) setContextRun(run); }).catch(() => { if (active) setContextRun(null); }).finally(() => { if (active) setContextLoading(false); });
    return () => { active = false; };
  }, [activeRun, initial.run]);
  const selectedSession = initial.run?.events?.find(event => event.event_type === 'copilot.confirmed')?.data?.session_id;

  function toggleOpen(value) {
    setOpen(value);
    try { sessionStorage.setItem('kernelbench-copilot-open', String(value)); } catch {}
  }
  useEffect(() => {
    const id = status?.run?.run_id;
    if (!id || !work) return;
    try {
      if (sessionStorage.getItem('kernelbench-copilot-follow-run') !== id) return;
      const key = `${id}:${work.phase}`;
      if (sessionStorage.getItem('kernelbench-copilot-follow-phase') === key) return;
      sessionStorage.setItem('kernelbench-copilot-follow-phase', key);
      const destination = runUrl(work.page, id);
      if (location.pathname !== `/workbench/${work.page}` || new URLSearchParams(location.search).get('run') !== id) location.assign(destination);
    } catch {}
  }, [status, work?.phase]);

  function remember(data) {
    setConversation(data.conversation_id); setMessages(data.messages);
    try { sessionStorage.setItem('kernelbench-copilot-chat', data.conversation_id); } catch {}
    const saved = [...data.messages].reverse().find(message => message.plan_session)?.plan_session;
    if (saved && !selectedSession) { setPlan(saved); void api(`/copilot/sessions/${saved.session_id}`).then(setPlan).catch(() => {}); }
  }
  useEffect(() => {
    let active = true;
    try { const id = sessionStorage.getItem('kernelbench-copilot-chat'); if (id) void api(`/copilot/chats/${id}`).then(data => { if (active) remember(data); }).catch(() => { try { sessionStorage.removeItem('kernelbench-copilot-chat'); } catch {} }); } catch {}
    return () => { active = false; requestController.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!selectedSession) return;
    let active = true;
    void api(`/copilot/sessions/${selectedSession}`).then(value => { if (active) setPlan(value); }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [selectedSession]);
  useEffect(() => {
    if (!open) return;
    input.current?.focus({ preventScroll: true });
    const escape = event => { if (event.key === 'Escape') { toggleOpen(false); launcher.current?.focus(); } };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [open]);
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [messages, busy, plan?.run_id, open, status, apiActivity]);
  useEffect(() => {
    if (!plan?.run_id) return;
    let cancelled = false;
    let timer;
    const stream = new EventSource(`/api/copilot/runs/${encodeURIComponent(plan.run_id)}/stream`);
    stream.onmessage = event => { try { const next = JSON.parse(event.data); setStatus(next); if (next.done) stream.close(); } catch {} };
    async function poll() {
      try { const next = await api(`/copilot/runs/${plan.run_id}/status`); if (cancelled) return; setStatus(next); if (!next.done) timer = setTimeout(poll, 2500); }
      catch (e) { if (!cancelled) { setError('Progress connection interrupted. Reconnecting…'); timer = setTimeout(poll, 5000); } }
    }
    stream.onerror = () => { stream.close(); void poll(); };
    return () => { cancelled = true; clearTimeout(timer); stream.close(); };
  }, [plan?.run_id]);

  async function send(value = prompt) {
    if (busy || contextLoading || initial.loading || !value.trim()) return;
    setBusy(true); setError('');
    setWorkingOn(includeCode ? `Reading ${source.label} and preparing a response…` : 'Preparing a response to your message…');
    requestController.current = new AbortController();
    try {
      const response = await fetch('/api/copilot/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: requestController.current.signal,
        body: JSON.stringify({ message: value.trim(), conversation_id: conversation, reference_code: includeCode ? source?.source : undefined,
          file_name: source?.label || 'reference.py', run_id: includeCode && !attachment ? attachedRun?.run_id : undefined, include_context: includeCode }) });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'The copilot could not reply. Please retry.');
      remember(data); setPrompt(''); setConfirmed(false); setEdit(false);
    } catch (e) { setError(e.name === 'AbortError' ? 'Stopped waiting. Retry your message when you are ready.' : e.message); }
    finally { setBusy(false); requestController.current = null; }
  }
  async function decide(decision, settings) {
    if (!plan || busy) return;
    setBusy(true); setError('');
    setWorkingOn(decision === 'confirm' ? 'Starting your confirmed optimization workflow…' : decision === 'edit' ? 'Saving the revised optimization settings…' : 'Dismissing the optimization plan…');
    try { const next = await api(`/copilot/sessions/${plan.session_id}/decision`, { revision: plan.plan.revision, decision, settings, confirm_gpu_spend: decision === 'confirm' && confirmed }); setPlan(next); setEdit(false); if (next.run_id) { try { sessionStorage.setItem('kernelbench-active-run', next.run_id); sessionStorage.setItem('kernelbench-copilot-follow-run', next.run_id); sessionStorage.setItem('kernelbench-copilot-follow-phase', `${next.run_id}:starting`); sessionStorage.setItem('kernelbench-copilot-open', 'true'); } catch {} location.assign(runUrl('studio', next.run_id)); } }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function attach(event) {
    const file = event.target.files?.[0]; if (!file) return;
    try { if (file.size > 100000) throw new Error('Attach a code file smaller than 100 KB.'); setAttachment({ label: file.name, source: await file.text() }); setIncludeCode(true); setError(''); }
    catch (e) { setError(e.message); }
    event.target.value = '';
  }
  const spec = plan?.plan?.spec;
  const inactive = !!plan?.rejected || !!plan?.run_id;
  return <div className="kb-copilot">
    {open && <section className={`kb-chat-window${!messages.length && !plan ? ' kb-chat-empty' : ''}`} role="dialog" aria-modal="false" aria-labelledby="kb-chat-title">
      <header className="kb-chat-header"><div className="kb-chat-brand"><span className="kb-chat-brand-icon"><Icon name="spark" size={17}/></span><div><h2 id="kb-chat-title">KernelBench Copilot</h2><p>Your optimization assistant</p></div></div><button type="button" className="kb-chat-minimize" aria-label="Minimize copilot" onClick={() => {toggleOpen(false);launcher.current?.focus();}}><span aria-hidden="true">−</span></button></header>
      <div className="kb-chat-messages" ref={list} role="log" aria-label="Copilot conversation" aria-live="polite">
        {!messages.length && !plan && <div className="kb-chat-welcome"><div className="kb-chat-orb-greeting"><CopilotOrb/><h3>How can I help you?</h3></div></div>}
        {messages.map((message, index) => <article className={`kb-chat-message kb-chat-${message.role}`} key={index}><div className="kb-chat-author">{message.role === 'assistant' && <span className="kb-chat-avatar"><Icon name="spark" size={10}/></span>}{message.role === 'user' ? 'You' : 'Copilot'}{message.file_name && <small>{message.file_name}</small>}</div><MessageText text={message.text}/></article>)}
        {plan?.plan && <section className="kb-chat-plan" aria-label="Optimization plan"><h3>{inactive ? plan.rejected ? 'Plan dismissed' : 'Optimization started' : 'Ready to optimize'}</h3><p>{spec.operator_id} · {plan.plan.gpu} · {spec.dtype.toUpperCase()}</p><dl><div><dt>Input shapes</dt><dd>{spec.shapes.map(item => item.shape.join(' × ')).join(', ')}</dd></div><div><dt>Budget</dt><dd>{spec.iteration_budget} round{spec.iteration_budget === 1 ? '' : 's'} · up to {spec.gpu_time_budget_seconds}s GPU</dd></div></dl>
          {!inactive && <><button className="kb-chat-text-button" disabled={busy} onClick={() => { setEdit(!edit); setDraft(JSON.stringify({ shapes: spec.shapes, dtype: spec.dtype, rtol: spec.rtol, atol: spec.atol, iteration_budget: spec.iteration_budget, gpu_time_budget_seconds: spec.gpu_time_budget_seconds }, null, 2)); }}>Edit settings</button>{edit && <div className="kb-chat-edit"><label>Plan settings (JSON)<textarea aria-label="Plan settings (JSON)" value={draft} onChange={e => setDraft(e.target.value)}/></label><button disabled={busy} onClick={() => { try { void decide('edit', JSON.parse(draft)); } catch { setError('Plan settings must be valid JSON.'); } }}>Save plan settings</button></div>}<label className="kb-chat-confirm"><input type="checkbox" checked={confirmed} disabled={busy || edit} onChange={e => setConfirmed(e.target.checked)}/>Use up to {spec.gpu_time_budget_seconds}s GPU time</label><div className="kb-chat-plan-actions"><button className="kb-chat-run" disabled={busy || !confirmed || edit} onClick={() => void decide('confirm')}><Icon name="play" size={12}/>Run optimization</button><button disabled={busy} onClick={() => void decide('reject')}>Dismiss</button></div></>}
          {plan.run_id && <p className="kb-chat-progress" role="status">{work?.text || 'Following the existing optimization workflow…'}</p>}
        </section>}
        {processActivity.map(item => <p className="kb-chat-progress" key={item.id} role={item.state === 'running' ? 'status' : undefined}>{item.label}: {item.state === 'running' ? item.detail : item.state === 'failed' ? 'Failed. Check the recorded error.' : 'Completed.'}</p>)}
        {busy && <p className="kb-chat-working" role="status"><span/>{workingOn || 'Copilot is working…'}</p>}
      </div>
      {error && <div className="kb-chat-error" role="alert"><span>{error}</span><button aria-label="Dismiss copilot error" onClick={() => setError('')}><Icon name="close" size={13}/></button></div>}
      <div className="kb-chat-compose-area"><div className={`kb-chat-context${!source && !activeRun ? ' is-empty' : ''}`}><label><input type="checkbox" checked={includeCode} onChange={e => setIncludeCode(e.target.checked)}/><Icon name="file" size={12}/>{source?.label || (activeRun ? 'Current run' : 'No code attached')}</label>{attachment && <button onClick={() => setAttachment(null)} aria-label="Remove code attachment"><Icon name="close" size={12}/></button>}{contextLoading ? <span>Loading run context…</span> : attachedRun && <span>Run attached</span>}</div><form onSubmit={e => { e.preventDefault(); void send(); }}><textarea ref={input} aria-label="Message copilot" placeholder="Ask me anything…" value={prompt} maxLength={4000} onChange={e => setPrompt(e.target.value)} disabled={busy} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}/><div className="kb-chat-compose-tools"><input ref={upload} type="file" accept=".py,.txt,.triton,.cu,.json" onChange={attach} hidden/><button type="button" onClick={() => upload.current?.click()} disabled={busy} className="kb-chat-attach" aria-label="Attach code file"><Icon name="attach" size={17}/></button>{busy ? <button type="button" className="kb-chat-send" onClick={() => requestController.current?.abort()} disabled={!requestController.current} aria-label="Stop waiting for copilot"><Icon name="close" size={14}/><span>Stop</span></button> : <button type="submit" className="kb-chat-send" disabled={!prompt.trim() || contextLoading || initial.loading} aria-label="Send copilot message"><Icon name="send" size={17}/></button>}</div></form></div>
    </section>}
    <button ref={launcher} type="button" className={`kb-chat-launcher${open ? ' is-open' : ''}`} onClick={() => toggleOpen(!open)} aria-label={open ? 'Close AI copilot' : 'Open AI copilot'} aria-expanded={open}><Icon name="spark" size={17}/><span>{'Copilot'}</span></button>
  </div>;
}
