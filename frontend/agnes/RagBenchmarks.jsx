import React, { useEffect, useState } from 'react';

const steps = ['Baseline', 'Observe', 'Bottlenecks', 'Strategy', 'Candidate'];
const metrics = ['exact_match', 'string_presence', 'faithfulness', 'context_precision', 'context_recall', 'factual_correctness'];
const id = value => encodeURIComponent(value);
const compactId = value => value ? `${value.slice(0, 8)}…` : '—';
const number = value => value == null ? '—' : Number(value).toFixed(3);
const status = value => (value || 'Not started').replaceAll('_', ' ');

function Empty({ children }) { return <p className="rag-empty">{children}</p>; }
function Record({ children }) { return <article className="rag-record">{children}</article>; }

export default function RagBenchmarks({ snapshot, request, refresh, run, busy, notify, onOpenTraces, focus = {} }) {
  const agents = snapshot.agents.filter(row => row.kind === 'rag');
  const datasets = snapshot.datasets || [];
  const [agentId, setAgentId] = useState(focus.agentId || '');
  const [datasetId, setDatasetId] = useState('');
  const [evaluationId, setEvaluationId] = useState('');
  const [analysisId, setAnalysisId] = useState('');
  const [planId, setPlanId] = useState('');
  const [candidateId, setCandidateId] = useState('');
  const [stage, setStage] = useState(focus.stage || 0);
  const [selectedMetrics, setSelectedMetrics] = useState(['faithfulness']);
  const [traceSource, setTraceSource] = useState('langfuse_mcp');
  const [report, setReport] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [evidence, setEvidence] = useState(null);
  const [reviewer, setReviewer] = useState('');
  const [comment, setComment] = useState('');
  const [newAgent, setNewAgent] = useState('');
  const [adapterKey, setAdapterKey] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('Answer using retrieved evidence.');
  const [topK, setTopK] = useState(5);
  const [datasetName, setDatasetName] = useState('');
  const [casesText, setCasesText] = useState('[{"question":"","reference":""}]');
  const agent = agents.find(row => row.id === agentId) || agents[0];
  const dataset = datasets.find(row => row.id === datasetId) || datasets[0];
  const baselines = (snapshot.baseline_evaluations || []).filter(row => row.agent_id === agent?.id).sort((a,b) => a.created_at.localeCompare(b.created_at));
  const baseline = baselines.find(row => row.id === evaluationId) || baselines.at(-1);
  const analyses = (snapshot.bottlenecks || []).filter(row => row.evaluation_id === baseline?.id);
  const analysis = analyses.find(row => row.id === analysisId) || analyses.at(-1);
  const plans = (snapshot.strategies || []).filter(row => row.analysis_id === analysis?.id);
  const plan = plans.find(row => row.id === planId) || plans.at(-1);
  const candidates = (snapshot.candidates || []).filter(row => row.plan_id === plan?.id);
  const candidate = candidates.find(row => row.id === candidateId) || candidates.at(-1);
  const traces = (snapshot.traces || []).filter(row => row.evaluation_id === baseline?.id);
  const runs = (snapshot.agent_runs || []).filter(row => row.evaluation_id === baseline?.id);
  const currentVersion = (snapshot.versions || []).find(row => row.id === agent?.active_version);
  const candidateVersion = (snapshot.versions || []).find(row => row.id === candidate?.config_version_id);
  const latestComparison = comparison?.candidate_id === candidate?.id ? comparison : (snapshot.comparisons || []).find(row => row.id === candidate?.comparison_id);
  const candidateEvaluation = (snapshot.candidate_evaluations || []).find(row => row.id === latestComparison?.candidate_evaluation_id);
  const candidateTraces = (snapshot.traces || []).filter(row => row.evaluation_id === candidateEvaluation?.id);
  const candidateRuns = (snapshot.agent_runs || []).filter(row => row.evaluation_id === candidateEvaluation?.id);
  const canAnalyze = baseline && ['completed','completed_with_errors','failed'].includes(baseline.status);

  const perform = (action, message) => run(async () => {
    await action();
    await refresh();
    if (message) notify(message);
  });
  useEffect(() => {
    if (!baseline?.id) { setReport(null); return; }
    let active = true;
    setReport(null);
    request(`/evaluations/${id(baseline.id)}`).then(value => { if (active) setReport(value); }).catch(() => {});
    return () => { active = false; };
  }, [baseline?.id]);
  useEffect(() => {
    if (!candidate?.comparison_id) { setComparison(null); return; }
    let active = true;
    request(`/comparisons/${id(candidate.comparison_id)}`).then(value => { if (active) setComparison(value); }).catch(() => {});
    return () => { active = false; };
  }, [candidate?.comparison_id]);
  const resetAgent = value => { setAgentId(value); setEvaluationId(''); setAnalysisId(''); setPlanId(''); setCandidateId(''); setReport(null); setComparison(null); setEvidence(null); setStage(0); };
  const resetBaseline = value => { setEvaluationId(value); setAnalysisId(''); setPlanId(''); setCandidateId(''); setReport(null); setComparison(null); setEvidence(null); };
  const stageReady = [true, !!baseline, !!baseline, !!analysis, !!plan];

  return <div className="rag-flow">
    <div className="rag-context">
      <div><span className="rag-eyebrow">AGENT WORKFLOW</span><h2>One agent, measured improvement</h2><p>Benchmark the active agent, inspect its execution traces, identify bottlenecks, then test an isolated candidate before review.</p></div>
      <label>Working agent<select aria-label="Working RAG agent" value={agent?.id || ''} onChange={event => resetAgent(event.target.value)}><option value="" disabled>Select an agent</option>{agents.map(row => <option key={row.id} value={row.id}>{row.id}</option>)}</select></label>
    </div>
    {agent && <div className="rag-summary" aria-label="Selected agent lineage"><div><span>Active agent</span><strong>{agent.id}</strong></div><div><span>Active version</span><strong title={agent.active_version}>{compactId(agent.active_version)}</strong></div><div><span>Baseline</span><strong>{baseline ? status(baseline.status) : 'Not run'}</strong></div><div><span>Candidate version</span><strong title={candidate?.config_version_id}>{candidate ? compactId(candidate.config_version_id) : 'Not created'}</strong></div></div>}
    <nav className="rag-steps" aria-label="RAG workflow steps">{steps.map((label, index) => <button key={label} type="button" className={stage === index ? 'rag-step selected' : 'rag-step'} aria-current={stage === index ? 'step' : undefined} disabled={!stageReady[index]} onClick={() => setStage(index)}><span>{index + 1}</span>{label}</button>)}</nav>

    {stage === 0 && <>
      <section className="panel"><div className="rag-section-head"><div><span className="rag-eyebrow">01 / BASELINE</span><h2>Run the given agent</h2><p>Select the active agent and an immutable benchmark dataset. The candidate will use this same agent and dataset.</p></div></div>
        <div className="rag-fields"><label>Benchmark dataset<select value={dataset?.id || ''} onChange={event => setDatasetId(event.target.value)}><option value="" disabled>Select a dataset</option>{datasets.map(row => <option key={row.id} value={row.id}>{row.name} · {row.cases?.length ?? 0} cases</option>)}</select></label><div><span>Active configuration</span><strong>{currentVersion?.config?.system_prompt || 'No agent selected'}</strong><small>Top K: {currentVersion?.config?.top_k ?? '—'}</small></div></div>
        <fieldset className="rag-metrics"><legend>Quality metrics</legend>{metrics.map(metric => <label key={metric}><input type="checkbox" checked={selectedMetrics.includes(metric)} onChange={() => setSelectedMetrics(current => current.includes(metric) ? current.filter(item => item !== metric) : [...current, metric])}/>{metric}</label>)}</fieldset>
        <p>Metrics other than faithfulness require a reference answer for every case.</p>
        <button className="primary" disabled={busy || !agent || !dataset || !selectedMetrics.length} onClick={() => perform(async () => { const result = await request(`/rag/agents/${id(agent.id)}/baseline`, 'POST', {dataset_id:dataset.id,metrics:selectedMetrics}); resetBaseline(result.id); setReport(result); setStage(1); }, 'Baseline finished. Review its traces next.')}>Run baseline on {agent?.id || 'agent'}</button>
      </section>
      {baselines.length > 0 && <section className="panel"><h2>Open a baseline</h2><div className="rag-list">{baselines.slice().reverse().map(row => <button key={row.id} className="rag-list-row" onClick={() => { resetBaseline(row.id); setStage(1); }}><span><strong title={row.id}>{compactId(row.id)}</strong><small>{datasets.find(item => item.id === row.dataset_id)?.name || compactId(row.dataset_id)}</small></span><span>{status(row.status)}</span><span>{new Date(row.created_at).toLocaleString()}</span></button>)}</div></section>}
      <section className="panel"><details><summary>Register an agent or create a dataset</summary><p>The server operator configures endpoint credentials. Registration uses its adapter key.</p><div className="rag-fields"><label>Agent ID<input value={newAgent} onChange={event => setNewAgent(event.target.value)}/></label><label>Adapter key<input value={adapterKey} onChange={event => setAdapterKey(event.target.value)}/></label><label>System prompt<input value={systemPrompt} onChange={event => setSystemPrompt(event.target.value)}/></label><label>Top K<input type="number" min="1" max="100" value={topK} onChange={event => setTopK(Number(event.target.value))}/></label></div><button disabled={busy || !newAgent.trim() || !adapterKey.trim() || !systemPrompt.trim() || topK < 1 || topK > 100} onClick={() => perform(async () => { await request('/rag/agents','POST',{agent_id:newAgent.trim(),adapter_key:adapterKey.trim(),config:{system_prompt:systemPrompt.trim(),top_k:topK,filters:{}}}); resetAgent(newAgent.trim()); setNewAgent(''); }, 'Agent registered.')}>Register agent</button><div className="rag-fields"><label>Dataset name<input value={datasetName} onChange={event => setDatasetName(event.target.value)}/></label><label>Cases JSON<textarea rows="5" value={casesText} onChange={event => setCasesText(event.target.value)}/></label></div><button disabled={busy || !datasetName.trim()} onClick={() => perform(async () => { let cases; try { cases = JSON.parse(casesText); } catch { throw Error('Cases must be valid JSON.'); } if (!Array.isArray(cases) || !cases.length) throw Error('Provide at least one case.'); const result = await request('/datasets','POST',{name:datasetName.trim(),cases}); setDatasetId(result.id); setDatasetName(''); }, 'Dataset created.')}>Create dataset</button></details></section>
    </>}

    {stage === 1 && <section className="panel"><div className="rag-section-head"><div><span className="rag-eyebrow">02 / OBSERVE</span><h2>Observability and tracing</h2><p>Every baseline case creates a run and trace tied to the selected agent, configuration version, and dataset.</p></div><button disabled={busy || !baseline} onClick={() => perform(async () => setReport(await request(`/evaluations/${id(baseline.id)}`)))}>Refresh report</button></div>
      {baseline ? <><div className="rag-fields"><label>Baseline<select value={baseline.id} onChange={event => resetBaseline(event.target.value)}>{baselines.map(row => <option key={row.id} value={row.id}>{row.id} · {status(row.status)}</option>)}</select></label><div><span>Execution success</span><strong>{report?.summary ? `${number(report.summary.execution_success_rate * 100)}%` : '—'}</strong></div><div><span>Mean latency</span><strong>{report?.summary ? `${number(report.summary.avg_latency)} s` : '—'}</strong></div><div><span>Scored cases</span><strong>{report?.summary ? `${report.summary.completed}/${report.summary.case_count}` : '—'}</strong></div></div>
        <div className="rag-grid"><Record><h3>Quality scores</h3><table><thead><tr><th>Metric</th><th>Mean</th><th>Scored</th></tr></thead><tbody>{Object.entries(report?.summary?.metrics || {}).map(([name,value]) => <tr key={name}><td>{name}</td><td>{number(value.mean)}</td><td>{value.scored_cases}/{value.total_cases}</td></tr>)}</tbody></table>{!report && <Empty>Loading evaluation report…</Empty>}</Record><Record><h3>Trace coverage</h3><p>{traces.length} traces and {runs.length} case runs stored for this baseline.</p><p>Agent version: {baseline.config_version_id}</p><p>Dataset: {baseline.dataset_id}</p><button disabled={busy || !traces.length} onClick={() => onOpenTraces(agent.id,baseline.id)}>Open baseline traces</button></Record></div>
        <div className="rag-list">{runs.map(row => <div className="rag-list-row" key={row.id}><span><strong>{row.case_id}</strong><small>{row.trace_id}</small></span><span>{status(row.status)}</span><span>{number(row.latency)} s</span></div>)}</div>
        <div className="rag-next"><span>Next: turn measured traces and quality gaps into bottleneck findings.</span><button className="primary" onClick={() => setStage(2)}>Investigate bottlenecks →</button></div></> : <Empty>Run or open a baseline to see its execution traces.</Empty>}
    </section>}

    {stage === 2 && <section className="panel"><div className="rag-section-head"><div><span className="rag-eyebrow">03 / BOTTLENECK AGENT</span><h2>Detect bottlenecks</h2><p>The bottleneck agent combines baseline scores with trace observations and records its supporting evidence.</p></div></div>
      <div className="rag-fields"><label>Observation source<select value={traceSource} onChange={event => setTraceSource(event.target.value)}><option value="langfuse_mcp">Langfuse MCP</option><option value="local">Local stored traces</option></select></label><div><span>Baseline</span><strong>{baseline?.id}</strong></div></div>
      <button className="primary" disabled={busy || !canAnalyze} onClick={() => perform(async () => { const result = await request(`/evaluations/${id(baseline.id)}/bottlenecks`,'POST',{trace_source:traceSource}); setAnalysisId(result.id); setEvidence(null); }, 'Bottleneck analysis finished.')}>Run bottleneck agent</button>
      {analyses.length > 0 && <><label className="rag-select">Analysis<select value={analysis?.id || ''} onChange={event => {setAnalysisId(event.target.value);setEvidence(null);setPlanId('');setCandidateId('');}}>{analyses.map(row => <option key={row.id} value={row.id}>{row.id} · {status(row.status)}</option>)}</select></label><Record><h3>{analysis?.summary || status(analysis?.status)}</h3><p>Complete traces: {analysis?.coverage?.complete_traces ?? 0}/{analysis?.coverage?.selected_traces ?? 0} selected · {analysis?.coverage?.evidence_records ?? 0} evidence records</p>{(analysis?.findings || []).map(finding => <div className="rag-finding" key={finding.id}><span>{finding.priority} · {finding.category}</span><h4>{finding.title}</h4><p>{finding.description}</p><small>Hypothesis: {finding.hypothesis} · confidence {number(finding.confidence)}</small></div>)}{(analysis?.limitations || []).map((item,index) => <p key={index}>{item}</p>)}<button disabled={busy || !analysis?.trace_evidence_id} onClick={() => perform(async () => setEvidence(await request(`/bottlenecks/${id(analysis.id)}/evidence`)))}>Inspect trace evidence</button>{evidence && <details open><summary>Trace evidence snapshot</summary><pre>{JSON.stringify(evidence,null,2)}</pre></details>}</Record><div className="rag-next"><span>Next: propose changes tied to these findings.</span><button className="primary" disabled={!['completed','completed_with_gaps'].includes(analysis?.status)} onClick={() => setStage(3)}>Open strategy agent →</button></div></>}
    </section>}

    {stage === 3 && <section className="panel"><div className="rag-section-head"><div><span className="rag-eyebrow">04 / STRATEGY AGENT</span><h2>Plan a measurable change</h2><p>Strategies reference bottleneck findings and define acceptance criteria before any candidate is created.</p></div></div>
      <button className="primary" disabled={busy || !['completed','completed_with_gaps'].includes(analysis?.status)} onClick={() => perform(async () => { const result = await request(`/bottlenecks/${id(analysis.id)}/strategies`,'POST',{}); setPlanId(result.id); }, 'Strategy plan generated.')}>Run strategy agent</button>
      {plans.length > 0 && <><label className="rag-select">Plan<select value={plan?.id || ''} onChange={event => {setPlanId(event.target.value);setCandidateId('');}}>{plans.map(row => <option key={row.id} value={row.id}>{row.id} · {status(row.status)}</option>)}</select></label><p>{plan?.summary}</p>{agent?.active_version !== plan?.config_version_id && <p className="rag-fail">The active agent has changed. Run a new baseline before creating a candidate.</p>}{(plan?.strategies || []).map(strategy => <Record key={strategy.id}><span className="rag-eyebrow">{strategy.id} · {strategy.change_scope}</span><h3>{strategy.title}</h3><p>{strategy.rationale}</p><ul>{strategy.actions.map((action,index) => <li key={index}>{action}</li>)}</ul><h4>Acceptance criteria</h4><ul>{strategy.acceptance_criteria.map((item,index) => <li key={index}>{item.metric} {item.operator === 'gte' ? '≥' : '≤'} {item.target}</li>)}</ul><details><summary>Risks and proposed configuration</summary><ul>{strategy.risks.map((risk,index) => <li key={index}>{risk}</li>)}</ul>{strategy.proposed_config && <pre>{JSON.stringify(strategy.proposed_config,null,2)}</pre>}</details><button className="primary" disabled={busy || agent?.active_version !== plan.config_version_id || plan.validation_plan?.reference_dataset_revision_required || plan.status !== 'proposed'} onClick={() => perform(async () => { const result = await request(`/strategies/${id(plan.id)}/candidates`,'POST',{strategy_id:strategy.id}); setCandidateId(result.id); setStage(4); }, 'Isolated candidate created for the same agent.')}>Apply to isolated candidate →</button></Record>)}{(plan?.limitations || []).map((item,index) => <p key={index}>{item}</p>)}</>}
    </section>}

    {stage === 4 && <section className="panel"><div className="rag-section-head"><div><span className="rag-eyebrow">05 / CANDIDATE</span><h2>Evaluate the new agent version</h2><p>The strategy is applied to an isolated candidate version of {agent?.id}. The active version changes only after an eligible comparison and human approval.</p></div></div>
      {candidates.length ? <><label className="rag-select">Candidate<select value={candidate?.id || ''} onChange={event => {setCandidateId(event.target.value);setComparison(null);}}>{candidates.map(row => <option key={row.id} value={row.id}>{row.id} · {status(row.status)}</option>)}</select></label><div className="rag-summary"><div><span>Base version</span><strong title={candidate?.base_version}>{compactId(candidate?.base_version)}</strong></div><div><span>Candidate version</span><strong title={candidate?.config_version_id}>{compactId(candidate?.config_version_id)}</strong></div><div><span>Agent</span><strong>{candidate?.agent_id}</strong></div><div><span>State</span><strong>{status(candidate?.status)}</strong></div></div><Record><h3>Applied strategy</h3><p>{plan?.strategies?.find(row => row.id === candidate?.strategy_id)?.title}</p><details><summary>Configuration diff and candidate details</summary><pre>{candidate?.diff || 'Runtime adapter applied an external change.'}</pre><pre>{JSON.stringify(candidateVersion?.config || {},null,2)}</pre>{candidate?.patch_receipt && <pre>{JSON.stringify(candidate.patch_receipt,null,2)}</pre>}</details><button className="primary" disabled={busy || !['draft','verified'].includes(candidate?.status)} onClick={() => perform(async () => { const result = await request(`/candidates/${id(candidate.id)}/evaluate`,'POST'); setComparison(result); }, 'Candidate evaluation finished.')}>Evaluate against baseline dataset</button></Record>
        {latestComparison && <Record><h3>Baseline versus candidate</h3><p className={latestComparison.eligible ? 'rag-pass' : 'rag-fail'}>{latestComparison.eligible ? 'Eligible for approval' : 'Approval gates did not pass'}</p><div className="rag-gates">{Object.entries(latestComparison.gates || {}).map(([name,passed]) => <span key={name} className={passed ? 'rag-pass' : 'rag-fail'}>{passed ? '✓' : '✕'} {status(name)}</span>)}</div><table><thead><tr><th>Case</th><th>Metric</th><th>Baseline</th><th>Candidate</th><th>Change</th></tr></thead><tbody>{(latestComparison.deltas || []).map((row,index) => <tr key={index}><td>{row.case_id}</td><td>{row.metric}</td><td>{number(row.baseline)}</td><td>{number(row.candidate)}</td><td>{number(row.delta)}</td></tr>)}</tbody></table><h4>Strategy criteria</h4>{(latestComparison.criteria || []).map((row,index) => <p key={index} className={row.passed ? 'rag-pass' : 'rag-fail'}>{row.passed ? '✓' : '✕'} {row.metric} {row.operator === 'gte' ? '≥' : '≤'} {row.target} · measured {number(row.value)}</p>)}<div className="rag-next"><span>{candidateRuns.length} candidate case runs · {candidateTraces.length} traces · {status(candidateEvaluation?.status)}</span><button disabled={!candidateTraces.length} onClick={() => onOpenTraces(agent.id,candidateEvaluation.id)}>Open candidate traces</button></div></Record>}
        {['draft','verified','changes_requested'].includes(candidate?.status) && <Record><h3>Human review</h3>{agent?.active_version !== candidate.base_version && <p className="rag-fail">The active version has changed. This candidate cannot be approved against its old baseline.</p>}<div className="rag-fields"><label>Reviewer<input value={reviewer} onChange={event => setReviewer(event.target.value)}/></label><label>Comment<input value={comment} onChange={event => setComment(event.target.value)}/></label></div><div className="rag-actions">{['reject','request_changes','approve'].map(action => <button key={action} className={action === 'approve' ? 'primary' : undefined} disabled={busy || !reviewer.trim() || (action === 'approve' && (candidate.status !== 'verified' || !latestComparison?.eligible || agent?.active_version !== candidate.base_version))} onClick={() => perform(async () => { await request(`/candidates/${id(candidate.id)}/decide`,'POST',{reviewer:reviewer.trim(),comment,action}); setComparison(null); }, `Decision recorded: ${status(action)}.`)}>{status(action)}</button>)}</div></Record>}</> : <Empty>Select a proposed strategy and create an isolated candidate first.</Empty>}
    </section>}
  </div>;
}
