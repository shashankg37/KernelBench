import { useState } from 'react';
import useAction from '../useAction';
import { api } from '../workbench-api';

function Rule({ rule }) {
  const source = rule.evidence_run_ids?.[0];
  const validation = rule.validation;
  const [campaign, setCampaign] = useState();
  const [campaignError, setCampaignError] = useState('');
  const [loading, setLoading] = useState(false);
  async function loadCampaign() {
    setLoading(true);
    setCampaignError('');
    try {
      const run = await api(`/runs/${encodeURIComponent(source)}`);
      const events = run.events.filter(event => event.event_type.startsWith('rsi.validation_') && event.data.rule_id === rule.rule_id);
      setCampaign(events);
    } catch (error) { setCampaignError(error.message); }
    finally { setLoading(false); }
  }
  return <article className="rule">
    <h3>{rule.pattern}</h3><p>{rule.applies_when}</p>
    <p><strong>{rule.status === 'active' ? 'Validated and active' : rule.status === 'reverted' ? 'Reverted after validation' : 'Candidate awaiting validation'}</strong> · Version {rule.version} · <code>{rule.rule_id}</code></p>
    {source && <p>Dev evidence: <a href={`/workbench/evaluation?run=${encodeURIComponent(source)}`}>{source}</a></p>}
    {source && <button type="button" disabled={loading} onClick={loadCampaign}>{loading ? 'Loading validation…' : 'Check RSI validation activity'}</button>}
    {campaignError && <p role="alert">{campaignError}</p>}
    {campaign && <div role="status">{campaign.length ? campaign.map(event => <p key={event.event_id}>
      {event.event_type === 'rsi.validation_started' ? `Held-out validation started with ${event.data.pairs?.length ?? 0} operator pairs.`
        : event.event_type === 'rsi.validation_completed' ? `Held-out validation completed: ${event.data.promoted ? 'promoted' : 'reverted'}.`
        : event.event_type === 'rsi.validation_failed' ? `Held-out validation failed: ${event.data.reason}`
        : event.event_type === 'rsi.validation_blocked' ? `Held-out validation blocked: ${event.data.reason}` : event.event_type}
    </p>) : <p>No RSI validation campaign has been recorded for this rule.</p>}</div>}
    {validation && <details><summary>Held-out validation evidence</summary>
      <p>{validation.reason}</p><p>Promoted: {validation.promoted ? 'Yes' : 'No'}</p>
      <ul>{validation.comparisons?.map(pair => <li key={pair.control_run_id}>
        <strong>{pair.operator_id}</strong>: control {pair.control_median_speedup?.toFixed(2) ?? '—'}×, rule {pair.playbook_median_speedup?.toFixed(2) ?? '—'}×.
        {' '}<a href={`/workbench/evaluation?run=${encodeURIComponent(pair.control_run_id)}`}>Control run</a>
        {' · '}<a href={`/workbench/evaluation?run=${encodeURIComponent(pair.playbook_run_id)}`}>Rule run</a>
      </li>)}</ul>
    </details>}
  </article>;
}

export default function Playbook({ initial }) {
  const [refreshed, setRefreshed] = useState();
  const action = useAction();
  const [query,setQuery] = useState("");
  const rules = refreshed ?? initial.rules ?? [];
  const matching = rules.filter(rule=>[rule.pattern,rule.applies_when].join(" ").toLowerCase().includes(query.toLowerCase()));
  return <main id="main">
    <div className="heading"><div><h1>Playbook</h1></div></div>
    <p id="status" role="status" className={action.error || initial.error ? 'error' : undefined}>{action.message || initial.error}</p>
    <p className="playbook-subtitle">Optimization strategies learned from verified runs.</p><input className="playbook-search" aria-label="Search learned rules" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search strategy or applicability"/><section id="playbook">
      <div className="section-heading"><div><h2>Rules</h2></div>
        <button id="load-playbook" disabled={initial.loading || action.busy} onClick={() => action.perform('Loading Playbook…', async () => {
          setRefreshed((await api('/playbook')).rules);
          return 'Playbook refreshed.';
        })}>Refresh Playbook</button>
      </div>
      {rules.length>0 && !matching.length && <p>No learned strategies match your search.</p>}<div id="rules">{rules.length ? matching.map(rule => <Rule rule={rule} key={rule.rule_id} />) : <p className="empty">{initial.loading ? 'Loading rules…' : 'Your Playbook is ready to learn. Complete and approve a verified optimization to build your library of optimization strategies.'}</p>}</div>{!rules.length && !initial.loading && !initial.error && <a className="flow-primary" href="/workbench/setup">Start an optimization</a>}
    </section>
  </main>;
}
