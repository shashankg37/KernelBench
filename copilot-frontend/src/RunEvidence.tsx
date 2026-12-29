import type { Run } from "./api";

export function RunEvidence({ run, onBack, onRefresh }: { run: Run; onBack: () => void; onRefresh: () => void }) {
  const events = run.events ?? [];
  return <section className="evidence-page" aria-label="Run evidence and ledger">
    <div className="evidence-heading">
      <div><button className="evidence-back" onClick={onBack}>← Back to workspace</button><h1>Run evidence & ledger</h1><p>{run.spec.operator_id} · {run.run_id}</p></div>
      <button className="button secondary" onClick={onRefresh}>Refresh evidence</button>
    </div>
    <div className="evidence-summary">
      <span>Status <strong>{run.status.replaceAll("_", " ")}</strong></span>
      <span>Candidates <strong>{run.candidates.length}</strong></span>
      <span>Ledger events <strong>{events.length}</strong></span>
    </div>
    <h2>Candidate evidence</h2>
    {run.candidates.length === 0 && <p>No candidates have been generated for this run.</p>}
    {run.candidates.map((item, index) => <article className="evidence-card" key={item.candidate_id}>
      <h3>Candidate {index + 1} <small>{item.candidate_id}</small></h3>
      <p>Pre-compile gate: {item.gate ? item.gate.passed ? "Passed" : "Failed" : "Not recorded"}</p>
      {item.strategy_note && <p>{item.strategy_note}</p>}
      {(item.evaluations ?? []).map((evaluation, attempt) => <div key={attempt} className="evidence-attempt">
        <h4>Evaluation {attempt + 1} · {evaluation.status.replaceAll("_", " ")}{evaluation.gpu_name ? ` · ${evaluation.gpu_name}` : ""}</h4>
        {evaluation.results?.length ? <div className="evidence-table-wrap"><table><thead><tr><th>Shape</th><th>Correctness</th><th>Baseline</th><th>Candidate</th><th>Speedup</th></tr></thead><tbody>
          {evaluation.results.map((result, i) => <tr key={i}><td>{result.shape?.join(" × ") ?? "—"}</td><td>{result.passed === undefined ? "—" : result.passed ? "Passed" : "Failed"}{result.checks?.length ? ` (${result.checks.filter(c => c.passed).length}/${result.checks.length} checks)` : ""}</td><td>{result.baseline?.median_ms?.toFixed(4) ?? "—"} ms</td><td>{result.candidate?.median_ms?.toFixed(4) ?? "—"} ms</td><td>{result.speedup?.toFixed(2) ?? "—"}×</td></tr>)}
        </tbody></table></div> : <p>No shape results recorded.</p>}
      </div>)}
      {!item.evaluations?.length && <p>No evaluations recorded.</p>}
    </article>)}
    <h2>Event ledger</h2>
    {events.length === 0 && <p>No events recorded for this run.</p>}
    <ol className="ledger-list">{events.map((event, index) => <li key={event.event_id ?? index}>
      <details><summary><span>{event.event_type}</span><time>{event.created_at ? new Date(event.created_at).toLocaleString() : "Time unavailable"}</time></summary><pre>{JSON.stringify(event.data, null, 2)}</pre></details>
    </li>)}</ol>
  </section>;
}
