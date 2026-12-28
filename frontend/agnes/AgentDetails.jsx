import CodeEditor from '../CodeEditor';
import DropdownSelect from '../DropdownSelect';
import React, { useRef, useState } from "react";
import { agentMetrics, normalizedConfiguration } from "./agent-profile";
import { ragMeasurements } from './connected-data';
import { BarChart } from './AnalyticsCharts';

export default function AgentDetails({
  name,
  kind,
  description,
  model,
  createdAt,
  config,
  traces,
  runs = [],
  versions,
  currentVersion,
  onTraces,
  onFailures,
  onHistory,
}) {
  const configuration = useRef(null),
    [historySort, setHistorySort] = useState("newest");
  const m = agentMetrics(traces),
    c = normalizedConfiguration(config);
  const rag = kind === 'rag';
  const measurements = ragMeasurements({agent_runs:runs}, traces);
  const calls = Object.values(m.tools).reduce((a, b) => a + b, 0);
  const ragSteps = traces.flatMap(trace => trace.steps || []).filter(step => step.step_type !== 'agent');
  const stepCounts = ragSteps.reduce((counts, step) => ({...counts,[step.step_name]:(counts[step.step_name] || 0) + 1}), {});
  return (
    <>
      <section className="panel">
        <div className="agent-card">
          <span className="agent-icon">◇</span>
          <div>
            <h2>{name}</h2>
            <p>{description}</p>
            <span className="badge">{rag ? 'RAG' : 'LangGraph'}</span>{" "}
            <span className="badge">{model}</span>
          </div>
          <div className="spacer" />
          <span className={"badge " + (m.failed ? "red" : "green")}>
            {m.failed
              ? "Experiencing failures"
              : m.total
                ? "Active"
                : "Inactive , awaiting traces"}
          </span>
        </div>
        <dl className="agent-metadata">
          <div>
            <dt>Created</dt>
            <dd>{createdAt || "Not recorded"}</dd>
          </div>
          <div>
            <dt>Last active</dt>
            <dd>{m.lastActive || "No executions yet"}</dd>
          </div>
          <div>
            <dt>Current version</dt>
            <dd>{currentVersion}</dd>
          </div>
        </dl>
        <div className="stats">
          <span>{m.total.toLocaleString()} executions</span>
          <span>{m.successful.toLocaleString()} successful</span>
          <span>{m.failed.toLocaleString()} failed</span>
          <span>{m.successRate.toFixed(1)}% success</span>
          <span>{rag && measurements.averageLatency != null ? `${measurements.averageLatency.toFixed(3)} s average latency (${measurements.timedCases} runs)` : 'Timing measurement unavailable'}</span>
          <span>{rag && measurements.knownCost != null ? `$${measurements.knownCost.toFixed(4)} known cost (${measurements.meteredCases}/${measurements.runs} runs)` : 'Cost metering unavailable'}</span>
        </div>
        <div className="actions">
          <button onClick={onTraces}>View traces</button>
          <button onClick={onFailures}>View failures</button>
          <button
            onClick={() =>
              configuration.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              })
            }
          >
            View configuration
          </button>
          <button onClick={onHistory}>Optimization history</button>
        </div>
        <BarChart title="Execution outcomes" rows={[{label:'Successful',value:m.successful},{label:'Failed',value:m.failed}]} note="Recorded executions in the selected date range."/>
      </section>
      <section ref={configuration} className="panel">
        <h2>Current configuration</h2>
        <details open>
          <summary>System prompt</summary>
          <CodeEditor value={c.prompt} readOnly language="plaintext" label="System prompt" />
        </details>
        {rag ? <details open><summary>Retrieval settings</summary><p>Top K: {config?.top_k ?? 'Not recorded'}</p><pre>{JSON.stringify(config?.filters || {}, null, 2)}</pre></details> : <><details>
          <summary>Tool definitions</summary>
          <CodeEditor readOnly language="json" label="Tool definitions" value={JSON.stringify(
              Object.keys(c.tools).map((name) => ({
                name,
                parameters: {
                  type: "object",
                  properties: { query: { type: "string" } },
                  required: ["query"],
                },
              })),
              null,
              2,
            )} />
        </details>
        <details open>
          <summary>Tool descriptions</summary>
          {Object.entries(c.tools).map(([name, text]) => (
            <div key={name}>
              <h3>{name}</h3>
              <p>{text}</p>
            </div>
          ))}
        </details>
        <div className="stats">
          <span>Retry policy: {c.retries} retries</span>
          <span>Execution limit: {c.limit} steps</span>
          <span>Argument mode: {c.argumentMode}</span>
        </div></>}
        <h3>{rag ? 'Recorded step distribution' : 'Tool usage distribution'}</h3>
        {(rag ? ragSteps.length : calls) ? (
          <BarChart title={rag ? 'Recorded retrieval and generation steps' : 'Executed tool calls'} rows={Object.entries(rag ? stepCounts : m.tools).map(([label,value])=>({label,value}))} note={rag ? 'Counts use instrumented child steps; missing steps remain unobserved.' : 'Skipped steps are excluded.'}/>
        ) : (
          <p>{rag ? 'No internal steps were recorded in the selected traces.' : 'No tool calls in the selected traces.'}</p>
        )}
      </section>
      <section className="panel">
        <div className="panel-title">
          <h2>Configuration history</h2>
          <DropdownSelect
            aria-label="Sort agent configuration history"
            value={historySort}
            onChange={(e) => setHistorySort(e.target.value)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </DropdownSelect>
        </div>
        <table>
          <thead>
            <tr>
              <th>Version</th>
              <th>Created</th>
              <th>Change</th>
              <th>Evaluation</th>
              <th>Approval status</th>
            </tr>
          </thead>
          <tbody>
            {[...versions]
              .sort(
                (a, b) =>
                  (historySort === "newest" ? -1 : 1) *
                  (a.createdAt || "").localeCompare(b.createdAt || ""),
              )
              .map((v) => (
                <tr key={v.id}>
                  <td>{v.label || v.id}</td>
                  <td>{v.createdAt || "Not recorded"}</td>
                  <td>{v.description}</td>
                  <td>{v.score ?? "Baseline / no evaluation"}</td>
                  <td>{v.status}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
