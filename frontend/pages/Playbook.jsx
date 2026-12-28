import { useState } from 'react';
import useAction from '../useAction';
import { api } from '../workbench-api';

export default function Playbook({ initial }) {
  const [refreshed, setRefreshed] = useState();
  const action = useAction();
  const [query,setQuery] = useState("");
  const rules = refreshed ?? initial.rules ?? [];
  const matching = rules.filter(rule=>[rule.pattern,rule.applies_when].join(" ").toLowerCase().includes(query.toLowerCase()));
  return <main id="main">
    <div className="heading"><div><h1>Playbook</h1></div></div>
    <p id="status" role="status" className={action.error || initial.error ? 'error' : undefined}>{action.message || initial.error}</p>
    <p>Optimization strategies learned from verified runs.</p><label>Search learned rules<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search strategy or applicability"/></label><section id="playbook">
      <div className="section-heading"><div><h2>Rules</h2></div>
        <button id="load-playbook" disabled={initial.loading || action.busy} onClick={() => action.perform('Loading Playbook…', async () => {
          setRefreshed((await api('/playbook')).rules);
          return 'Playbook refreshed.';
        })}>Refresh Playbook</button>
      </div>
      {rules.length>0 && !matching.length && <p>No learned strategies match your search.</p>}<div id="rules">{rules.length ? matching.map(rule => <article className="rule" key={rule.rule_id}>
        <h3>{rule.pattern}</h3><p>{rule.applies_when}</p><code>{rule.rule_id} , {rule.status}</code>
      </article>) : <p className="empty">{initial.loading ? 'Loading rules…' : 'Your Playbook is ready to learn. Complete and approve a verified optimization to build your library of optimization strategies.'}</p>}</div>{!rules.length && !initial.loading && !initial.error && <a className="flow-primary" href="/workbench/setup">Start an optimization</a>}
    </section>
  </main>;
}
