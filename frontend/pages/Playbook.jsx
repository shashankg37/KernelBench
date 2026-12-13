import { useState } from 'react';
import useAction from '../useAction';
import { api } from '../workbench-api';

export default function Playbook({ initial }) {
  const [refreshed, setRefreshed] = useState();
  const action = useAction();
  const rules = refreshed ?? initial.rules ?? [];
  return <main id="main">
    <div className="heading"><div><h1>Playbook</h1><p>Browse optimization rules and their validation status.</p></div></div>
    <p id="status" role="status" className={action.error || initial.error ? 'error' : undefined}>{action.message || initial.error}</p>
    <section id="playbook">
      <div className="section-heading"><div><h2>Rules</h2><p>Inspect learned rules. Copy a rule ID into a new run.</p></div>
        <button id="load-playbook" disabled={initial.loading || action.busy} onClick={() => action.perform('Loading Playbook…', async () => {
          setRefreshed((await api('/playbook')).rules);
          return 'Playbook refreshed.';
        })}>Refresh Playbook</button>
      </div>
      <div id="rules">{rules.length ? rules.map(rule => <article className="rule" key={rule.rule_id}>
        <h3>{rule.pattern}</h3><p>{rule.applies_when}</p><code>{rule.rule_id} · {rule.status}</code>
      </article>) : <p className="empty">{initial.loading ? 'Loading rules…' : 'No Playbook rules to display.'}</p>}</div>
    </section>
  </main>;
}
