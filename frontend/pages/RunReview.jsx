import CodePanel from '../CodePanel';
import NavButton from '../NavButton';
import BenchmarkCharts from '../BenchmarkCharts';
import { rankCandidates } from '../candidate-ranking';
import CodeEditor from '../CodeEditor';
import { useRef, useState } from 'react';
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
  return <div className="table-wrap"><table>
    <caption>Per-shape GPU benchmark</caption>
    <thead><tr>{['Shape', 'Correct', 'Baseline ms', 'Candidate ms', 'Speedup', 'Details'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{results.map((result, index) => <tr key={index}>
      <td>{result.shape?.join(' × ')}</td><td>{result.passed ? 'Passed' : 'Failed'}</td>
      <td>{format(result.baseline?.median_ms)}</td><td>{format(result.candidate?.median_ms)}</td><td><span className={`speedup-pill${result.speedup >= 1.05 ? ' speedup-gain' : ''}`}>{format(result.speedup, 2)}{Number.isFinite(result.speedup) && '×'}</span></td>
      <td>{result.checks?.filter(check => !check.passed).map((check, i) => <p key={i}>{check.input_case}{check.stage && ` / ${check.stage}`}: {check.reason || 'Output differs from the reference.'}</p>)}{result.baseline?.input_reset_included && <span>Input restoration included in both timings.</span>}</td>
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
        <p>{approval ? `Decision recorded by ${approval.reviewer}` : candidate.gate?.passed ? 'Pre-compile gate passed' : 'Resolve the gate findings before GPU evaluation.'}{best && ' , Best verified candidate'}</p>
      </div>
    </div>
    <div className="verdict-actions"><DecisionActions candidate={candidate} busy={busy} review={review} /></div>
  </div>;
}

function CandidateCard({ candidate, evaluation, best, approval, busy, evaluate, review, rank }) {
  const id = candidate.candidate_id;
  const latest = candidate.evaluations?.at(-1);
  const failedCase = latest?.results?.flatMap(result => result.checks ?? []).find(check => !check.passed && check.reason);
  const reason = (latest?.reason || (failedCase && `${failedCase.stage || failedCase.input_case}: ${failedCase.reason}`))?.replace(/\x1b\[[0-9;]*m/g, '');
  const diagnostic = reason?.split('\n').reverse().find(line => /^\s*\w+(Error|Exception):/.test(line));
  const passed = candidate.gate?.passed;
  const intro = <div className="candidate-intro">{candidate.strategy_note && <p>{candidate.strategy_note}</p>}</div>;
  const evidence = <div className="candidate-evidence">
    <span className={passed ? 'gate-pass' : 'gate-fail'}>{passed ? 'Pre-compile gate passed' : 'Pre-compile gate rejected'}</span>
    {candidate.gate?.reasons?.map((reason, i) => <p className="gate-fail" key={i}>{reason}</p>)}
    <p>{latest ? 'Latest evaluation: ' + latest.status.replaceAll('_', ' ') : passed ? 'Awaiting GPU evaluation.' : 'Excluded from GPU evaluation by the pre-compile gate.'}</p>
    {reason && <p className="gate-fail">{diagnostic?.trim() || reason.split('\n')[0].slice(0, 230)}</p>}
    {evaluation && !!latest?.results?.length && <Benchmarks results={latest.results} />}
    {evaluation && <section><h3>Candidate code &amp; evidence</h3><CodeEditor value={candidate.code} readOnly label={`Source for ${id}`} /><CodePanel>{pretty(latest ?? {})}</CodePanel></section>}
    <button type="button" aria-label={`Evaluate on GPU: ${id}`} disabled={busy || !passed} onClick={() => evaluate(candidate)}>Evaluate on GPU</button>
  </div>;
  const ranking = candidate.sys1 && latest?.status === 'passed' ? candidate.sys1 : null;
  return <article className="candidate" data-candidate-id={id}>
    {rank && <div className="candidate-evidence" aria-label={`Candidate rank ${rank}`}>
      <strong>Rank #{rank} · {ranking?.model === 'agnes-sys1-1.0' ? 'Sys1' : 'Measured speedup'}</strong>
      <p>{id} · Round {candidate.round_index + 1}</p>
      {ranking && <><p>Ranking score: {format(ranking.rank_score, 2)} · Risk score: {format(ranking.risk_score, 2)}</p><p>{ranking.reason}</p></>}
      <p>Ranking is advisory. Approval requires a separate human decision.</p>
    </div>}
    {evaluation ? <>
      <VerdictBanner candidate={candidate} approval={approval} best={best} busy={busy} review={review} />
      {intro}
      {(reason || candidate.gate?.reasons?.length > 0) && <div className="evaluation-diagnostics">
        {candidate.gate?.reasons?.map((reason, i) => <p key={i}>{reason}</p>)}
        {reason && <p>{diagnostic?.trim() || reason.split('\n')[0].slice(0, 230)}</p>}
      </div>}
      {!!latest?.results?.length && <Benchmarks results={latest.results} />}
      {approval?.note && <p className="recorded-review-note">Review note: {approval.note}</p>}
      {!canApprove(candidate) && <p className="approval-requirement">Approval requires a passed GPU evaluation and median speedup above 1×.</p>}
      <div className="evaluation-footer">
        <section><h3>Candidate code &amp; evidence</h3><CodeEditor value={candidate.code} readOnly label={`Source for ${id}`} /><CodePanel>{pretty(latest ?? {})}</CodePanel></section>
        <button type="button" aria-label={`Evaluate on GPU: ${id}`} disabled={busy || !passed} onClick={() => evaluate(candidate)}>Evaluate on GPU</button>
      </div>
    </> : <>{intro}<CodeEditor value={candidate.code} readOnly label={`Source for ${id}`} height={320} />{evidence}</>}
  </article>;
}

export default function RunReview({ initial, evaluation = false }) {
  const [updated, setRun] = useState();
  const [review, setReview] = useState();
  const [reviewError, setReviewError] = useState('');
  const dialog = useRef(null);
  const form = useRef(null);
  const action = useAction();
  const run = updated ?? initial.run;
  const path = runPath(run?.run_id ?? initial.runId);
  const refresh = async () => setRun(await api(path));
  const evaluateOne = candidate => api(path + '/candidates/' + encodeURIComponent(candidate.candidate_id) + '/evaluate', {});
  const candidates = run?.candidates ?? [];
  const round = Math.max(-1, ...candidates.map(candidate => candidate.round_index)) + 1;
  const exhausted = run && round >= run.spec.iteration_budget;
  const ready = initial.readiness?.checks?.harness_generation?.configured;
  const eligible = candidates.filter(candidate => candidate.gate?.passed && !candidate.evaluations?.length);
  const best = candidates.filter(canApprove).sort((a, b) => medianSpeedup(b) - medianSpeedup(a))[0];
  const ranked = rankCandidates(candidates);
  const ranks = new Map(ranked.filter(candidate => candidate.gate?.passed && medianSpeedup(candidate) !== null)
    .map((candidate, index) => [candidate.candidate_id, index + 1]));
  const groups = Map.groupBy([...candidates].sort((a, b) => a.round_index - b.round_index), candidate => candidate.round_index);
  const error = action.error || (initial.error && !updated);
  const message = action.message || (!updated && initial.error) || (!initial.loading && !initial.runId && 'Choose a run from My runs to continue.');
  function evaluate(candidate) {
    action.perform('Evaluating on GPU. Keep this page open.', async () => {
      try { await evaluateOne(candidate); } catch (error) { await refresh(); throw error; }
      await refresh();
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
    <main id="main">
      <div className="heading"><div><h1>{evaluation ? 'Evaluation & benchmarks' : 'Candidates & review'}</h1>
        </div></div>
      <p id="status" role="status" className={error ? 'error' : undefined}>{message}</p>
      <section id="workspace">
        <div className="section-heading"><p id="run-summary">{run ? `${run.spec.operator_id} , ${run.run_id} , ${run.status.replaceAll('_', ' ')}` : initial.loading ? 'Loading run…' : ''}</p>
          <button id="refresh-run" disabled={!initial.runId || initial.loading || action.busy} onClick={() => action.perform('Refreshing run…', refresh)}>Refresh run</button></div>
        {run && <div id="run-content">
          <CodeEditor value={run.spec.reference_code} readOnly label="PyTorch baseline source" metadata={`${run.spec.dtype.toUpperCase()} · ${run.spec.shapes.map(item => item.shape.join(' × ')).join(', ')}`} />
          {evaluation ? <>
            <div className="section-heading"><h2>GPU comparison</h2><button id="evaluate-all" disabled={action.busy || !eligible.length} onClick={evaluateAll}>Evaluate eligible candidates</button></div>
            <p id="recommendation">{best ? `Best verified candidate so far: ${best.candidate_id} , ${medianSpeedup(best).toFixed(2)}× median speedup.` : 'No verified candidate has exceeded the baseline yet.'}</p>
            <BenchmarkCharts candidates={candidates} />
          </> : <>
            <div className="generation"><div><h3>Generate with Agnes 3.0 Flash</h3>
              <p>{exhausted ? 'The iteration budget is used. You can still evaluate recorded candidates.' : `Generate three distinct candidates for round ${round + 1} of ${run.spec.iteration_budget}.`}</p>
              {!ready && <p id="generation-connection" className="unavailable" role="status">Model generation is unavailable. You can submit a candidate manually.</p>}
            </div><button id="generate-candidates" className="primary" disabled={action.busy || !ready || exhausted} onClick={generate}>Generate 3 candidates</button></div>
            <h2>Triton candidates</h2><p id="candidate-count">{candidates.length} {candidates.length === 1 ? 'candidate' : 'candidates'} across all rounds</p>
          </>}
          <div id="candidates" className="candidate-list">
            {evaluation ? ranked.map(candidate => <CandidateCard key={candidate.candidate_id} candidate={candidate}
              evaluation best={candidate === best} rank={ranks.get(candidate.candidate_id)}
              approval={run.approvals.findLast(item => item.candidate_id === candidate.candidate_id)}
              busy={action.busy} evaluate={evaluate} review={openReview} />) : Array.from(groups, ([index, group]) => <Round key={index} index={index} group={group} run={run} best={best}
              evaluation={evaluation} busy={action.busy} evaluate={evaluate} review={openReview} ranks={ranks} />)}
            {!candidates.length && <p className="empty">No candidates yet. Generate candidates to start the comparison.</p>}
          </div>
          {!evaluation && <>
            <section className="flow-card"><h3>Submit a candidate manually</h3>
              <form id="candidate-form" onSubmit={submitCandidate}>
                <div className="code-label">Candidate Python / Triton code</div><CodeEditor name="code" label="Candidate Python / Triton code" required />
                <label>Strategy note<input name="strategy_note" maxLength={2000} /></label>
                <label>Round index<input name="round_index" type="number" min={0} max={49} required defaultValue={0} /></label>
                <button disabled={action.busy}>Submit candidate</button>
              </form>
            </section>
            <div className="next-step"><NavButton id="evaluation-link" className="flow-primary" href={runUrl('evaluation', run.run_id)}>Evaluation &amp; benchmarks </NavButton></div>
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

function Round({ index, group, run, best, ranks, ...props }) {
  return <><h3 className="candidate-round">Round {index + 1}</h3><div className="round-candidates">
    {rankCandidates(group).map(candidate => <CandidateCard key={candidate.candidate_id} candidate={candidate} best={candidate === best} rank={ranks.get(candidate.candidate_id)}
      approval={run.approvals.findLast(item => item.candidate_id === candidate.candidate_id)} {...props} />)}
  </div></>;
}
