import WorkingStatus from '../WorkingStatus';
import useCopilotRun from '../useCopilotRun';
import useRunStream from '../useRunStream';
import { candidatesWithPreviews, newestRun } from '../generation-stream';
import BenchmarkCharts from '../BenchmarkCharts';
import CodeEditor from '../CodeEditor';
import { useEffect, useRef, useState } from 'react';
import useAction from '../useAction';
import { api, pretty, runPath, runUrl } from '../workbench-api';

const decisions = { approve: 'Approve', revise: 'Request revision', reject: 'Reject' };
const recorded = { approve: 'Approved', revise: 'Revision requested', reject: 'Rejected' };

function medianSpeedup(candidate) {
  const result = candidate.evaluations?.at(-1);
  if (result?.status !== 'passed') return null;
  const values = (result.results ?? []).map(item => item.speedup).filter(Number.isFinite).sort((a, b) => a - b);
  if (!values.length) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}
const canApprove = candidate => candidate.gate?.passed && medianSpeedup(candidate) > 1;
const format = (value, digits = 6) => Number.isFinite(value) ? value.toFixed(digits) : '—';

function Benchmarks({ results }) {
  return <div className="table-wrap" role="region" aria-label="GPU benchmark measurements" tabIndex={0}><table>
    <caption>Per-shape GPU benchmark</caption>
    <thead><tr>{['Shape', 'Baseline ms', 'Candidate ms', 'Speedup'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{results.map((result, index) => <tr key={index}>
      <td>{result.shape?.join(' × ')}</td>
      <td>{format(result.baseline?.median_ms)}</td><td>{format(result.candidate?.median_ms)}</td><td><span className={`speedup-pill${result.speedup >= 1.05 ? ' speedup-gain' : ''}`}>{format(result.speedup, 2)}{Number.isFinite(result.speedup) && '×'}</span></td>
    </tr>)}</tbody>
  </table></div>;
}

function DecisionActions({ candidate, busy, review }) {
  return <div className="verdict-decision-buttons" role="group" aria-label="Review decision">
    <button className="decision-reject" type="button" disabled={busy}
      onClick={event => review(candidate.candidate_id, 'reject', event.currentTarget)}>Reject</button>
    <button type="button" disabled={busy}
      onClick={event => review(candidate.candidate_id, 'revise', event.currentTarget)}>Request revision</button>
    <button className="primary" type="button" disabled={busy || !canApprove(candidate)}
      onClick={event => review(candidate.candidate_id, 'approve', event.currentTarget)}>Approve</button>
  </div>;
}

function VerdictBanner({ candidate, approval, best, busy, review }) {
  const latest = candidate.evaluations?.at(-1);
  const results = latest?.results ?? [];
  const correct = results.filter(result => result.passed).length;
  const speeds = results.map(result => result.speedup).filter(Number.isFinite);
  const speed = speeds.length ? `${format(Math.min(...speeds), 2)}${Math.min(...speeds) !== Math.max(...speeds) ? '–' + format(Math.max(...speeds), 2) : ''}× speedup` : '';
  const passed = latest?.status === 'passed';
  const failed = !candidate.gate?.passed || (latest && !passed);
  const state = approval ? `recorded-${approval.decision}` : failed ? 'failed' : passed ? 'passed' : 'pending';
  const title = approval ? recorded[approval.decision] : !candidate.gate?.passed ? 'Pre-compile gate rejected' : latest ? `Evaluation ${latest.status.replaceAll('_', ' ')}` : 'Awaiting GPU evaluation';
  return <div className={`verdict-banner verdict-${state}`}>
    <div className="verdict-summary">
      <span className="verdict-icon" aria-hidden="true">{approval ? approval.decision === 'approve' ? '✓' : '−' : failed ? '!' : passed ? '✓' : '◷'}</span>
      <div><h4>{title}{!!results.length && <> , {correct}/{results.length} correct</>}{speed && <> , {speed}</>}</h4>
        <p>{approval ? `Decision recorded by ${approval.reviewer}` : candidate.gate?.passed ? 'PASSED' : 'Resolve the gate findings before GPU evaluation.'}{best && ' , Best verified candidate'}</p>
      </div>
    </div>
    <div className="verdict-actions">{approval && <span className="recorded-state">{recorded[approval.decision]}</span>}<DecisionActions candidate={candidate} busy={busy} review={review} /></div>
  </div>;
}

function CandidateCard({ candidate, evaluation, best, approval, busy, evaluate, review, codeHeight = 480, part, candidateName }) {
  const id = candidate.candidate_id;
  const latest = candidate.evaluations?.at(-1);
  const reason = latest?.reason?.replace(/\x1b\[[0-9;]*m/g, '');
  const diagnostic = reason?.split('\n').reverse().find(line => /^\s*\w+(Error|Exception):/.test(line));
  const passed = candidate.gate?.passed;
  const intro = <div className="candidate-intro">{candidate.strategy_note && <>{part === 'details' && <h4 className="candidate-strategy-label">{candidateName} · Strategy</h4>}<p>{candidate.strategy_note}</p></>}</div>;
  const evidence = <div className="candidate-evidence">
    {part !== 'details' && <span role={candidate.stream_state ? 'status' : undefined} className={candidate.stream_state ? 'generation-preview-status' : passed ? 'gate-pass' : 'gate-fail'}>{candidate.stream_state ? ({ running: 'Generating code…', completed: 'Generation complete · validating…', failed: 'Generation interrupted · draft cannot be evaluated' }[candidate.stream_state]) : passed ? 'PASSED' : 'Pre-compile gate rejected'}</span>}
    {candidate.gate?.reasons?.map((reason, i) => <p className="gate-fail" key={i}>{reason}</p>)}
    {reason && <p className="gate-fail">{diagnostic?.trim() || reason.split('\n')[0].slice(0, 230)}</p>}
    <button type="button" aria-label={`Evaluate on GPU: ${id}`} disabled={busy || !passed} onClick={() => evaluate(candidate)}>Evaluate on GPU</button>
  </div>;
  const Container = "div";
  return <Container className={evaluation ? "evaluation-layout" : "candidate-code-column"} data-candidate-id={id}>
    {evaluation ? <>
      <section className="evaluation-code-pane" aria-label="Candidate source code">
        <CodeEditor value={candidate.code} readOnly label={`Source for ${id}`} height={Math.min(640, candidate.code.trimEnd().split('\n').length * 19 + 34)} compactCode/>
      </section>
      <section className="evaluation-review-pane" aria-label="Benchmark results and approval">
        <VerdictBanner candidate={candidate} approval={approval} best={best} busy={busy} review={review}/>
        {intro}
        {(reason || candidate.gate?.reasons?.length>0) && <div className="evaluation-diagnostics">{candidate.gate?.reasons?.map((reason,i)=><p key={i}>{reason}</p>)}{reason && <p>{diagnostic?.trim() || reason.split('\n')[0].slice(0,230)}</p>}</div>}
        {!!latest?.results?.length && <Benchmarks results={latest.results}/>}
        {approval?.note && <p className="recorded-review-note">Review note: {approval.note}</p>}
        {!canApprove(candidate) && <p className="approval-requirement">Approval requires a passed GPU evaluation and median speedup above 1×.</p>}
        <div className="evaluation-footer"><button type="button" aria-label={`Evaluate on GPU: ${id}`} disabled={busy || !passed} onClick={()=>evaluate(candidate)}>Evaluate on GPU</button></div>
      </section>
    </> : <>{part !== 'details' && <CodeEditor value={candidate.code} readOnly label={`Source for ${id}`} height={codeHeight} compactCode />}{part !== 'code' && <>{intro}{evidence}</>}</>}
  </Container>;
}

export default function RunReview({ initial, evaluation = false }) {
  const [updated, setRun] = useState();
  const copilot = useCopilotRun(initial.run);
  const [redirecting,setRedirecting] = useState(false);
  useEffect(()=>{
    const candidateId=new URLSearchParams(location.search).get('candidate');
    if(candidateId) selectCandidate(candidateId);
  },[initial.runId]);
  const [manualOpen,setManualOpen] = useState(false);
  const [selectedId, selectCandidate] = useState(null);
  const [review, setReview] = useState();
  const [reviewError, setReviewError] = useState('');
  const dialog = useRef(null);
  const form = useRef(null);
  const action = useAction();
  const live = useRunStream(initial.runId ?? initial.run?.run_id);
  const run = newestRun(live, updated, copilot.run, initial.run);
  const generationActive = run?.events?.some(event => event.event_type === 'generation.started' &&
    !run.events.some(end => ['generation.completed', 'generation.failed'].includes(end.event_type) && end.data.generation_id === event.data.generation_id));
  const busy = action.busy || copilot.working || generationActive;
  const currentRunId = run?.run_id ?? initial.runId ?? (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('run') : null);
  const path = runPath(run?.run_id ?? initial.runId);
  const refresh = async () => setRun(await api(path));
  const evaluateOne = candidate => api(path + '/candidates/' + encodeURIComponent(candidate.candidate_id) + '/evaluate', {});
  const candidates = evaluation ? run?.candidates ?? [] : candidatesWithPreviews(run);
  const selected = candidates.find(c => c.candidate_id === selectedId) ?? candidates[0];
  const name = c => "Candidate " + String.fromCharCode(65 + candidates.filter(x=>x.round_index===c.round_index).indexOf(c));
  const round = Math.max(-1, ...(run?.candidates ?? []).map(candidate => candidate.round_index)) + 1;
  const exhausted = run && round >= run.spec.iteration_budget;
  const ready = initial.readiness?.checks?.harness_generation?.configured;
  const eligible = candidates.filter(candidate => candidate.gate?.passed && !candidate.evaluations?.length);
  const best = candidates.filter(canApprove).sort((a, b) => medianSpeedup(b) - medianSpeedup(a))[0];
  const groups = Map.groupBy([...candidates].sort((a, b) => a.round_index - b.round_index), candidate => candidate.round_index);
  const error = action.error || (initial.error && !updated);
  const message = action.message || (!updated && initial.error) || (!initial.loading && !initial.runId && 'Choose a run from My runs to continue.');
  function evaluate(candidate) {
    action.perform('Evaluating on GPU. Keep this page open.', async () => {
      try { await evaluateOne(candidate); } catch (error) { await refresh(); throw error; }
      action.progress('Loading benchmark results…');
      if (!evaluation) {
        setRedirecting(true);
        location.assign(runUrl('evaluation',run?.run_id ?? initial.runId)+'&candidate='+encodeURIComponent(candidate.candidate_id)+'#candidates');
        return 'Opening evaluation results…';
      }
      await refresh();
      selectCandidate(candidate.candidate_id);
      return 'Evaluation recorded. Review the correctness and timing evidence.';
    });
  }
  function evaluateAll() {
    action.perform('Starting GPU comparisons…', async () => {
      let failures = 0;
      for (const [index, candidate] of eligible.entries()) {
        action.progress(`Evaluating candidate ${index + 1} of ${eligible.length} on GPU. Keep this page open.`);
        try { await evaluateOne(candidate); } catch { failures++; }
        await refresh();
      }
      if (failures) throw new Error(`${failures} evaluation requests failed. Check the recorded results or retry an individual candidate.`);
      return 'GPU comparisons recorded. Review the results below.';
    });
  }
  function generate() {
    action.perform('Generating three Triton candidates…', async () => {
      let result;
      try { result = await api(path + '/generate', { round_index: round }); } catch (error) { await refresh(); throw error; }
      setRun(result);
      const passed = result.candidates.filter(candidate => candidate.round_index === round && candidate.gate?.passed).length;
      return `Generated three candidates. ${passed} passed the pre-compile gate.`;
    });
  }
  function submitCandidate(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    action.perform('Submitting candidate and checking the pre-compile gate…', async () => {
      if (!fields.code.trim() || fields.code.length > 100000) throw new Error('Provide candidate code between 1 and 100,000 characters.');
      await api(path + '/candidates', { ...fields, round_index: Number(fields.round_index) });
      await refresh();
      return 'Candidate recorded. Inspect the gate result before evaluating.';
    });
  }
  function openReview(id, decision, trigger) {
    setReview({ id, decision, trigger });
    setReviewError('');
    form.current.reset();
    dialog.current.showModal();
    form.current.elements.reviewer.focus();
  }
  function recordDecision(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const reviewer = fields.reviewer.trim();
    if (!reviewer) { setReviewError('Enter your name to record the decision.'); return; }
    setReviewError('');
    action.perform('Recording reviewer decision…', async () => {
      try {
        await api(path + '/approval', { candidate_id: review.id, decision: review.decision, reviewer, note: fields.note.trim() });
      } catch (error) { setReviewError(error.message); return; }
      dialog.current.close();
      try { await refresh(); }
      catch { throw new Error('Decision recorded. Refresh the run to see the updated result.'); }
      return 'Reviewer decision recorded in the ledger.';
    });
  }
  return <>
    <main id="main" aria-busy={initial.loading || busy || redirecting} className={evaluation ? "evaluation-page" : "candidates-page"}>
      <nav className="run-view-tabs" aria-label="Candidates and evaluation views">{[['candidates','Candidates & Review'],['evaluation','Evaluation & Benchmarks']].map(([view,label])=><a key={view} href={currentRunId ? runUrl(view,currentRunId) : '/workbench/'+view} onClick={event => {
        const id = new URLSearchParams(window.location.search).get('run');
        if (id && !event.currentTarget.href.includes('?run=')) {
          event.preventDefault();
          window.location.href = runUrl(view, id);
        }
      }} aria-current={(view==='evaluation')===evaluation ? 'page' : undefined}>{label}</a>)}</nav>
      <div className="heading"><div><h1>{evaluation ? 'Evaluation & benchmarks' : 'Candidates & review'}</h1>
        {evaluation && (initial.loading || busy || redirecting) && <WorkingStatus startedAt={initial.loading ? undefined : action.startedAt} message={initial.loading ? 'Loading optimization results…' : redirecting ? 'Opening evaluation results…' : copilot.working ? copilot.message : action.message}/>} 
        </div>{evaluation && <div className="candidate-heading-actions"><button id="evaluate-all" disabled={busy || !eligible.length} onClick={evaluateAll}>Evaluate eligible candidates</button></div>}{!evaluation && run && <div className="candidate-heading-actions"><button id="generate-candidates" className="primary" disabled={busy || !ready || exhausted} title={exhausted ? 'Iteration budget used. Existing candidates can still be evaluated.' : !ready ? 'Model generation is unavailable. Manual submission remains available.' : 'Generate three candidates for round '+(round+1)} onClick={generate}>Generate 3 candidates</button>{(!ready || exhausted) && <small>{exhausted ? 'Iteration budget used' : 'Model generation unavailable'}</small>}</div>}</div>
      {!copilot.working && initial.run?.events?.some(event => event.event_type === 'copilot.confirmed') && <p role="status" aria-live="polite">{copilot.message}</p>}
      <p id="status" role="status" hidden={initial.loading || busy || redirecting} className={error ? 'error' : undefined}>{message}</p>
      {!initial.loading && !busy && !redirecting && !initial.runId && <a className="empty-state-runs-button" href="/workbench/runs">My runs</a>}
      <section id="workspace">
        {run && <div id="run-content">
          {evaluation ? <>
            <div className="benchmark-summary"><div><span>Best verified</span><strong>{best ? name(best) : "Awaiting verification"}</strong>{best && <small>{best.evaluations.at(-1).results.filter(r=>r.passed).length}/{best.evaluations.at(-1).results.length} shapes passed correctness</small>}</div><div><span>Median speedup</span><strong>{best ? medianSpeedup(best).toFixed(2)+"×" : "—"}</strong></div><div><span>Peak speedup</span><strong>{best ? Math.max(...best.evaluations.at(-1).results.map(r=>r.speedup).filter(Number.isFinite)).toFixed(2)+"×" : "—"}</strong></div></div><div className="section-heading"><h2>GPU comparison</h2></div>
            <BenchmarkCharts candidates={candidates} />
          </> : <>
            
          </>}
          {evaluation ? (<div className="candidate-browser"><nav className="candidate-selector" aria-label="Candidate selection">{candidates.map(c=><button key={c.candidate_id} aria-pressed={selected===c} onClick={()=>selectCandidate(c.candidate_id)}>{name(c)}<small>{medianSpeedup(c)!=null ? medianSpeedup(c).toFixed(2)+'× median' : c.gate?.passed ? 'Awaiting GPU evaluation' : 'Gate rejected'}</small></button>)}</nav><div id="candidates" className="candidate-detail">{selected ? <><h3>Candidate code</h3><CandidateCard key={selected.candidate_id} candidate={selected} evaluation={evaluation} best={selected===best} approval={run.approvals.findLast(a=>a.candidate_id===selected.candidate_id)} busy={busy} evaluate={evaluate} review={openReview}/></> : <p>{copilot.working ? "Copilot is working. Candidates and evaluation results will appear as they are recorded." : "No candidates yet. Generate candidates to begin."}</p>}</div></div>) : <div id="candidates" className="candidate-rounds">
            {Array.from(groups, ([index, group]) => <section className="candidate-round-group" key={index} aria-labelledby={'round-'+index}>
              <div className="round-code-panel"><h2 id={'round-'+index}>Round {index+1}</h2><div className="candidate-grid">
                {group.map((c, slot) => <section className="candidate-grid-item" key={slot} aria-label={name(c)}><div className="candidate-title-row"><h3>{name(c)}</h3><span className={c.stream_state ? 'generation-preview-status' : c.gate?.passed ? 'gate-pass' : 'gate-fail'}>{c.stream_state ? ({running: 'Generating…', completed: 'Validating…', failed: 'Generation interrupted'}[c.stream_state]) : c.gate?.passed ? 'PASSED' : 'REJECTED'}</span></div><CandidateCard candidate={c} part="code" codeHeight={Math.min(640, Math.max(...group.map(item => item.code.trimEnd().split('\n').length)) * 19 + 34)} /></section>)}
              </div></div>
              <div className="candidate-grid candidate-details-grid">{group.map((c, slot) => <section className="candidate-grid-item" key={slot} aria-label={name(c)+' strategy and evaluation'}><CandidateCard candidate={c} candidateName={name(c)} part="details" busy={busy} evaluate={evaluate} /></section>)}</div>
            </section>)}
            {!candidates.length && <p>{copilot.working ? "Copilot is working. Candidates and evaluation results will appear as they are recorded." : "No candidates yet. Generate candidates to begin."}</p>}
          </div>}
          {!evaluation && (initial.loading || busy || redirecting) && <WorkingStatus startedAt={initial.loading ? undefined : action.startedAt} message={initial.loading ? 'Loading optimization results…' : redirecting ? 'Opening evaluation results…' : copilot.working ? copilot.message : action.message}/>} 
          {!evaluation && <>
            <section className="manual-candidate manual-candidate-card"><h2><button className="manual-toggle" type="button" aria-expanded={manualOpen} aria-controls="manual-candidate-body" onClick={()=>setManualOpen(!manualOpen)}>Submit a candidate manually<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d={manualOpen ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'}/></svg></button></h2><div id="manual-candidate-body" className="manual-candidate-body" hidden={!manualOpen}>
              <form id="candidate-form" onSubmit={submitCandidate}>
                <CodeEditor name="code" label="Candidate Python / Triton code" height={220} required />
                <label>Strategy note<input name="strategy_note" maxLength={2000} /></label>
                <label className="candidate-round-field">Round index<input name="round_index" type="number" min={0} max={49} required defaultValue={0} /></label>
                <button disabled={busy}>Submit candidate</button>
              </form></div>
            </section>
          </>}
        </div>}
      </section>
    </main>
    {evaluation && <dialog ref={dialog} id="review-dialog" aria-labelledby="review-title" aria-describedby="review-target"
      onCancel={event => { if (action.busy) event.preventDefault(); }} onClose={() => { review?.trigger.focus(); setReview(undefined); }}>
      <form ref={form} id="approval-form" onSubmit={recordDecision}>
        <h2 id="review-title">{review ? decisions[review.decision] + ' candidate' : 'Review candidate'}</h2><p id="review-target">{review?.id}</p>
        <label>Reviewer name<input name="reviewer" maxLength={200} required autoComplete="name" /></label>
        <label>Review note <span className="field-hint">(optional)</span><textarea name="note" rows={4} maxLength={5000} /></label>
        <p id="review-error" role="alert">{reviewError}</p>
        <div className="dialog-actions"><button id="review-cancel" type="button" disabled={action.busy} onClick={() => dialog.current.close()}>Cancel</button>
          <button className="primary" disabled={action.busy} type="submit">Record decision</button></div>
      </form>
    </dialog>}
  </>;
}

function Round({ index, group, run, best, ...props }) {
  return <section className="candidate-round-group"><h3 className="candidate-round">Round {index + 1}</h3><div className="round-candidates">
    {group.map(candidate => <CandidateCard key={candidate.candidate_id} candidate={candidate} best={candidate === best}
      approval={run.approvals.findLast(item => item.candidate_id === candidate.candidate_id)} {...props} />)}
  </div></section>;
}
