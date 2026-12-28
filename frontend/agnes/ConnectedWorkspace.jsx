import React, { useEffect, useState } from "react";
import ConfigDiff from "./ConfigDiff";
import AgentDetails from "./AgentDetails";
import SeedComparison, {
  SeedStats,
  DeterministicChecks,
} from "./SeedComparison";
import { selectTraces, scopedClusters, sourceSearch,displayRecord,sortTraces,traceTokens,replayPreferences,workspaceActivity,ragMeasurements } from "./connected-data";
import { agentMetrics } from "./agent-profile";
import { formatMetric } from "./report-data";
import { TimelineChart, FailureChart, StatusChart } from './AnalyticsCharts';
import RagBenchmarks from './RagBenchmarks';

async function request(path, method = "GET", body) {
  const response = await fetch("/layer-b" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(300000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw Error(
      typeof data?.detail === "string"
        ? data.detail
        : Array.isArray(data?.detail)
          ? data.detail.map(item => `${(item.loc || []).join('.')}: ${item.msg}`).join('; ')
        : `Layer B returned ${response.status}.`,
    );
  return data;
}
function Section({ title, children }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
function Json({ value, measured = false }) {
  return <pre>{JSON.stringify(measured ? value : displayRecord(value), null, 2)}</pre>;
}
function Report({ report,modelJudge=false }) {
  if (!report) return <p>No evaluation has been run for this revision.</p>;
  const names = {
    pass_rate: "Pass rate",
    tool_error_rate: "Tool error rate",
    avg_steps: "Average steps",
    avg_cost: "Average cost",
    avg_latency: "Average latency",
  };
  return (
    <>
      {["failing", "sealed_passing"].map((dataset) => (
        <Section
          title={
            dataset === "failing" ? "Failing dataset" : "Sealed passing dataset"
          }
          key={dataset}
        >
          <p>
            {report[dataset].case_count ?? "Not recorded"} cases ,{" "}
            {report[dataset].baseline.per_seed.length} seeds
          </p>
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Baseline</th>
                <th>Patched</th>
                <th>Difference</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(names).map(([key, label]) => {
                const a = report[dataset].baseline.summary[key].mean,
                  b = report[dataset].proposed.summary[key].mean;
                return (
                  <tr key={key}>
                    <td>{label}</td>
                    <td>{key==='avg_cost'?'Not metered':key==='avg_latency'?'Not measured':formatMetric(key,a)}</td>
                    <td>{key==='avg_cost'?'Not metered':key==='avg_latency'?'Not measured':formatMetric(key,b)}</td>
                    <td>{['avg_cost','avg_latency'].includes(key)?'—':formatMetric(key,b-a,true)}</td>
                    <td>{['avg_cost','avg_latency'].includes(key)?'—':a?(((b-a)/a)*100).toFixed(1)+'%':'—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3>Seed results</h3>
          <SeedComparison
            rows={report[dataset].baseline.per_seed.map((r) => ({
              seed: r.seed,
              baseline: r.pass_rate * 100,
              patched:
                report[dataset].proposed.per_seed.find((p) => p.seed === r.seed)
                  .pass_rate * 100,
            }))}
          />
          <SeedStats
            rows={report[dataset].baseline.per_seed.map((r) => ({
              seed: r.seed,
              baseline: r.pass_rate * 100,
              patched:
                report[dataset].proposed.per_seed.find((p) => p.seed === r.seed)
                  .pass_rate * 100,
            }))}
          />
          <table>
            <thead>
              <tr>
                <th>Seed</th>
                <th>Baseline pass rate</th>
                <th>Patched pass rate</th>
              </tr>
            </thead>
            <tbody>
              {report[dataset].baseline.per_seed.map((r, i) => (
                <tr key={r.seed}>
                  <td>{r.seed}</td>
                  <td>{(r.pass_rate * 100).toFixed(1)}%</td>
                  <td>
                    {(
                      report[dataset].proposed.per_seed[i].pass_rate * 100
                    ).toFixed(1)}
                    %
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Baseline mean{" "}
            {(report[dataset].baseline.summary.pass_rate.mean * 100).toFixed(1)}
            % , std{" "}
            {(report[dataset].baseline.summary.pass_rate.stddev * 100).toFixed(
              1,
            )}{" "}
            pp
            <br />
            Patched mean{" "}
            {(report[dataset].proposed.summary.pass_rate.mean * 100).toFixed(1)}
            % , std{" "}
            {(report[dataset].proposed.summary.pass_rate.stddev * 100).toFixed(
              1,
            )}{" "}
            pp
          </p>
          <h3>Deterministic checks</h3>
          <DeterministicChecks dataset={report[dataset]} />
          <p>
            Each value is the passing fraction for its seed. Results remain
            separate from judge scores.
          </p>
          {report[dataset].proposed.per_seed.map((r) => (
            <details key={r.seed}>
              <summary>Seed {r.seed}</summary>
              <Json
                value={{
                  baseline: report[dataset].baseline.per_seed.find(
                    (b) => b.seed === r.seed,
                  ).checks,
                  patched: r.checks,
                }}
              />
            </details>
          ))}
        </Section>
      ))}
      <Section title="Secondary LLM judge">
        <Json value={modelJudge?report.judge||{status:"Not requested"}:{status:"No model judge scores recorded"}} />
      </Section>
      <Section title="Acceptance gates">
        {report.gates &&
          Object.entries({
            failing_improvement: "Failing dataset improves",
            sealed_no_regression: "No per-case sealed regression",
            deterministic: "Deterministic checks reported",
            redaction: "Redaction checks passed",
          }).map(([key, label]) => (
            <p key={key}>
              {report.gates[key] ? "✓" : "✕"} {label}
            </p>
          ))}
        <p>Eligible: {report.eligible ? "Yes" : "No — approval is blocked"}</p>
        <p>
          Deterministic results:{" "}
          {report.deterministic_reported ? "Reported" : "Missing"} , Redaction:{" "}
          {report.redaction_passed ? "Passed" : "Failed"}
        </p>
      </Section>
    </>
  );
}
export default function ConnectedWorkspace({ page, go }) {
  const preferenceKey='layer-b-replay-preferences';
  const [initialPreferences] = useState(()=>{try{return replayPreferences(JSON.parse(localStorage.getItem(preferenceKey)) || {seeds:'101,202,303'})}catch{return {seeds:'101,202,303',judge:false}}});
  const [snapshot, setSnapshot] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [clusterId, setClusterId] = useState(""),
    [diagnosis, setDiagnosis] = useState(null),
    [patch, setPatch] = useState(null),
    [draft, setDraft] = useState("");
  const [traceId, setTraceId] = useState(""),
    [traceEvaluation, setTraceEvaluation] = useState('all'),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("all"),
    [agent, setAgent] = useState("all"),
    [range, setRange] = useState("all");
  const [errorType,setErrorType]=useState('all'), [traceSort,setTraceSort]=useState({key:'timestamp',direction:'desc'}), [refreshedAt,setRefreshedAt]=useState(null);
  const [seeds, setSeeds] = useState(initialPreferences.seeds),
    [judge, setJudge] = useState(initialPreferences.judge),
    [reviewer, setReviewer] = useState(""),
    [comment, setComment] = useState(""),
    [archive, setArchive] = useState("");
  const [archivedReport, setArchivedReport] = useState(null);
  const [ragFocus, setRagFocus] = useState({agentId:'',stage:0});
  const [fromVersion, setFromVersion] = useState(""),
    [toVersion, setToVersion] = useState(""),
    [limit, setLimit] = useState(50);
  async function refresh() {
    const data = await request("/workspace");
    setSnapshot(data);
    setRefreshedAt(new Date().toISOString());
    return data;
  }
  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    request("/workspace")
      .then((data) => {
        if (active) {setSnapshot(data);setRefreshedAt(new Date().toISOString())}
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  async function inspect(id) {
    const data = await request("/patches/" + encodeURIComponent(id));
    setPatch(data);
    setArchive("");
    setArchivedReport(null);
    setDraft(JSON.stringify(data.modified, null, 2));

    return data;
  }

  const linked = (source, relation) =>
    snapshot?.links.find((l) => l.source === source && l.relation === relation)
      ?.target;
  const emptySnapshot = { traces: [], clusters: [] };
  const scopedRows = selectTraces(snapshot || emptySnapshot, { agent, range });
  const rows = sortTraces(selectTraces(snapshot || emptySnapshot, {
    agent,
    range,
    status,
    query,
    errorType,
  }).filter(row => traceEvaluation === 'all' || row.evaluation_id === traceEvaluation),traceSort.key,traceSort.direction);
  const traceEvaluations = [...(snapshot?.baseline_evaluations || []), ...(snapshot?.candidate_evaluations || [])]
    .filter(row => agent === 'all' || row.agent_id === agent);
  const errorTypes=[...new Set(scopedRows.flatMap(t=>(t.steps || []).map(s=>s.error).filter(Boolean)))].sort();
  const activity=snapshot?workspaceActivity(snapshot,agent,range):[];
  const ragAnalyses=(snapshot?.bottlenecks || []).filter(row =>
    (agent === 'all' || row.agent_id === agent) &&
    (range === 'all' || Date.parse(row.created_at) >= Date.now() - Number(range) * 86400000) &&
    (row.findings || []).length);
  function openRag(agentId, stage) {setRagFocus({agentId,stage});go('RAG Benchmarks')}
  const currentClusters = scopedClusters(snapshot || emptySnapshot, scopedRows).sort((a,b)=>b.frequency-a.frequency||a.error_type.localeCompare(b.error_type));
  const metrics = agentMetrics(scopedRows);
  const ragStats = ragMeasurements(snapshot || emptySnapshot, scopedRows);
  const results = snapshot ? sourceSearch(snapshot, query) : [];
  const cluster = currentClusters.find((c) => c.id === clusterId);
  const selectedTrace =
    rows.find((t) => t.id === traceId) || rows[0];
  const selectedRun = selectedTrace && ragStats.byTrace.get(selectedTrace.id);
  function sortBy(key){setTraceSort(old=>({key,direction:old.key===key&&old.direction==='asc'?'desc':'asc'}))}
  function sortHeading(key,label){return <th aria-sort={traceSort.key===key?(traceSort.direction==='asc'?'ascending':'descending'):'none'}><button className="sort-heading" onClick={()=>sortBy(key)}>{label}{traceSort.key===key?<small>{traceSort.direction==='asc'?'Ascending':'Descending'}</small>:null}</button></th>}
  const pendingEdit =
    patch && draft !== JSON.stringify(patch.modified, null, 2);
  async function decide(action) {
    if (archive && archive !== patch.evaluation_id)
      throw Error("Historical reports cannot approve the current patch.");
    if (!reviewer.trim()) throw Error("Enter a reviewer name.");
    if (
      !confirm(
        action === "approve"
          ? "Approve this exact revision? A configuration version, scores, and Playbook entry will be stored. If Langfuse is configured, the version and scores will be sent there."
          : action === "reject"
            ? "Record rejection of this patch? No configuration version will be created."
            : "Request changes with this reviewer comment? No configuration version will be created.",
      )
    )
      return;
    const result = await request("/patches/" + patch.id + "/decide", "POST", {
      reviewer,
      comment,
      action,
    });
    await refresh();
    await inspect(patch.id);
    setNotice(
      result.version_id
        ? "Version created: " +
            result.version_id +
            " , check Version History for write-back status."
        : "Decision recorded: " + action,
    );
    go(action === "approve" ? "Version History" : "Optimization Workspace");
  }
  if (!snapshot)
    return (
      <Section
        title={error ? "Layer B is unavailable" : "Loading Layer B workspace…"}
      >
        {error && (
          <>
            <p role="alert">{error}</p>
            <p>
              Start the connected app with the Layer B environment:{" "}
              <code>
                python -m uvicorn layer_B.web:app --host 127.0.0.1 --port 4175
              </code>
              , then open <code>http://127.0.0.1:4175/agnes/</code> or retry this page.
            </p>
            <button disabled={busy} onClick={() => run(refresh)}>
              Retry connection
            </button>
          </>
        )}
      </Section>
    );
  return (
    <div aria-busy={busy}>
      {page !== "RAG Benchmarks" && <div className="notice">
        Connected Layer B , {snapshot.health.intelligence} , Langfuse:{" "}
        {snapshot.health.langfuse}. RAG benchmarks report measured execution
        latency; demonstration replay uses synthetic seeded timing. Model calls
        depend on server configuration.
      </div>}
      {page !== "RAG Benchmarks" && !snapshot.agents.length && (
        <Section title="Initialize a demonstration">
          <p>Create synthetic support-agent executions in the local workspace to explore diagnosis and replay.</p>
          <button disabled={busy} onClick={() => run(async () => {
            await request("/demo/observe", "POST");
            await refresh();
            setNotice("Synthetic executions added to the workspace.");
          })}>Create demo executions</button>
        </Section>
      )}
      {page !== "RAG Benchmarks" && <div className="toolbar">
        <input
          aria-label="Search connected records"
          placeholder="Search traces or record IDs…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Connected agent"
          value={agent}
          onChange={(e) => {setAgent(e.target.value);setTraceEvaluation('all')}}
        >
          <option value="all">All agents</option>
          {snapshot.agents.map((a) => (
            <option key={a.id}>{a.id}</option>
          ))}
        </select>
        <select
          aria-label="Connected date range"
          value={range}
          onChange={(e) => setRange(e.target.value)}
        >
          <option value="all">All time</option>
          <option value="1">24 hours</option>
          <option value="7">7 days</option>
          <option value="30">30 days</option>
        </select>
        <button disabled={busy} onClick={() => run(refresh)}>
          Refresh stored data
        </button>
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              await request("/traces/sync", "POST");
              await refresh();
              setNotice(
                "Trace synchronization requested. Check integration status for provider availability.",
              );
            })
          }
        >
          Sync traces
        </button>
      </div>}
      {page !== "RAG Benchmarks" && <p className="refresh-meta">Snapshot refreshed: {refreshedAt?new Date(refreshedAt).toLocaleString():'Not yet refreshed'}. Remote synchronization is explicit.</p>}
      {page !== "RAG Benchmarks" && query && (
        <Section title="Search results">
          {results.length ? (
            results.map(({ kind, page, record, label }) => (
              <button
                key={kind + record.id}
                className="activity"
                onClick={() =>
                  run(async () => {
                    if (kind === "traces") {setTraceId(record.id);setTraceEvaluation('all');setAgent(record.agent_id);setRange('all');setStatus('all');setErrorType('all')}
                    if (kind === "agents") setAgent(record.id);
                    if (kind === "clusters") {
                      setClusterId(record.id);
                      setAgent(record.agent_id);
                      setRange("all");
                      setDiagnosis(null);
                    }
                    if (kind === "patches") await inspect(record.id);
                    if (kind === "evaluations") {
                      await inspect(record.patch_id);
                      setArchivedReport(
                        await request("/evaluations/" + record.id),
                      );
                      setArchive(record.id);
                    }
                    if (kind === "versions") setToVersion(record.id);
                    if (page === 'RAG Benchmarks') {
                      const related = kind === 'comparisons' ? snapshot.candidates.find(row => row.id === record.candidate_id) : record;
                      const stage = {baseline_evaluations:1,bottlenecks:2,strategies:3,candidates:4,comparisons:4}[kind];
                      setQuery('');
                      openRag(related?.agent_id,stage);
                      return;
                    }
                    setQuery("");
                    go(page);
                  })
                }
              >
                {label} , {page}
              </button>
            ))
          ) : (
            <p>No matching records.</p>
          )}
        </Section>
      )}
      {busy && (
        <div role="status" className="notice">
          Working…
        </div>
      )}
      {error && (
        <div role="alert" className="notice">
          {error}
          <button onClick={() => setError("")}>Dismiss</button>
        </div>
      )}
      {notice && (
        <div role="status" className="notice">
          {notice}
          <button onClick={() => setNotice("")}>Dismiss</button>
        </div>
      )}
      {page === "RAG Benchmarks" && <RagBenchmarks snapshot={snapshot} request={request} refresh={refresh} run={run} busy={busy} notify={setNotice} focus={ragFocus} onOpenTraces={(agentId,evaluationId) => {setAgent(agentId);setTraceEvaluation(evaluationId);setRange('all');setStatus('all');setErrorType('all');setQuery('');go('Trace Explorer')}}/>}
      {page === "Overview" && (
        <>
          <div className="kpis">
            {[
              ["Total traces", metrics.total],
              ["Failed traces", metrics.failed],
              ["Success rate", metrics.successRate.toFixed(1) + "%"],
              ["RAG average latency", ragStats.averageLatency == null ? "Not measured" : ragStats.averageLatency.toFixed(3) + " s"],
              [
                "RAG known cost",
                ragStats.knownCost == null ? "Not metered" : "$" + ragStats.knownCost.toFixed(4) + ` (${ragStats.meteredCases}/${ragStats.runs} runs)`,
              ],
              ["Failure clusters", currentClusters.length],
            ].map(([title, value], i) => (
              <button
                className="kpi"
                key={title}
                onClick={() => {
                  setStatus(i === 1 ? "failed" : "all");
                  setTraceEvaluation('all');
                  setErrorType('all');setQuery('');
                  go(i === 5 ? "Failure Analysis" : "Trace Explorer");
                }}
              >
                <span>{title}</span>
                <strong className={typeof value==='string'&&value.startsWith('Not ')?'metric-unavailable':undefined}>{value}</strong>
              </button>
            ))}
          </div>
          <div className="analytics-grid">
            <TimelineChart traces={scopedRows}/>
            <FailureChart clusters={currentClusters} onSelect={row=>{setClusterId(row.id);go('Failure Analysis')}}/>
          </div>
          <Section title="Optimization opportunities">
            <p>
              Evidence comes from persisted Layer B records. Empty workspaces
              can receive traces through the API or configured Langfuse
              synchronization.
            </p>
            {currentClusters.map((c) => (
              <button
                className="activity"
                key={c.id}
                onClick={() => {
                  setClusterId(c.id);
                  go("Failure Analysis");
                }}
              >
                {c.error_type} , {c.frequency} failures , {c.step}
              </button>
            ))}
            {ragAnalyses.flatMap(analysis => (analysis.findings || []).map(finding => (
              <button className="activity" key={analysis.id + finding.id} onClick={() => openRag(analysis.agent_id,2)}>
                {finding.priority} · {finding.title} · {analysis.agent_id}
              </button>
            )))}
          </Section>
          <Section title="Recent platform activity">
            {!activity.length&&<p>No recorded activity in the selected agent and date range.</p>}
            {activity.map(event=><button key={event.kind+event.id} className="activity activity-event" onClick={()=>run(async()=>{
              setAgent(event.agent_id || 'all');setQuery('');
              if(event.clusterId){setClusterId(event.clusterId);setDiagnosis(event.kind==='diagnosis'?{...event.record,clusterId:event.clusterId}:null)}
              if(event.patchId)await inspect(event.patchId);
              if(event.kind==='evaluation'){setArchivedReport(await request('/evaluations/'+event.id));setArchive(event.id)}
              if(event.versionId)setToVersion(event.versionId);
              if(event.ragStage != null) openRag(event.agent_id,event.ragStage);
              else go(event.page);
            })}><span>{event.label}<small>{event.agent_id} / {event.id}</small></span><time dateTime={event.timestamp}>{new Date(event.timestamp).toLocaleString()}</time></button>)}
          </Section>
        </>
      )}
      {page === "Agents" && (
        <>
          {!snapshot.agents.length && (
            <Section title="No registered agents">
              <p>
                Register an agent through the Layer B API to begin observing
                executions.
              </p>
            </Section>
          )}
          {snapshot.agents
            .filter((a) => agent === "all" || a.id === agent)
            .map((a) => (
              <AgentDetails
                key={a.id}
                name={a.id}
                kind={a.kind}
                description={a.kind === 'rag' ? 'Connected RAG agent. Benchmark metrics and traces come from the selected date range.' : 'Connected LangGraph support agent. Metrics come from the selected date range.'}
                model={
                  a.kind === 'rag' ? 'HTTP adapter · ' + a.adapter_key :
                    'Deterministic agent · ' + snapshot.health.intelligence + ' for optimization'
                }
                createdAt={a.created_at}
                config={
                  snapshot.versions.find((v) => v.id === a.active_version)
                    ?.config
                }
                currentVersion={a.active_version}
                traces={snapshot.traces.filter(
                  (t) =>
                    t.agent_id === a.id &&
                    (range === "all" ||
                      Date.parse(t.timestamp) >=
                        Date.now() - Number(range) * 86400000),
                )}
                runs={snapshot.agent_runs || []}
                versions={snapshot.versions
                  .filter((v) => v.agent_id === a.id)
                  .map((v) => ({
                    id: v.id,
                    label: "v" + v.number,
                    createdAt: v.created_at,
                    description:
                      v.status === "baseline"
                        ? "Initial baseline"
                        : "Approved configuration correction",
                    score: v.evaluation_id
                      ? "Evaluation " + v.evaluation_id
                      : undefined,
                    status: v.status,
                  }))}
                onTraces={() => {
                  setAgent(a.id);
                  setTraceEvaluation('all');
                  setStatus("all");
                  setErrorType('all');setQuery('');
                  go("Trace Explorer");
                }}
                onFailures={() => {
                  setAgent(a.id);
                  go("Failure Analysis");
                }}
                onHistory={() => {
                  setAgent(a.id);
                  go("Version History");
                }}
              />
            ))}
        </>
      )}
      {page === "Trace Explorer" && (
        <>
          <TimelineChart traces={rows}/>
          <select
            aria-label="Connected execution status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="success">Successful</option>
            <option value="failed">Failed</option>
          </select>
          <select aria-label="Trace error category" value={errorType} onChange={e=>setErrorType(e.target.value)}><option value="all">All errors</option>{errorTypes.map(type=><option key={type}>{type}</option>)}</select>
          <select aria-label="Trace evaluation" value={traceEvaluation} onChange={event=>{setTraceEvaluation(event.target.value);setTraceId('')}}><option value="all">All evaluations</option>{traceEvaluations.map(row=><option key={row.id} value={row.id}>{row.kind} · {row.id.slice(0,8)} · {row.status}</option>)}</select>
          <button onClick={()=>{setStatus('all');setErrorType('all');setTraceEvaluation('all');setQuery('');setTraceSort({key:'timestamp',direction:'desc'})}}>Clear trace filters</button>
          <div className="split">
            <Section title={`Execution traces , ${rows.length}`}>
              <table>
                <thead>
                  <tr>
                    {sortHeading('id','Trace')}
                    {sortHeading('agent_id','Agent')}
                    {sortHeading('execution_status','Status')}
                    {sortHeading('timestamp','Start')}
                    {sortHeading('tokens','Tokens')}
                    <th>Latency</th>
                    <th>Cost</th>
                    <th>Error category</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((t) => (
                    <tr key={t.id}>
                      <td>
                        <button onClick={() => setTraceId(t.id)}>{t.id}</button>
                      </td>
                      <td>{t.agent_id}</td>
                      <td>{t.execution_status}</td>
                      <td>{t.timestamp}</td>
                      <td>{ragStats.byTrace.has(t.id) ? ragStats.byTrace.get(t.id).tokens ?? 'Unknown' : traceTokens(t)}</td>
                      <td>{ragStats.byTrace.has(t.id) ? `${ragStats.byTrace.get(t.id).latency.toFixed(3)} s` : 'Not measured'}</td>
                      <td>{ragStats.byTrace.has(t.id) && ragStats.byTrace.get(t.id).cost != null ? `$${ragStats.byTrace.get(t.id).cost.toFixed(4)}` : 'Not metered'}</td>
                      <td>{[...new Set((t.steps || []).map(s=>s.error).filter(Boolean))].join(', ') || 'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <p>No matching traces.</p>}
              {rows.length > limit && (
                <button onClick={() => setLimit((n) => n + 50)}>
                  Load more
                </button>
              )}
            </Section>
            <Section title={selectedTrace?.id || "Select a trace"}>
              {selectedTrace && (
                <>
                  <p>{selectedTrace.agent_id} / {selectedTrace.timestamp}</p>
                  <p>{selectedTrace.execution_status}, {selectedRun ? selectedRun.tokens ?? 'unknown' : traceTokens(selectedTrace)} tokens. {selectedRun ? `Measured latency ${selectedRun.latency.toFixed(3)} s; ${selectedRun.cost == null ? 'cost not reported' : `reported cost $${selectedRun.cost.toFixed(4)}`}.` : 'Timing is not measured and cost is not metered.'}</p>
                  {selectedRun && <button onClick={() => go('RAG Benchmarks')}>Open RAG workflow</button>}
                  <button
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(selectedTrace.id);
                        setNotice("Trace ID copied");
                      })
                    }
                  >
                    Copy trace ID
                  </button>
                  <details>
                    <summary>Raw redacted trace</summary>
                    <Json value={selectedTrace} measured={!!selectedRun} />
                  </details>
                  {(selectedTrace.steps || []).map((s, i) => (
                    <details key={i} className={s.error ? "failed-step" : ""}>
                      <summary>
                        {s.step_name} , {s.error ? "Failed" : "Complete"}
                      </summary>
                      <Json value={s} measured={!!selectedRun} />
                    </details>
                  ))}
                  {snapshot.clusters
                    .filter((c) => c.trace_ids.includes(selectedTrace.id))
                    .map((c) => (
                      <button
                        key={c.id}
                        onClick={() => {
                          setClusterId(c.id);
                          go("Failure Analysis");
                        }}
                      >
                        Investigate related cluster
                      </button>
                    ))}
                </>
              )}
            </Section>
          </div>
        </>
      )}
      {page === "Failure Analysis" && (
        <>
          <FailureChart clusters={currentClusters} onSelect={row=>setClusterId(row.id)}/>
          <Section title="Failure clusters">
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Agent / step</th>
                  <th>Occurrences</th>

                  <th />
                </tr>
              </thead>
              <tbody>
                {currentClusters.map((c) => (
                  <tr key={c.id}>
                    <td>{c.error_type}</td>
                    <td>
                      {c.agent_id} / {c.step}
                    </td>
                    <td>{c.frequency}</td>

                    <td>
                      <button
                        onClick={() => {
                          setClusterId(c.id);
                          setDiagnosis(null);
                        }}
                      >
                        Investigate
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!currentClusters.length && (
              <p>No recurring failures have been identified.</p>
            )}
          </Section>
          {cluster && (
            <Section title={cluster.error_type}>
              <p>
                Observed evidence: {cluster.trace_ids.length} traces at{" "}
                {cluster.step}.
              </p>
              {cluster.trace_ids.slice(0, 5).map((id) => (
                <button
                  key={id}
                  onClick={() => {
                    setTraceId(id);
                    setTraceEvaluation('all');
                    setStatus('all');setErrorType('all');setQuery('');
                    go("Trace Explorer");
                  }}
                >
                  {id}
                </button>
              ))}
              <div className="actions">
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () =>
                      setDiagnosis(
                        {...await request('/clusters/'+cluster.id+'/diagnose','POST'),clusterId:cluster.id},
                      ),
                    )
                  }
                >
                  Generate diagnosis
                </button>
              </div>
              {diagnosis && diagnosis.clusterId===cluster.id && (
                <>
                  <h3>Diagnosis , {snapshot.health.intelligence}</h3>
                  <Json value={diagnosis} />
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const p = await request(
                          "/diagnoses/" + diagnosis.id + "/patch",
                          "POST",
                        );
                        await inspect(p.id);
                        await refresh();
                        go("Optimization Workspace");
                      })
                    }
                  >
                    Propose patch
                  </button>
                </>
              )}
            </Section>
          )}
        </>
      )}
      {page === "Optimization Workspace" && (
        <>
          <StatusChart title="Proposal status" records={snapshot.patches.filter(p=>(agent==='all'||p.agent_id===agent)&&(!query||p.id.includes(query)))}/>
          <Section title="Configuration proposals">
            {snapshot.patches
              .filter((p) => agent === "all" || p.agent_id === agent)
              .filter((p) => !query || p.id.includes(query))
              .map((p) => (
                <button
                  key={p.id}
                  className="activity"
                  disabled={busy}
                  onClick={() => run(() => inspect(p.id))}
                >
                  {p.id} , revision {p.revision} , {p.status}
                </button>
              ))}
            {!snapshot.patches.length && (
              <p>Investigate a failure and propose a patch to begin.</p>
            )}
          </Section>
          {patch && (
            <Section title={patch.id + " , " + patch.status}>
              <p>
                Baseline {patch.base_version} , Agent {patch.agent_id}
              </p>
              <Json value={patch.diagnosis} />
              <div className="diff">
                <Json value={patch.original} />
                <textarea
                  aria-label="Connected configuration draft"
                  readOnly={["approved", "rejected", "superseded"].includes(
                    patch.status,
                  )}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
              </div>
              <ConfigDiff
                before={JSON.stringify(patch.original, null, 2)}
                after={draft}
              />
              <p>
                {patch.reason} , Expected improvement:{" "}
                {patch.expected_improvement}
              </p>
              <div className="actions">
                <button disabled={busy || pendingEdit} onClick={()=>run(async()=>{const next=await request('/diagnoses/'+patch.diagnosis_id+'/patch','POST');await inspect(next.id);await refresh();setNotice('New proposal generated against the current baseline. Previous revisions remain in history.')})}>Regenerate proposal</button>
                <button
                  onClick={() =>
                    setDraft(JSON.stringify(patch.modified, null, 2))
                  }
                >
                  Revert edits
                </button>
                <button
                  disabled={
                    busy ||
                    !pendingEdit ||
                    ["approved", "rejected", "superseded"].includes(
                      patch.status,
                    )
                  }
                  onClick={() =>
                    run(async () => {
                      const p = await request(
                        "/patches/" + patch.id,
                        "PUT",
                        JSON.parse(draft),
                      );
                      await inspect(p.id);
                      await refresh();
                      setNotice("New immutable draft revision saved.");
                    })
                  }
                >
                  Save new revision
                </button>
                <button
                  disabled={
                    busy ||
                    pendingEdit ||
                    !["draft", "verified"].includes(patch.status)
                  }
                  onClick={() =>
                    run(async () => {
                      const preferences=replayPreferences({seeds,judge});
                      await request(
                        "/patches/" + patch.id + "/evaluate",
                        "POST",
                        { seeds: preferences.seeds.split(',').map(Number), judge:preferences.judge },
                      );
                      await inspect(patch.id);
                      await refresh();
                      go("Evaluations");
                    })
                  }
                >
                  Run replay
                </button>
              </div>
              {pendingEdit && (
                <p>Save this edited revision before running replay.</p>
              )}
              <p>
                Replay seeds: {seeds}. Failing cases and sealed passing cases
                are held by the service. Sealed inputs are never exposed here.
              </p>
            </Section>
          )}
        </>
      )}
      {page === "Evaluations" && (
        <>
          <Section title="Evaluation archive">
            <select
              aria-label="Connected evaluation"
              value={archive || patch?.evaluation_id || ""}
              onChange={(e) => {
                setArchive(e.target.value);
                const ev = snapshot.evaluations.find(
                  (v) => v.id === e.target.value,
                );
                if (ev)
                  run(async () => {
                    await inspect(ev.patch_id);
                    setArchivedReport(await request("/evaluations/" + ev.id));
                    setArchive(ev.id);
                  });
              }}
            >
              <option value="">Select evaluation</option>
              {snapshot.evaluations.map((e) => (
                <option key={e.id}>{e.id}</option>
              ))}
            </select>
          </Section>
          <Report report={archivedReport || patch?.evaluation} modelJudge={snapshot.health.intelligence==='AgnesIntelligence'}/>
          {patch?.evaluation && (
            <Section title="Human review">
              <p>
                {patch.id} , {patch.status}. The server enforces eligibility and
                the current baseline at approval time.
              </p>
              <ConfigDiff
                before={JSON.stringify(patch.original, null, 2)}
                after={JSON.stringify(patch.modified, null, 2)}
              />
              <label>
                Reviewer
                <input
                  value={reviewer}
                  onChange={(e) => setReviewer(e.target.value)}
                />
              </label>
              <label>
                Comment
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </label>
              <div className="actions">
                {["approve", "request_changes", "reject"].map((action) => (
                  <button
                    key={action}
                    disabled={
                      busy ||
                      pendingEdit ||
                      (archive && archive !== patch.evaluation_id) ||
                      !reviewer.trim() ||
                      ["approved", "rejected", "superseded"].includes(
                        patch.status,
                      ) ||
                      (action === "approve" && !patch.evaluation.eligible)
                    }
                    onClick={() => run(() => decide(action))}
                  >
                    {action.replaceAll("_", " ")}
                  </button>
                ))}
              </div>
            </Section>
          )}
        </>
      )}
      {page === "Version History" && (
        <>
          <StatusChart title="Configuration version status" records={snapshot.versions.filter(v=>agent==='all'||v.agent_id===agent)}/>
          <Section title="Configuration versions">
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Agent</th>
                  <th>Status</th>
                  <th>Write-back</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.versions
                  .filter((v) => agent === "all" || v.agent_id === agent)
                  .map((v) => (
                    <tr key={v.id}>
                      <td>
                        v{v.number} <small>{v.id}</small>
                      </td>
                      <td>{v.agent_id}</td>
                      <td>{v.status}</td>
                      <td>
                        {v.sync || "baseline"}
                        {v.sync === "pending" || v.sync === "prompt_written" ? (
                          <button
                            disabled={busy}
                            onClick={() =>
                              run(async () => {
                                await request(
                                  "/versions/" + v.id + "/sync",
                                  "POST",
                                );
                                await refresh();
                              })
                            }
                          >
                            Retry write-back
                          </button>
                        ) : null}
                      </td>
                      <td>
                        {linked(v.id, "patch") && (
                          <button
                            disabled={busy}
                            onClick={() =>
                              run(async () => {
                                await inspect(linked(v.id, "patch"));
                                go("Evaluations");
                              })
                            }
                          >
                            Open evaluation
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <div className="actions">
              <select
                aria-label="Connected compare baseline"
                value={fromVersion}
                onChange={(e) => setFromVersion(e.target.value)}
              >
                <option value="">Compare from…</option>
                {snapshot.versions
                  .filter((v) => agent === "all" || v.agent_id === agent)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.number} , {v.agent_id} , {v.id}
                    </option>
                  ))}
              </select>
              <select
                aria-label="Connected compare proposed"
                value={toVersion}
                onChange={(e) => setToVersion(e.target.value)}
              >
                <option value="">Compare to…</option>
                {snapshot.versions
                  .filter((v) => agent === "all" || v.agent_id === agent)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      v{v.number} , {v.agent_id} , {v.id}
                    </option>
                  ))}
              </select>
            </div>
            {fromVersion && toVersion && (
              <ConfigDiff
                before={JSON.stringify(
                  snapshot.versions.find((v) => v.id === fromVersion)?.config,
                  null,
                  2,
                )}
                after={JSON.stringify(
                  snapshot.versions.find((v) => v.id === toVersion)?.config,
                  null,
                  2,
                )}
              />
            )}
          </Section>
          <Section title="Reviewer decisions">
            <Json value={snapshot.approvals} />
          </Section>
          <Section title="Playbook">
            <Json value={snapshot.playbook} />
          </Section>
        </>
      )}
      {page === "Integrations" && (
        <>
          <Section title="Langfuse">
            <p>
              Configuration: {snapshot.health.langfuse}. Server-side credentials
              are used; credentials are never entered into this page.
            </p>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await request("/health");
                  setNotice(
                    "Layer B service is reachable. Langfuse configuration: " +
                      snapshot.health.langfuse +
                      ". This health check does not verify remote credentials.",
                  );
                })
              }
            >
              Check service status
            </button>
            <p>
              Capabilities: trace ingestion/retrieval, approved prompt versions,
              evaluation scores. Pending write-back can be retried in Version
              History.
            </p>
          </Section>
          <Section title="LangSmith / Traceport">
            <p>
              Unavailable , optional integration. No connector is installed.
            </p>
          </Section>
        </>
      )}
      {page === "Settings" && (
        <>
          <Section title="Replay settings">
            <label>
              Seeds
              <input value={seeds} onChange={(e) => setSeeds(e.target.value)} />
            </label>
            <label>
              <input
                type="checkbox"
                checked={judge}
                onChange={(e) => setJudge(e.target.checked)}
              />{" "}
              Request a secondary judge
            </label>
            <button onClick={()=>run(async()=>{const preferences=replayPreferences({seeds,judge});localStorage.setItem(preferenceKey,JSON.stringify(preferences));setSeeds(preferences.seeds);setNotice('Replay preferences saved in this browser.')})}>Save replay preferences</button>
            <p>
              Execution limits are part of the registered agent configuration.
              Patches cannot change the service's execution cap.
            </p>
          </Section>
          <Section title="Privacy & approvals">
            <p>
              Layer B redacts trace payloads and checks draft privacy. Human
              approval is required for version creation. Server-side gates
              protect sealed cases and stale baselines.
            </p>
            <p>
              Runtime: {snapshot.health.intelligence} , storage:{" "}
              {snapshot.health.storage} , Langfuse: {snapshot.health.langfuse}
            </p>
          </Section>
        </>
      )}
    </div>
  );
}
