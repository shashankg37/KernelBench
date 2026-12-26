import React, { useRef, useState } from "react";
import { agentMetrics, normalizedConfiguration } from "./agent-profile";

export default function AgentDetails({
  name,
  description,
  model,
  createdAt,
  config,
  traces,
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
  const calls = Object.values(m.tools).reduce((a, b) => a + b, 0);
  return (
    <>
      <section className="panel">
        <div className="agent-card">
          <span className="agent-icon">◇</span>
          <div>
            <h2>{name}</h2>
            <p>{description}</p>
            <span className="badge">LangGraph</span>{" "}
            <span className="badge">{model}</span>
          </div>
          <div className="spacer" />
          <span className={"badge " + (m.failed ? "red" : "green")}>
            {m.failed
              ? "Experiencing failures"
              : m.total
                ? "Active"
                : "Inactive · awaiting traces"}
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
          <span>{m.averageLatency.toFixed(3)}s average latency</span>
          <span>${m.averageCost.toFixed(4)} average cost</span>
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
      </section>
      <section ref={configuration} className="panel">
        <h2>Current configuration</h2>
        <details open>
          <summary>System prompt</summary>
          <pre>{c.prompt}</pre>
        </details>
        <details>
          <summary>Tool definitions</summary>
          <pre>
            {JSON.stringify(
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
            )}
          </pre>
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
        </div>
        <h3>Tool usage distribution</h3>
        {calls ? (
          Object.entries(m.tools).map(([name, count]) => (
            <div className="distribution" key={name}>
              <span>{name}</span>
              <meter value={count} max={calls} />
              <strong>{((count / calls) * 100).toFixed(0)}%</strong>
              <small>{count} calls</small>
            </div>
          ))
        ) : (
          <p>No tool calls in the selected traces.</p>
        )}
      </section>
      <section className="panel">
        <div className="panel-title">
          <h2>Configuration history</h2>
          <select
            aria-label="Sort agent configuration history"
            value={historySort}
            onChange={(e) => setHistorySort(e.target.value)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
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
