import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { clusters, traces, baseline, metrics, stages } from "./data";
import "./style.css";
import ConfigDiff from "./ConfigDiff";
import AgentDetails from "./AgentDetails";
import SeedComparison from "./SeedComparison";
import { retainedOptimization,formatMetric } from "./report-data";
import { diagnosisFor, activityTarget } from "./diagnosis";
import ConnectedWorkspace from "./ConnectedWorkspace";
import { DataState, WorkspaceBoundary } from "./WorkspaceState";
import {
  windowTraces,
  summarize,
  summarizeClusters,
  buckets,
  trendPath,
  traceSteps,
} from "./analytics.js";
import {
  createWorkspace,
  loadWorkspace,
  makeEvaluation,
  validateDraft,
  canApprove,
  reviewWorkspace,
  startProposal,
  rememberProposal,
} from "./workflow.js";

const pages = [
  "Overview",
  "Agents",
  "Trace Explorer",
  "Failure Analysis",
  "Optimization Workspace",
  "Evaluations",
  "Version History",
  "Integrations",
  "Settings",
];
const icons = ["◫", "◇", "≋", "⊙", "⌘", "▥", "◷", "⊞", "⚙"];
const key = "agnes-demo-v1";
const money = (n) => `$${n.toFixed(3)}`;
function Badge({ children, tone = "" }) {
  return <span className={"badge " + tone}>{children}</span>;
}
function Panel({ title, subtitle, children, action }) {
  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
function Empty({ children }) {
  return (
    <div className="empty">
      ◇<p>{children}</p>
    </div>
  );
}
function App() {
  const [mode, setMode] = useState(
    new URLSearchParams(location.search).get("source") === "connected"
      ? "connected"
      : "demo",
  );
  const [loaded] = useState(() => {
    try {
      return { data: loadWorkspace(localStorage, key), error: "" };
    } catch (e) {
      return { data: createWorkspace(), error: e.message };
    }
  });
  const [loadError, setLoadError] = useState(loaded.error);
  const [storageError, setStorageError] = useState("");
  const [viewedReport, setViewedReport] = useState(""),
    [viewedOptimization, setViewedOptimization] = useState(""),
    [fromVersion, setFromVersion] = useState("v1.0"),
    [toVersion, setToVersion] = useState("");
  const modalRef = useRef(null),
    reviewButton = useRef(null);
  const [workspace, setWorkspace] = useState(loaded.data);
  const replay = useRef(null);
  const [page, setPage] = useState(
    decodeURIComponent(location.hash.slice(1)) || "Overview",
  );
  const [range, setRange] = useState("30 days");
  const cluster =
    summarizeClusters(windowTraces(range)).find(
      (c) => c.id === workspace.selectedCluster,
    ) || clusters[0];
  function setCluster(c) {
    setWorkspace((s) => ({ ...s, selectedCluster: c.id }));
  }
  const work = workspace.works[cluster.id];
  const optimizationEvidence = retainedOptimization(
    workspace,
    viewedOptimization,
  );
  const diagnosisDetails = diagnosisFor(cluster.id);
  const historical = workspace.evaluations.find((e) => e.id === viewedReport);
  const state = {
    ...workspace,
    ...work,
    evaluation:
      page === "Evaluations" && historical ? historical : work.evaluation,
  };
  const currentReview =
    state.evaluation?.id === work.evaluation?.id &&
    work.status === "Awaiting Approval";
  const [trace, setTrace] = useState(traces[0]);
  const [previewStatus, setPreviewStatus] = useState("success");
  const [versionSort, setVersionSort] = useState("newest");
  const [lastSync, setLastSync] = useState(
    "26 Dec 2026, 15:00 UTC (demo snapshot)",
  );
  useEffect(() => {
    if (previewStatus !== "loading") return;
    const timer = setTimeout(() => {
      setPreviewStatus("success");
      setLastSync(new Date().toLocaleString() + " (demo refreshed)");
    }, 650);
    return () => clearTimeout(timer);
  }, [previewStatus]);
  const [chartMetric, setChartMetric] = useState("Latency");
  const [traceLimit, setTraceLimit] = useState(50);
  const [clusterSort, setClusterSort] = useState({
    field: "priority",
    ascending: false,
  });
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("All"),
    [errorType, setErrorType] = useState("All"),
    [sort, setSort] = useState("time");
  const [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(-1),
    [dialog, setDialog] = useState(false),
    [reviewAction, setReviewAction] = useState("approve"),
    [comment, setComment] = useState(""),
    [reviewer, setReviewer] = useState(""),
    [draftError, setDraftError] = useState(""),
    [step, setStep] = useState("Tool selection"),
    [raw, setRaw] = useState(false),
    [search, setSearch] = useState("");
  useEffect(() => {
    if (loadError) return;
    try {
      localStorage.setItem(key, JSON.stringify(workspace));
      setStorageError("");
    } catch {
      setStorageError(
        "Browser storage is unavailable. Changes remain in memory until this tab closes.",
      );
    }
  }, [workspace, loadError]);
  useEffect(() => {
    const handle = () => {
      const p = decodeURIComponent(location.hash.slice(1));
      setPage(pages.includes(p) ? p : "Overview");
    };
    window.addEventListener("hashchange", handle);
    return () => window.removeEventListener("hashchange", handle);
  }, []);
  useEffect(() => {
    if (busy < 0) return;
    const timer = setTimeout(() => {
      if (busy < 5) setBusy(busy + 1);
      else {
        setBusy(-1);
        const result = replay.current;
        setWorkspace((s) => ({
          ...s,
          selectedCluster: result.clusterId,
          evaluations: [...s.evaluations, result],
          works: {
            ...s.works,
            [result.clusterId]: {
              ...s.works[result.clusterId],
              evaluation: result,
              status: "Awaiting Approval",
            },
          },
          activities: [
            `Replay evaluation ${Object.values(result.gates).every(Boolean) ? "completed · awaiting approval" : "failed acceptance gates"} · ${result.id}`,
            ...s.activities,
          ],
        }));
        setNotice("Replay evaluation completed · " + result.id);
        setViewedReport(result.id);
        go("Evaluations");
      }
    }, 550);
    return () => clearTimeout(timer);
  }, [busy]);
  useEffect(() => {
    if (!dialog) return;
    const previous = document.activeElement;
    modalRef.current?.focus();
    function onKey(e) {
      if (e.key === "Escape") {
        setDialog(false);
        return;
      }
      if (e.key === "Tab") {
        const nodes = modalRef.current?.querySelectorAll(
          "button:not(:disabled)",
        );
        if (!nodes?.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (
          e.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === modalRef.current)
        ) {
          e.preventDefault();
          last.focus();
        } else if (
          !e.shiftKey &&
          (document.activeElement === last ||
            document.activeElement === modalRef.current)
        ) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, [dialog]);
  function go(p) {
    if (p !== "Optimization Workspace") setViewedOptimization("");
    if (p !== "Evaluations") setViewedReport("");
    location.hash = encodeURIComponent(p);
    setPage(p);
    setSearch("");
  }
  function update(change, activity) {
    setWorkspace((s) => {
      const global = {},
        local = {};
      for (const [k, v] of Object.entries(change)) {
        if (["settings", "integration", "versions", "activities"].includes(k))
          global[k] = v;
        else local[k] = v;
      }
      return {
        ...s,
        ...global,
        works: {
          ...s.works,
          [cluster.id]: { ...s.works[cluster.id], ...local },
        },
        activities: activity ? [activity, ...s.activities] : s.activities,
      };
    });
    if (activity) setNotice(activity);
  }
  function investigate(c) {
    setCluster(c);
    go("Failure Analysis");
  }
  function diagnose() {
    update(
      { diagnosis: true, status: "Diagnosis" },
      `Diagnosis completed · ${cluster.id} · demonstration`,
    );
  }
  function propose() {
    try {
      const next = startProposal(workspace, cluster.id);
      update(next, "Configuration patch proposed · " + next.id);
      setWorkspace((s) => rememberProposal(s, next));
      go("Optimization Workspace");
    } catch (e) {
      setNotice(e.message);
    }
  }
  function openActivity(text) {
    const target = activityTarget(text, workspace);
    if (target.clusterId)
      setCluster(clusters.find((c) => c.id === target.clusterId));
    if (target.evaluationId) setViewedReport(target.evaluationId);
    if (target.versionId) setToVersion(target.versionId);
    if (target.optimizationId) setViewedOptimization(target.optimizationId);
    go(target.page);
  }
  function evaluate() {
    try {
      const report = makeEvaluation(
        workspace.works[cluster.id],
        state.settings,
        state.evaluations.length + 1,
      );
      replay.current = report;
      setDraftError("");
      setBusy(0);
      update({ evaluation: null, status: "Verification" });
    } catch (e) {
      setDraftError(e.message);
    }
  }
  function decide(action) {
    try {
      const result = reviewWorkspace(
        workspace,
        cluster.id,
        action,
        reviewer,
        comment,
      );
      result.activities = [
        `${action === "approve" ? "Approved demo version" : action === "reject" ? "Patch rejected" : "Changes requested"} · ${state.id}`,
        ...result.activities,
      ];
      setWorkspace(result);
      setNotice(
        action === "approve"
          ? "Demo version created · simulated write-back · Playbook entry stored"
          : "Reviewer decision recorded",
      );
      setDialog(false);
      if (action === "approve") go("Version History");
    } catch (e) {
      setNotice(e.message);
      setDialog(false);
    }
  }

  const eligible =
    previewStatus === "success" && currentReview && canApprove(work);
  const scope = windowTraces(range).filter(
      (_, i) => previewStatus !== "partial" || i % 3 !== 0,
    ),
    stats = summarize(scope),
    previous = summarize(windowTraces(range, true));
  const clusterRows = summarizeClusters(scope),
    chart = buckets(range, scope);
  const fields = ["total", "failed", "success", "latency", "cost", "clusters"];
  const kpis = fields.map((field, i) => {
    const value = stats[field],
      prior = previous[field];
    const text =
      i === 2
        ? value.toFixed(1) + "%"
        : i === 3
          ? value.toFixed(2) + "s"
          : i === 4
            ? "$" + value.toFixed(2)
            : value.toLocaleString();
    const delta = prior ? ((value - prior) / prior) * 100 : null;
    return [
      [
        "Total traces",
        "Failed traces",
        "Success rate",
        "Average latency",
        "Execution cost",
        "Failure clusters",
      ][i],
      text,
      delta === null
        ? "No prior data"
        : (delta >= 0 ? "+" : "") + delta.toFixed(1) + "%",
    ];
  });
  const filtered = scope
    .filter(
      (t) =>
        (filter === "All" ||
          (filter === "Failed"
            ? t.failed
            : filter === "Successful"
              ? !t.failed
              : t.latency > 4)) &&
        (errorType === "All" || (t.failed && t.category === errorType)) &&
        `${t.id} ${t.agent} ${t.category}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "latency"
        ? b.latency - a.latency
        : sort === "cost"
          ? b.cost - a.cost
          : b.time.localeCompare(a.time),
    );
  const searchItems = [
    ...traces.map((t) => ({ name: t.id, page: "Trace Explorer", trace: t })),
    ...clusters.map((c) => ({
      name: c.name,
      page: "Failure Analysis",
      cluster: c,
    })),
    { name: "Customer Support Tool Agent", page: "Agents" },
    ...Object.values(workspace.works).map((w) => ({
      name: w.id,
      page: "Optimization Workspace",
      cluster: clusters.find((c) => c.id === w.clusterId),
    })),
    ...(workspace.proposals || [])
      .filter(
        (p) =>
          !Object.values(workspace.works).some(
            (w) => w.id === p.optimizationId,
          ),
      )
      .map((p) => ({
        name: p.optimizationId,
        page: "Optimization Workspace",
        optimizationId: p.optimizationId,
        cluster: clusters.find((c) => c.id === p.clusterId),
      })),
    ...state.versions.map((v) => ({ name: v.id, page: "Version History" })),
  ]
    .filter((x) => x.name.toLowerCase().includes(search.toLowerCase()))
    .slice(0, 6);
  const clusterTable = (
    <table>
      <thead>
        <tr>
          {[
            "Failure cluster",
            "Occurrences",
            "Affected step",
            "Cost impact",
            "Status",
            "",
          ].map((x) => (
            <th
              key={x}
              aria-sort={
                clusterSort.field === x
                  ? clusterSort.ascending
                    ? "ascending"
                    : "descending"
                  : "none"
              }
            >
              {x && x !== "Status" ? (
                <button
                  className="sort-heading"
                  onClick={() =>
                    setClusterSort({
                      field: x,
                      ascending:
                        clusterSort.field === x ? !clusterSort.ascending : true,
                    })
                  }
                >
                  {x} ↕
                </button>
              ) : (
                x
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...clusterRows]
          .sort((a, b) => {
            const field = clusterSort.field;
            const value = (c) =>
              field === "Failure cluster"
                ? c.name
                : field === "Affected step"
                  ? c.step
                  : field === "Occurrences"
                    ? c.count
                    : field === "Cost impact"
                      ? c.cost
                      : c.count * c.cost;
            const x = value(a),
              y = value(b);
            const delta = typeof x === "string" ? x.localeCompare(y) : x - y;
            return delta * (clusterSort.ascending ? 1 : -1);
          })
          .map((c) => (
            <tr key={c.id}>
              <td>
                <strong>{c.name}</strong>
                <small>
                  {c.id} ·{" "}
                  {c.last
                    ? new Date(c.last).toLocaleString()
                    : "No traces in range"}
                </small>
              </td>
              <td>
                {c.count}{" "}
                <small>
                  {((c.count / (stats.failed || 1)) * 100).toFixed(1)}% of
                  failures
                </small>
              </td>
              <td>{c.step}</td>
              <td>
                {money(c.cost)}
                <small>{c.latency.toFixed(2)}s average latency</small>
              </td>
              <td>
                <Badge>
                  {workspace.works[c.id].diagnosis
                    ? "Diagnosed"
                    : "Needs diagnosis"}
                </Badge>
              </td>
              <td>
                <button onClick={() => investigate(c)}>Investigate ↗</button>
              </td>
            </tr>
          ))}
      </tbody>
    </table>
  );
  function comparison(rows) {
    return (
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
          {rows.map(([a, b, u], i) => (
            <tr key={i}>
              <td>{metrics[i]}</td>
              <td>
                {u === "$" ? "$" : ""}
                {a}
                {u !== "$" ? u : ""}
              </td>
              <td>
                {u === "$" ? "$" : ""}
                {b}
                {u !== "$" ? u : ""}
              </td>
              <td>
                {formatMetric(['pass_rate','tool_error_rate','avg_steps','avg_cost','avg_latency'][i],u==='%'?(b-a)/100:b-a,true)}
              </td>
              <td>{a?(((b - a) / a) * 100).toFixed(1)+'%':'—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return (
    <div className="layout">
      <aside>
        <a className="brand" href="#Overview">
          <span>✳</span> AGNES<span className="brand-dot">®</span>
        </a>
        <div className="workspace">
          <span className="avatar">AC</span>
          <div>
            {mode === "demo" ? "Acme Engineering" : "Layer B workspace"}
            <small>
              {mode === "demo" ? "Development workspace" : "Connected service"}
            </small>
          </div>
          <span>⌄</span>
        </div>
        <label className="nav-label">WORKSPACE</label>
        <nav>
          {pages.map((p, i) => (
            <button
              key={p}
              className={page === p ? "selected" : ""}
              onClick={() => go(p)}
            >
              <span>{icons[i]}</span>
              {p}
              {mode === "demo" && p === "Failure Analysis" && <em>4</em>}
            </button>
          ))}
        </nav>
        <div className="aside-bottom">
          <Badge tone={mode==='demo'?'green':''}>{mode==='demo'?'● Demonstration snapshot':'Layer B mode · status shown in view'}</Badge>
          <p>Agent observability & optimization</p>
          <div className="workspace">
            <span className="avatar">JD</span>
            <div>
              {mode === "demo" ? "Jamie Davis" : "Local operator"}
              <small>
                {mode === "demo" ? "Workspace administrator" : "Human reviewer"}
              </small>
            </div>
          </div>
        </div>
      </aside>
      <div className="body">
        <div className="topbar">
          <div>
            Workspace <span>/</span> <strong>{page}</strong>
          </div>
          {mode === "demo" && (
            <div className="global-search">
              <input
                aria-label="Global search"
                placeholder="Search traces, agents, versions…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <div className="search-results">
                  {searchItems.length ? (
                    searchItems.map((x, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          if (x.trace) setTrace(x.trace);
                          if (x.cluster) setCluster(x.cluster);
                          if (x.optimizationId)
                            setViewedOptimization(x.optimizationId);
                          go(x.page);
                        }}
                      >
                        {x.name}
                        <small>{x.page}</small>
                      </button>
                    ))
                  ) : (
                    <p>No matching records</p>
                  )}
                </div>
              )}
            </div>
          )}
          {mode === "demo" && (
            <button
              onClick={() =>
                setNotice(state.activities.slice(0, 5).join(" • "))
              }
            >
              ♧ Activity ({state.activities.length})
            </button>
          )}
        </div>
        <main>
          <div className="demo-banner">
            <span>
              ◉{" "}
              {mode === "demo"
                ? "DEMONSTRATION WORKSPACE"
                : "CONNECTED WORKSPACE"}
            </span>{" "}
            {mode === "demo"
              ? "Illustrative data · No live model calls or external write-back"
              : "Persisted Layer B records · Provider access follows server configuration"}
          </div>
          <header>
            <div>
              <div className="eyebrow">AGENT INTELLIGENCE</div>
              <h1>{page}</h1>
              <p>
                {
                  {
                    Overview:
                      "Understand execution health. Turn recurring failures into verified improvements.",
                    Agents:
                      "Inspect connected agents, their configuration, and execution health.",
                    "Trace Explorer":
                      "Follow every decision, tool call, and outcome.",
                    "Failure Analysis":
                      "Find recurring patterns and investigate the evidence.",
                    "Optimization Workspace":
                      "Review a proposed correction and verify it before approval.",
                    Evaluations:
                      "Compare improvements and protect previously passing behavior.",
                    "Version History":
                      "A clear record of configuration changes and human decisions.",
                    Integrations: "Connect the systems where your agents run.",
                    Settings:
                      "Configure evaluation, privacy, and review policies.",
                  }[page]
                }
              </p>
            </div>
            <Badge tone="green">
              {mode === "demo" ? "● Demo environment" : "● Layer B workspace"}
            </Badge>
          </header>
          {loadError && (
            <div role="alert" className="notice">
              Saved data could not be loaded: {loadError} Changes remain in
              memory. Use Reset demonstration in Settings to replace the saved
              data explicitly.
            </div>
          )}
          {storageError && (
            <div role="alert" className="notice">
              {storageError}
            </div>
          )}
          {notice && (
            <div className="notice" role="status">
              {notice}
              <button
                onClick={() => setNotice("")}
                aria-label="Dismiss notification"
              >
                ×
              </button>
            </div>
          )}
          <div className="source-toolbar">
            <label>
              Data source{" "}
              <select
                aria-label="Workspace data source"
                value={mode}
                onChange={(e) => {
                  setBusy(-1);
                  replay.current = null;
                  setMode(e.target.value);
                }}
              >
                <option value="demo">Demonstration data</option>
                <option value="connected">Connected data · Layer B</option>
              </select>
            </label>
          </div>
          {mode === "connected" ? (
            <ConnectedWorkspace page={page} go={go} />
          ) : (
            <>
              <div className="toolbar">
                <select aria-label="Current agent">
                  <option>Customer Support Tool Agent</option>
                </select>
                <Badge tone="green">● Active · experiencing failures</Badge>
                <div className="spacer" />
                <select
                  aria-label="Date range"
                  value={range}
                  onChange={(e) => {
                    setRange(e.target.value);
                    setTraceLimit(50);
                    setNotice("Demo snapshot selected: " + e.target.value);
                  }}
                >
                  <option>7 days</option>
                  <option>24 hours</option>
                  <option>30 days</option>
                </select>
                <select
                  aria-label="Demonstration data state"
                  value={previewStatus}
                  onChange={(e) => setPreviewStatus(e.target.value)}
                >
                  <option value="success">Preview: populated</option>
                  <option value="loading">Preview: loading</option>
                  <option value="empty">Preview: empty</option>
                  <option value="error">Preview: connection error</option>
                  <option value="partial">Preview: partial snapshot</option>
                </select>
                <button onClick={() => setPreviewStatus("loading")}>
                  ↻ Refresh
                </button>
              </div>
              <p className="sync-meta">
                Demo source connected · Last synchronization: {lastSync}
              </p>
              <DataState
                status={previewStatus}
                onRetry={() => setPreviewStatus("loading")}
              >
                {page === "Overview" && (
                  <>
                    <div className="section-label">
                      EXECUTION HEALTH{" "}
                      <span>Compared with previous period · {range}</span>
                    </div>
                    <div className="kpis">
                      {kpis.map(([title, value, change], i) => (
                        <button
                          className="kpi"
                          key={title}
                          onClick={() => {
                            setFilter(i === 1 ? "Failed" : "All");
                            go(i === 5 ? "Failure Analysis" : "Trace Explorer");
                          }}
                        >
                          <span>{title}</span>
                          <strong>{value}</strong>
                          <div>
                            <b>{change}</b> vs previous
                          </div>
                          <svg
                            viewBox="0 0 160 25"
                            aria-label="Illustrative trend"
                          >
                            <path
                              d={trendPath(
                                chart.map((b) => b[fields[i]]),
                                160,
                                25,
                              )}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                            />
                          </svg>
                        </button>
                      ))}
                    </div>
                    <div className="grid-two">
                      <Panel
                        title="Execution overview"
                        subtitle="Successful, failed, and slow executions · illustrative"
                        action={<Badge>Last {range}</Badge>}
                      >
                        <div className="bar-chart">
                          {chart.map((b, i) => (
                            <div
                              key={i}
                              title={`${b.total} executions · ${b.failed} failed · ${b.slow} slow`}
                              style={{
                                height:
                                  Math.max(
                                    3,
                                    (b.total /
                                      Math.max(
                                        ...chart.map((x) => x.total),
                                        1,
                                      )) *
                                      100,
                                  ) + "%",
                              }}
                            >
                              <i
                                style={{
                                  height:
                                    (b.failed / (b.total || 1)) * 100 + "%",
                                }}
                              />
                              <b
                                style={{
                                  height: (b.slow / (b.total || 1)) * 100 + "%",
                                }}
                              />
                              <span>{b.label}</span>
                            </div>
                          ))}
                        </div>
                        <div className="legend">
                          ● Successful <span>● Failed</span> ◦ Slow
                        </div>
                      </Panel>
                      <Panel
                        title="Latency & cost analysis"
                        subtitle="Illustrative averages in seven time buckets"
                        action={
                          <select
                            aria-label="Chart metric"
                            value={chartMetric}
                            onChange={(e) => setChartMetric(e.target.value)}
                          >
                            <option>Latency</option>
                            <option>Cost</option>
                          </select>
                        }
                      >
                        <div className="line-chart">
                          <div className="chart-value">
                            {chartMetric === "Cost"
                              ? money(stats.cost / (stats.total || 1))
                              : stats.latency.toFixed(2) + "s"}{" "}
                            <small>
                              average{" "}
                              {chartMetric === "Cost" ? "cost" : "latency"}
                            </small>
                          </div>
                          <svg
                            viewBox="0 0 450 110"
                            role="img"
                            aria-label="Demonstration trend"
                          >
                            <path
                              d={trendPath(
                                chart.map((b) =>
                                  chartMetric === "Cost"
                                    ? b.cost / (b.total || 1)
                                    : b.latency,
                                ),
                              )}
                              fill="none"
                              stroke="#297c65"
                              strokeWidth="3"
                            />
                          </svg>
                        </div>
                      </Panel>
                    </div>
                    <div className="grid-two">
                      <Panel
                        title="Failure distribution"
                        subtitle={`${clusterRows.reduce((s, c) => s + c.count, 0)} categorized failures · ${stats.failed - clusterRows.reduce((s, c) => s + c.count, 0)} other failures`}
                      >
                        {clusterRows.map((c) => (
                          <div className="distribution" key={c.id}>
                            <span>{c.name}</span>
                            <meter
                              value={c.count}
                              max={Math.max(
                                ...clusterRows.map((c) => c.count),
                                1,
                              )}
                            />
                            <strong>{c.count}</strong>
                          </div>
                        ))}
                      </Panel>
                      <Panel
                        title="Recent activity"
                        subtitle="Your trace-to-fix feedback loop"
                      >
                        {state.activities.slice(0, 5).map((a, i) => (
                          <button
                            className="activity"
                            key={i}
                            onClick={() => openActivity(a)}
                          >
                            <span>◉</span>
                            <div>
                              {a}
                              <small>Demonstration workspace</small>
                            </div>
                            <span>↗</span>
                          </button>
                        ))}
                      </Panel>
                    </div>
                    <Panel
                      title="Recent failure clusters"
                      subtitle="Prioritized by frequency × cumulative execution cost"
                      action={
                        <button onClick={() => go("Failure Analysis")}>
                          View all failures →
                        </button>
                      }
                    >
                      {clusterTable}
                    </Panel>
                  </>
                )}
                {page === "Agents" && (
                  <AgentDetails
                    name="Customer Support Tool Agent"
                    description="Resolves customer support policy questions with a knowledge-base search tool. Demonstration agent."
                    model="Agnes · agnes-3.0-pro (illustrative)"
                    createdAt="2026-12-01T00:00:00Z"
                    config={state.versions.at(-1)?.config || baseline}
                    currentVersion={state.versions.at(-1)?.id || "v1.0"}
                    traces={scope.map((t) => ({
                      ...t,
                      steps: traceSteps(t).map((s) => ({
                        ...s,
                        step_type: s.type,
                        step_name:
                          s.type === "tool" ? "search_knowledge_base" : s.name,
                      })),
                    }))}
                    versions={[
                      {
                        id: "v1.0",
                        createdAt: "2026-12-01T00:00:00Z",
                        description: "Initial baseline",
                        status: "Approved",
                      },
                      ...state.versions.map((v) => ({
                        id: v.id,
                        createdAt: v.time,
                        description: v.comment || "Configuration correction",
                        score:
                          "Failing " +
                          v.evaluation.failing[0][1].toFixed(1) +
                          "% / sealed " +
                          v.evaluation.passing[0][1] +
                          "%",
                        status: "Approved",
                      })),
                    ]}
                    onTraces={() => {
                      setFilter("All");
                      go("Trace Explorer");
                    }}
                    onFailures={() => go("Failure Analysis")}
                    onHistory={() => go("Version History")}
                  />
                )}
                {page === "Trace Explorer" && (
                  <>
                    <div className="filters">
                      <input
                        aria-label="Search traces"
                        placeholder="Search trace ID or error…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                      <select
                        aria-label="Trace status"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                      >
                        {["All", "Successful", "Failed", "Slow"].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Error category"
                        value={errorType}
                        onChange={(e) => setErrorType(e.target.value)}
                      >
                        <option>All</option>
                        <option>Other</option>
                        {clusters.map((c) => (
                          <option key={c.id}>{c.name}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Sort traces"
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        <option value="time">Newest first</option>
                        <option value="latency">Highest latency</option>
                        <option value="cost">Highest cost</option>
                      </select>
                    </div>
                    <div className="split">
                      <Panel
                        title={`Execution traces · ${filtered.length}`}
                        subtitle="Filtered demonstration snapshot · load more rows below"
                      >
                        <div className="scroll">
                          <table>
                            <thead>
                              <tr>
                                <th>Trace / agent</th>
                                <th>Status</th>
                                <th>Latency</th>
                                <th>Tokens / cost</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filtered.slice(0, traceLimit).map((t) => (
                                <tr
                                  key={t.id}
                                  className={
                                    trace.id === t.id ? "active-row" : ""
                                  }
                                  onClick={() => setTrace(t)}
                                >
                                  <td>
                                    <button
                                      className="link"
                                      onClick={() => setTrace(t)}
                                    >
                                      {t.id}
                                    </button>
                                    <small>{t.agent}</small>
                                    <small>{t.time}</small>
                                  </td>
                                  <td>
                                    <Badge tone={t.failed ? "red" : "green"}>
                                      {t.failed ? "Failed" : "Success"}
                                    </Badge>
                                    <small>{t.failed ? t.category : "—"}</small>
                                  </td>
                                  <td>{t.latency}s</td>
                                  <td>
                                    {t.tokens}
                                    <small>{money(t.cost)}</small>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {filtered.length > traceLimit && (
                            <button
                              onClick={() => setTraceLimit((n) => n + 50)}
                            >
                              Load 50 more traces (
                              {filtered.length - traceLimit} remaining)
                            </button>
                          )}
                          {!filtered.length && (
                            <Empty>No traces match these filters.</Empty>
                          )}
                        </div>
                      </Panel>
                      <Panel
                        title={trace.id}
                        subtitle={`${trace.time} · ${trace.latency}s · ${trace.tokens} tokens · ${money(trace.cost)}`}
                      >
                        {!filtered.some((t) => t.id === trace.id) && (
                          <p className="notice">
                            Pinned trace is outside the current filters. Choose
                            a listed trace to inspect the current view.
                          </p>
                        )}
                        <div className="actions">
                          <button
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(trace.id);
                                setNotice("Trace ID copied");
                              } catch {
                                setNotice("Copy this ID: " + trace.id);
                              }
                            }}
                          >
                            Copy ID
                          </button>
                          <button onClick={() => setRaw(!raw)}>
                            View raw trace
                          </button>
                        </div>
                        {raw ? (
                          <pre>{JSON.stringify(trace, null, 2)}</pre>
                        ) : (
                          <>
                            <details open>
                              <summary>
                                Agent execution ·{" "}
                                {trace.failed ? "Failed" : "Complete"}
                              </summary>
                              {traceSteps(trace).map((item) => (
                                <details
                                  key={item.name}
                                  open={step === item.name}
                                  className={
                                    item.status === "Failed"
                                      ? "failed-step"
                                      : item.context
                                        ? "context-step"
                                        : ""
                                  }
                                >
                                  <summary
                                    onClick={(e) => {
                                      e.preventDefault();
                                      setStep(
                                        step === item.name ? "" : item.name,
                                      );
                                    }}
                                  >
                                    ↳ {item.name} · {item.status}
                                    {item.context ? " · " + item.context : ""}
                                  </summary>
                                  <dl>
                                    <dt>Type</dt>
                                    <dd>{item.type}</dd>
                                    <dt>Input</dt>
                                    <dd>{item.input}</dd>
                                    <dt>Output</dt>
                                    <dd>{item.output}</dd>
                                    <dt>Error</dt>
                                    <dd>{item.error}</dd>
                                    <dt>Latency / tokens / cost</dt>
                                    <dd>
                                      {item.latency.toFixed(2)}s / {item.tokens}{" "}
                                      / {money(item.cost)}
                                    </dd>
                                  </dl>
                                </details>
                              ))}
                            </details>
                          </>
                        )}
                        {trace.failed &&
                          clusters.some((c) => c.name === trace.category) && (
                            <button
                              onClick={() =>
                                investigate(
                                  clusters.find(
                                    (c) => c.name === trace.category,
                                  ),
                                )
                              }
                            >
                              Open related failure cluster ↗
                            </button>
                          )}
                        <small>
                          Personal data is redacted in all demonstration trace
                          fields.
                        </small>
                      </Panel>
                    </div>
                  </>
                )}
                {page === "Failure Analysis" && (
                  <>
                    <div className="stats panel">
                      <span>{stats.failed} failed traces</span>
                      <span>4 clusters</span>
                      <span>
                        {
                          Object.values(workspace.works).filter(
                            (w) => !w.diagnosis,
                          ).length
                        }{" "}
                        undiagnosed
                      </span>
                      <span>
                        {
                          Object.values(workspace.works).filter(
                            (w) => w.status !== "Monitoring",
                          ).length
                        }{" "}
                        proposed fixes
                      </span>
                    </div>
                    <Panel
                      title="Failure clusters"
                      subtitle="Ranked by frequency × cumulative cost"
                    >
                      {clusterTable}
                    </Panel>
                    <div className="grid-two">
                      <Panel
                        title={cluster.name}
                        subtitle={`${cluster.id} · ${cluster.count} occurrences · ${money(cluster.cost)} cumulative cost`}
                      >
                        <p>
                          A recurring failure in {cluster.step.toLowerCase()}{" "}
                          prevents the agent from completing customer support
                          requests.
                        </p>
                        <h3>Observed trace evidence</h3>
                        <p>
                          {cluster.count} traces share this error category. The
                          same execution step fails repeatedly.
                        </p>
                        {scope
                          .filter(
                            (t) => t.failed && t.category === cluster.name,
                          )
                          .slice(0, 3)
                          .map((t) => (
                            <button
                              className="activity"
                              key={t.id}
                              onClick={() => {
                                setTrace(t);
                                go("Trace Explorer");
                              }}
                            >
                              {t.id} · {cluster.step} · {t.latency}s ·{" "}
                              {money(t.cost)} ↗
                            </button>
                          ))}
                        {!scope.some(
                          (t) => t.failed && t.category === cluster.name,
                        ) && (
                          <Empty>
                            No representative failures in this date range.
                            Select a wider date range.
                          </Empty>
                        )}
                        <button
                          className="primary"
                          disabled={!cluster.count}
                          onClick={diagnose}
                        >
                          Generate demo diagnosis
                        </button>
                      </Panel>
                      <Panel
                        title="AI diagnosis"
                        subtitle="Illustrative Agnes 3.0 Pro conclusion · separate from observed evidence"
                      >
                        {state.diagnosis ? (
                          <>
                            <Badge>Confidence: 89% · illustrative</Badge>
                            <p>
                              Expected improvement: fewer{" "}
                              {diagnosisDetails.fault.toLowerCase()} failures
                              while preserving sealed passing behavior.
                            </p>
                            <h3>{diagnosisDetails.root}</h3>
                            <p>{diagnosisDetails.reason}</p>
                            <Badge>{diagnosisDetails.fault}</Badge>
                            <dl>
                              <dt>Affected component</dt>
                              <dd>{diagnosisDetails.component}</dd>
                              <dt>Recommended correction</dt>
                              <dd>{diagnosisDetails.correction}</dd>
                              <dt>Patch category</dt>
                              <dd>{diagnosisDetails.patch}</dd>
                              <dt>Supporting evidence</dt>
                              <dd>
                                {cluster.id} · representative redacted traces
                              </dd>
                            </dl>
                            <button className="primary" onClick={propose}>
                              Propose patch →
                            </button>
                          </>
                        ) : (
                          <Empty>
                            Generate a diagnosis to inspect the proposed
                            correction.
                          </Empty>
                        )}
                      </Panel>
                    </div>
                  </>
                )}
                {page === "Optimization Workspace" && viewedOptimization && (
                  <Panel
                    title={viewedOptimization + " · Historical optimization"}
                    subtitle="Read-only retained proposal and replay evidence"
                  >
                    {optimizationEvidence ? (
                      <>
                        <p>
                          Baseline {optimizationEvidence.baselineVersion} ·
                          Cluster {optimizationEvidence.clusterId} · Report{" "}
                          {optimizationEvidence.id}
                        </p>
                        <ConfigDiff
                          before={JSON.stringify(
                            optimizationEvidence.baselineConfig || baseline,
                            null,
                            2,
                          )}
                          after={optimizationEvidence.draft}
                        />
                        {optimizationEvidence.seeds && (
                          <button
                            onClick={() => {
                              setViewedReport(optimizationEvidence.id);
                              go("Evaluations");
                            }}
                          >
                            Open original evaluation →
                          </button>
                        )}
                      </>
                    ) : (
                      <Empty>No retained evidence for this optimization.</Empty>
                    )}
                    <button onClick={() => setViewedOptimization("")}>
                      Open current cluster draft
                    </button>
                  </Panel>
                )}
                {page === "Optimization Workspace" && !viewedOptimization && (
                  <>
                    <div className="pipeline">
                      {[
                        "Monitoring",
                        "Triage",
                        "Diagnosis",
                        "Patch Proposed",
                        "Verification",
                        "Awaiting Approval",
                        "Approved",
                        "Version Written",
                      ].map((s) => (
                        <span
                          key={s}
                          className={state.status === s ? "current" : ""}
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                    <Panel
                      title={state.id + " · Configuration correction"}
                      subtitle={`Customer Support Tool Agent · ${cluster.id} · ${state.baselineVersion} → v1.${state.versions.length + 1}`}
                    >
                      <Badge>{state.status}</Badge>
                      <p>
                        Root cause: {diagnosisDetails.root}. Affected component:{" "}
                        {diagnosisDetails.component}. Supporting evidence:{" "}
                        {cluster.id}. Diagnosis confidence: 89% (illustrative).
                      </p>
                      <div className="actions">
                        <button onClick={propose}>Regenerate proposal</button>
                        <button
                          onClick={() =>
                            update(
                              {
                                draft: JSON.stringify(
                                  state.baselineConfig || baseline,
                                  null,
                                  2,
                                ),
                                evaluation: null,
                              },
                              "Draft reverted to baseline",
                            )
                          }
                        >
                          Revert modifications
                        </button>
                      </div>
                    </Panel>
                    <Panel
                      title="Configuration diff"
                      subtitle="System prompt · Tool description · Retry policy"
                    >
                      <div className="diff">
                        <div>
                          <h3>Baseline · {state.baselineVersion}</h3>
                          <pre>
                            {JSON.stringify(
                              state.baselineConfig || baseline,
                              null,
                              2,
                            )}
                          </pre>
                        </div>
                        <div>
                          <h3>Proposed configuration · editable JSON</h3>
                          <textarea
                            aria-label="Proposed configuration"
                            value={state.draft}
                            onChange={(e) =>
                              update({
                                draft: e.target.value,
                                evaluation: null,
                                status: "Patch Proposed",
                              })
                            }
                          />
                        </div>
                      </div>
                      <ConfigDiff
                        before={JSON.stringify(
                          state.baselineConfig || baseline,
                          null,
                          2,
                        )}
                        after={state.draft}
                      />
                      <p>
                        Change summary: {diagnosisDetails.correction} Category:{" "}
                        {diagnosisDetails.patch}. Your edited draft is shown in
                        the diff above.
                      </p>
                      <button
                        onClick={() => {
                          try {
                            validateDraft(state.draft);
                            setDraftError("");
                            update({}, "Draft saved locally");
                            setWorkspace((s) =>
                              rememberProposal(s, s.works[cluster.id]),
                            );
                          } catch {
                            setDraftError(
                              "Invalid JSON. Correct the configuration before saving.",
                            );
                          }
                        }}
                      >
                        Save draft
                      </button>
                      {draftError && (
                        <p role="alert" className="error">
                          {draftError}
                        </p>
                      )}
                    </Panel>
                    <div className="grid-two">
                      <Panel
                        title="Failing dataset"
                        subtitle={`Source: ${cluster.id}`}
                      >
                        <strong>100 test cases</strong>
                        <p>
                          FAIL-001 through FAIL-100 · cluster-specific support
                          requests.
                        </p>
                      </Panel>
                      <Panel
                        title="Sealed passing dataset"
                        subtitle="Protected regression cases"
                      >
                        <strong>50 sealed cases</strong>
                        <p>
                          Expected behavior: preserve correct routing, valid
                          arguments, required fields, and execution limits. Case
                          contents stay sealed.
                        </p>
                      </Panel>
                    </div>
                    <Panel
                      title="Replay verification"
                      subtitle={`Seeds: ${state.settings.seeds} · Execution limit: ${state.settings.cap}`}
                    >
                      <p>
                        Demo replay applies transparent configuration fixtures
                        to your baseline and edited draft. Scores are
                        illustrative; no agent or model is executed.
                      </p>
                      <button
                        className="primary"
                        disabled={
                          previewStatus !== "success" ||
                          busy >= 0 ||
                          !state.diagnosis
                        }
                        onClick={evaluate}
                      >
                        {busy >= 0
                          ? "Running demonstration…"
                          : "Start demo replay evaluation"}
                      </button>
                      {busy >= 0 && (
                        <ol>
                          {stages.map((s, i) => (
                            <li key={s}>
                              {i < busy ? "✓" : i === busy ? "◉" : "○"} {s}
                            </li>
                          ))}
                        </ol>
                      )}
                    </Panel>
                  </>
                )}
                {page === "Evaluations" && (
                  <Panel
                    title="Evaluation archive"
                    subtitle="Reports retain their original configuration and review evidence"
                  >
                    <select
                      aria-label="Select evaluation report"
                      value={state.evaluation?.id || ""}
                      onChange={(e) => setViewedReport(e.target.value)}
                    >
                      <option value="">Current cluster report</option>
                      {workspace.evaluations.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.id} · {e.optimizationId} · {e.clusterId}
                        </option>
                      ))}
                    </select>
                  </Panel>
                )}
                {page === "Evaluations" &&
                  (!state.evaluation ? (
                    <Panel title="No current evaluation">
                      <Empty>
                        Run a replay from the Optimization Workspace to compare
                        the proposed configuration.
                      </Empty>
                      <button onClick={() => go("Optimization Workspace")}>
                        Open workspace →
                      </button>
                    </Panel>
                  ) : (
                    <>
                      <Panel
                        title={state.evaluation.id + " · Replay comparison"}
                        subtitle={`Baseline ${state.evaluation.baselineVersion} · ${state.evaluation.optimizationId} · 150 test cases · ${state.evaluation.seeds.length} seeds`}
                      >
                        <Badge tone="green">Demonstration completed</Badge>
                        {state.evaluation.fixtureVersion!==2&&<p role="status" className="notice">Legacy demo fixture report. Re-run replay for corrected check-count consistency; this historical record is preserved.</p>}
                        <div className="stats">
                          <span>
                            Failing pass rate +
                            {(
                              state.evaluation.stats.patched.mean -
                              state.evaluation.stats.baseline.mean
                            ).toFixed(1)}{" "}
                            pp
                          </span>
                          <span>
                            Sealed passing:{" "}
                            {state.evaluation.gates.noRegression
                              ? "no regression"
                              : "regression detected"}
                          </span>
                          <span>
                            Redaction:{" "}
                            {state.evaluation.gates.redaction
                              ? "passed"
                              : "failed"}{" "}
                            (illustrative)
                          </span>
                        </div>
                      </Panel>
                      <Panel
                        title="Failing dataset"
                        subtitle="Illustrative measurements; not evidence from a live run"
                      >
                        {comparison(state.evaluation.failing)}
                      </Panel>
                      <Panel
                        title="Sealed passing dataset"
                        subtitle="Reported independently from failing cases"
                      >
                        {comparison(state.evaluation.passing)}
                      </Panel>
                      <Panel
                        title="Multi-seed comparison"
                        subtitle="Seed-specific illustrative results · population standard deviation"
                      >
                        <SeedComparison rows={state.evaluation.perSeed} />
                        <table>
                          <thead>
                            <tr>
                              <th>Seed</th>
                              <th>Baseline</th>
                              <th>Patched</th>
                            </tr>
                          </thead>
                          <tbody>
                            {state.evaluation.perSeed.map((s) => (
                              <tr key={s.seed}>
                                <td>{s.seed}</td>
                                <td>{s.baseline}%</td>
                                <td>{s.patched}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {Object.entries(state.evaluation.stats).map(
                          ([name, s]) => (
                            <p key={name}>
                              {name}: mean {s.mean.toFixed(2)}% · std{" "}
                              {s.std.toFixed(2)} · min {s.min}% · max {s.max}%
                            </p>
                          ),
                        )}
                      </Panel>
                      <div className="grid-two">
                        <Panel
                          title="Deterministic checks"
                          subtitle="Illustrative counts · 100 failing cases per seed · aggregate counts"
                        >
                          <table>
                            <thead>
                              <tr>
                                <th>Check</th>
                                <th>Baseline pass / fail</th>
                                <th>Patched pass / fail</th>
                              </tr>
                            </thead>
                            <tbody>
                              {state.evaluation.checks.map((c) => (
                                <tr key={c.name}>
                                  <td>{c.name}</td>
                                  <td>
                                    {c.baseline} / {c.total - c.baseline} (
                                    {((c.baseline / c.total) * 100).toFixed(1)}
                                    %)
                                  </td>
                                  <td>
                                    {c.patched} / {c.total - c.patched} (
                                    {((c.patched / c.total) * 100).toFixed(1)}%)
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </Panel>
                        <Panel
                          title="LLM judge scores"
                          subtitle="Secondary, illustrative scores; separate from deterministic checks"
                        >
                          {state.evaluation.judge ? (
                            <>
                              <p>Answer relevance: 4.6 / 5</p>
                              <p>Answer completeness: 4.5 / 5</p>
                              <p>Instruction following: 4.7 / 5</p>
                              <Badge>No live model call performed</Badge>
                            </>
                          ) : (
                            <Empty>
                              LLM judge disabled in evaluation settings.
                            </Empty>
                          )}
                        </Panel>
                      </div>
                      <Panel
                        title="Evaluated configuration"
                        subtitle={
                          state.evaluation.optimizationId +
                          " · " +
                          state.evaluation.createdAt
                        }
                      >
                        <ConfigDiff
                          before={JSON.stringify(
                            state.evaluation.baselineConfig || baseline,
                            null,
                            2,
                          )}
                          after={state.evaluation.draft}
                        />
                      </Panel>
                      <Panel
                        title="Acceptance conditions"
                        subtitle="A human decision is required"
                      >
                        <p>
                          {state.evaluation.gates.improvement ? "✓" : "✕"}{" "}
                          Failing dataset improves
                        </p>
                        <p>
                          {state.evaluation.gates.noRegression ? "✓" : "✕"}{" "}
                          Sealed passing dataset does not regress
                        </p>
                        <p>
                          {state.evaluation.gates.deterministic ? "✓" : "✕"}{" "}
                          Deterministic checks reported
                        </p>
                        <p>
                          {state.evaluation.gates.redaction ? "✓" : "✕"}{" "}
                          Redaction checks passed
                        </p>
                        <p>
                          These conditions describe the demonstration report
                          only. If any condition fails, approval is blocked.
                          Change the draft and run replay again.
                        </p>
                        <label>
                          Reviewer
                          <input
                            value={reviewer}
                            onChange={(e) => setReviewer(e.target.value)}
                            placeholder="Your name"
                          />
                        </label>
                        <label>
                          Reviewer comment
                          <textarea
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            placeholder="Optional review notes"
                          />
                        </label>
                        <div className="actions">
                          <button
                            className="primary"
                            disabled={
                              !eligible ||
                              !reviewer.trim() ||
                              state.status === "Version Written"
                            }
                            ref={reviewButton}
                            onClick={() => {
                              setReviewAction("approve");
                              setDialog(true);
                            }}
                          >
                            Approve patch
                          </button>
                          <button
                            disabled={
                              previewStatus !== "success" ||
                              !currentReview ||
                              !reviewer.trim()
                            }
                            onClick={() => {
                              setReviewAction("request_changes");
                              setDialog(true);
                            }}
                          >
                            Request changes
                          </button>
                          <button
                            disabled={
                              previewStatus !== "success" ||
                              !currentReview ||
                              !reviewer.trim()
                            }
                            onClick={() => {
                              setReviewAction("reject");
                              setDialog(true);
                            }}
                          >
                            Reject patch
                          </button>
                        </div>
                      </Panel>
                    </>
                  ))}
                {page === "Version History" && (
                  <>
                    <Panel
                      title="Review decisions"
                      subtitle="Includes requests for changes and rejected proposals"
                    >
                      {workspace.decisions.length ? (
                        workspace.decisions.map((d) => (
                          <p key={d.id}>
                            {d.id} · {d.action} · {d.reviewer}
                            <small>
                              {d.optimizationId} · {d.evaluationId} · {d.time}
                            </small>
                            {d.comment}
                          </p>
                        ))
                      ) : (
                        <Empty>No review decisions yet.</Empty>
                      )}
                    </Panel>
                    <Panel
                      title="Configuration versions"
                      subtitle="Human decisions and configuration lineage"
                      action={
                        <select
                          aria-label="Sort versions"
                          value={versionSort}
                          onChange={(e) => setVersionSort(e.target.value)}
                        >
                          <option value="newest">Newest first</option>
                          <option value="oldest">Oldest first</option>
                          <option value="reviewer">Reviewer</option>
                        </select>
                      }
                    >
                      <table>
                        <thead>
                          <tr>
                            <th>Version</th>
                            <th>Previous</th>
                            <th>Change</th>
                            <th>Review</th>
                            <th>Write-back</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>
                              v1.0<small>01 Dec 2026</small>
                            </td>
                            <td>—</td>
                            <td>Initial baseline</td>
                            <td>Approved</td>
                            <td>Demo baseline</td>
                          </tr>
                          {[...state.versions]
                            .sort((a, b) =>
                              versionSort === "reviewer"
                                ? a.reviewer.localeCompare(b.reviewer)
                                : (versionSort === "oldest" ? 1 : -1) *
                                  a.time.localeCompare(b.time),
                            )
                            .map((v) => (
                              <tr key={v.id}>
                                <td>
                                  {v.id}
                                  <small>{v.time}</small>
                                </td>
                                <td>{v.previous}</td>
                                <td>
                                  {v.patchCategory ||
                                    diagnosisFor(v.clusterId)?.patch ||
                                    "Configuration correction"}
                                  <small>{v.comment}</small>
                                  <button
                                    onClick={() => {
                                      setCluster(
                                        clusters.find(
                                          (c) => c.id === v.clusterId,
                                        ),
                                      );
                                      setViewedOptimization(v.optimizationId);
                                      go("Optimization Workspace");
                                    }}
                                  >
                                    {v.optimizationId} ↗
                                  </button>
                                </td>
                                <td>
                                  {v.reviewer}
                                  <small>
                                    Approved · failing{" "}
                                    {v.evaluation.failing[0][1].toFixed(1)}% /
                                    sealed {v.evaluation.passing[0][1]}%
                                  </small>
                                  <button
                                    onClick={() => {
                                      setViewedReport(v.evaluation.id);
                                      go("Evaluations");
                                    }}
                                  >
                                    {v.evaluation.id} ↗
                                  </button>
                                </td>
                                <td>
                                  <Badge>Simulated · not sent</Badge>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                      {!state.versions.length && (
                        <Empty>
                          No approved changes yet. Complete a replay and human
                          review to create a demo version.
                        </Empty>
                      )}
                    </Panel>
                    {state.versions.length > 0 && (
                      <Panel title="Compare configuration versions">
                        <div className="actions">
                          <select
                            aria-label="Compare from version"
                            value={fromVersion}
                            onChange={(e) => setFromVersion(e.target.value)}
                          >
                            {[{ id: "v1.0" }, ...state.versions].map((v) => (
                              <option key={v.id}>{v.id}</option>
                            ))}
                          </select>
                          <select
                            aria-label="Compare to version"
                            value={toVersion || state.versions.at(-1).id}
                            onChange={(e) => setToVersion(e.target.value)}
                          >
                            {[{ id: "v1.0" }, ...state.versions].map((v) => (
                              <option key={v.id}>{v.id}</option>
                            ))}
                          </select>
                        </div>
                        <ConfigDiff
                          before={JSON.stringify(
                            state.versions.find((v) => v.id === fromVersion)
                              ?.config || baseline,
                            null,
                            2,
                          )}
                          after={JSON.stringify(
                            state.versions.find(
                              (v) =>
                                v.id ===
                                (toVersion || state.versions.at(-1).id),
                            )?.config || baseline,
                            null,
                            2,
                          )}
                        />
                        <h3>Playbook</h3>
                        {state.playbook.map((rule) => (
                          <p key={rule.id}>
                            {rule.id} · {rule.text}
                            <small>
                              {rule.versionId} · {rule.evaluationId} ·{" "}
                              {rule.clusterId}
                            </small>
                          </p>
                        ))}
                      </Panel>
                    )}
                  </>
                )}
                {page === "Integrations" && (
                  <div className="grid-two">
                    {["Langfuse", "LangSmith / Traceport"].map((name, i) => (
                      <Panel
                        key={name}
                        title={name}
                        subtitle={
                          i
                            ? "Optional integration · unavailable in this prototype"
                            : "Trace ingestion, retrieval, prompt versions, evaluation scores"
                        }
                      >
                        <Badge tone={state.integration && !i ? "green" : ""}>
                          {i
                            ? "Unavailable"
                            : state.integration
                              ? "Demo connection configured"
                              : "Disconnected"}
                        </Badge>
                        <p>
                          {i
                            ? "Trace retrieval, execution inspection, external references. This integration is not required."
                            : "No credentials are collected by the prototype. Configure the Layer B backend for live Langfuse access."}
                        </p>
                        <p>
                          Last synchronization:{" "}
                          {state.integration && !i
                            ? "simulated snapshot · 26 Dec 2026"
                            : "Never"}
                        </p>
                        <div className="actions">
                          <button
                            disabled={!!i}
                            onClick={() =>
                              update(
                                { integration: !state.integration },
                                state.integration
                                  ? "Demo integration disconnected"
                                  : "Demo integration connected",
                              )
                            }
                          >
                            {state.integration && !i
                              ? "Disconnect"
                              : "Connect demo"}
                          </button>
                          <button
                            disabled={!!i}
                            onClick={() =>
                              setNotice(
                                state.integration
                                  ? "Demo connection test passed. No external request was sent."
                                  : "Configure the demo connection first.",
                              )
                            }
                          >
                            Test connection
                          </button>
                        </div>
                      </Panel>
                    ))}
                  </div>
                )}
                {page === "Settings" && (
                  <>
                    <Panel title="Evaluation settings">
                      <label>
                        Replay seeds (comma separated)
                        <input
                          value={state.settings.seeds}
                          onChange={(e) =>
                            update({
                              settings: {
                                ...state.settings,
                                seeds: e.target.value,
                              },
                            })
                          }
                        />
                      </label>
                      <label>
                        Maximum execution steps
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={state.settings.cap}
                          onChange={(e) =>
                            update({
                              settings: {
                                ...state.settings,
                                cap: Number(e.target.value),
                              },
                            })
                          }
                        />
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={state.settings.judge}
                          onChange={(e) =>
                            update({
                              settings: {
                                ...state.settings,
                                judge: e.target.checked,
                              },
                            })
                          }
                        />{" "}
                        Include secondary LLM judge
                      </label>
                      <p>
                        Dataset: 100 failing / 50 sealed passing cases.
                        Deterministic checks are always required.
                      </p>
                    </Panel>
                    <div className="grid-two">
                      <Panel title="Privacy & redaction">
                        <Badge tone="green">Enabled · demonstration</Badge>
                        <p>
                          Personal identifiers, tokens, and credentials are
                          redacted. Sensitive fields: email, phone, API keys,
                          authorization.
                        </p>
                        <button
                          onClick={() =>
                            setNotice(
                              "Demo redaction test: email [REDACTED] · token [REDACTED] · passed",
                            )
                          }
                        >
                          Run demo redaction test
                        </button>
                      </Panel>
                      <Panel title="Approval settings">
                        <p>Human approval: required</p>
                        <p>Version write-back: simulated only</p>
                        <p>Evaluation and redaction gates: required</p>
                      </Panel>
                    </div>
                    <Panel title="Agent & platform information">
                      <p>Default model: Agnes 3.0 Pro (illustrative route)</p>
                      <p>
                        Execution limit: {state.settings.cap} · Retry count: 2
                      </p>
                      <p>
                        AGNES prototype v1.0 · Backend: demo mode · Trace
                        ingestion: illustrative snapshot
                      </p>
                      <button
                        onClick={() => {
                          if (
                            confirm(
                              "Reset all local demo drafts, evaluations, and approved versions?",
                            )
                          ) {
                            setLoadError("");
                            setBusy(-1);
                            replay.current = null;
                            setViewedReport("");
                            setWorkspace(createWorkspace());
                            setNotice("Demo reset");
                          }
                        }}
                      >
                        Reset demonstration
                      </button>
                    </Panel>
                  </>
                )}
              </DataState>
            </>
          )}
          <footer>
            AGNES <span>Trace → understand → improve</span>
            <span>
              {mode === "demo"
                ? "Demonstration data · stored in this browser"
                : "Layer B service · persisted records"}
            </span>
          </footer>
        </main>
      </div>
      {dialog && (
        <div className="modal-backdrop">
          <div
            ref={modalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="approval-title"
            className="modal"
          >
            <Badge>HUMAN REVIEW</Badge>
            <h2 id="approval-title">
              {reviewAction === "approve"
                ? "Approve configuration change?"
                : reviewAction === "reject"
                  ? "Reject this patch?"
                  : "Request changes to this patch?"}
            </h2>
            {reviewAction === "approve" ? (
              <>
                <p>
                  This demonstration creates a local configuration version,
                  stores the illustrative evaluation, and adds a Playbook entry.
                </p>
                <p>
                  Demo approval simulates Langfuse write-back. No data is sent
                  externally from this demonstration.
                </p>
              </>
            ) : (
              <p>
                This records your{" "}
                {reviewAction === "reject"
                  ? "rejection"
                  : "request for changes"}{" "}
                with the reviewer comment. No configuration version or external
                write-back is created.
              </p>
            )}
            <div className="actions">
              <button onClick={() => setDialog(false)}>Cancel</button>
              <button className="primary" onClick={() => decide(reviewAction)}>
                {reviewAction === "approve"
                  ? "Confirm demo approval"
                  : "Confirm reviewer decision"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(
  <WorkspaceBoundary>
    <App />
  </WorkspaceBoundary>,
);
