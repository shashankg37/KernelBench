import NavButton from '../NavButton';
import { useRef } from 'react';
import { useOverview, RunTable, OpenRun, icon, date, speed } from './overview-data';

export default function Dashboard({ initial }) {
  const data = useOverview(initial, 'overview');
  const { overview, rows, filter, setFilter, sort, setSort, query, setQuery } = data;
  const activity = useRef(null);
  const latest = overview?.runs.find(run => run.verified_kernels > 0);
  const steps = latest ? [['PyTorch input', true], [latest.generated ? 'Triton generated' : 'Candidate submitted', true], ['GPU verified', true], ['Approved', latest.approved]] : [];
  const checks = data.readiness?.checks ?? {};
  const backend = checks.execution_backend ?? {};
  const target = checks[{ colab_cli: 'colab_cli_t4', colab: 'colab_t4', modal: 'modal_sandbox' }[backend.selected]] ?? {};
  const runner = { colab_cli: 'Colab CLI', colab: 'Google Colab', modal: 'Modal sandbox' }[backend.selected];
  function showActivity(metric) {
    setFilter(metric === 'verified' ? 'verified' : 'all');
    setSort(metric === 'speedup' ? 'speedup' : 'recent');
    activity.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  return <>
    <NavButton className={"skip-link"} href={"#main"}>{"Skip to content"}</NavButton>
    <main id={"main"}>
      <div className={"page-heading"}>
        <div>

          <h1>{"Optimization overview"}</h1>
        </div>
        <NavButton className={"primary"} href={"/workbench/setup"}>
          <svg aria-hidden={"true"}>
            <use href={"/workbench/dashboard-icons.svg#plus"} />
          </svg>
          {"New optimization"}
        </NavButton>
      </div>
      <section className="beginner-intro"><h2>Your next optimization</h2><p>Start with a PyTorch operator. KernelBench generates alternatives, tests them on a GPU, and records the result for your review.</p><div className="beginner-actions"><NavButton className="primary" href="/workbench/setup">Start an optimization</NavButton>{overview?.runs[0] && <NavButton href={'/workbench/candidates?run='+encodeURIComponent(overview.runs[0].run_id)}>Continue latest optimization</NavButton>}</div></section>
      {overview?.runs.length ? <section><h2>Recent optimizations</h2><RunTable data={data}/></section> : !data.loading && <p>{overview ? 'No optimizations yet. Start with an example operator to see your first result here.' : 'Run data is unavailable. Check the connection or try refreshing.'}</p>}
      <details className="overview-details"><summary>System metrics, activity and GPU runner details</summary>
      <section className={"metrics"} aria-label={"System metrics"}>
        <button className={"metric"} data-metric="runs" onClick={() => showActivity("runs")}>
          <span className={"metric-label"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#layers"} />
            </svg>
            {"Total optimization runs"}
          </span>
          <strong id="stat-runs">{overview?.total_runs ?? "—"}</strong>
          <span className={"metric-note"}>{"All recorded runs"}</span>

        </button>
        <button className={"metric"} data-metric="verified" onClick={() => showActivity("verified")}>
          <span className={"metric-label"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#shield"} />
            </svg>
            {"Verified kernels"}
          </span>
          <strong id="stat-verified">{overview?.verified_kernels ?? "—"}</strong>
          <span className={"metric-note"}>{"Passed GPU verification"}</span>

        </button>
        <button className={"metric"} data-metric="speedup" onClick={() => showActivity("speedup")}>
          <span className={"metric-label"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#bolt"} />
            </svg>
            {"Mean speedup"}
          </span>
          <strong id="stat-speedup">{speed(overview?.average_speedup)}</strong>
          <span className={"metric-note"}>{"Across verified shape benchmarks"}</span>

        </button>
        <button className={"metric"} data-metric="correctness" onClick={() => showActivity("correctness")}>
          <span className={"metric-label"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#check"} />
            </svg>
            {"Correctness pass rate"}
          </span>
          <strong id="stat-correctness">{Number.isFinite(overview?.correctness_pass_rate) ? Number(overview.correctness_pass_rate.toFixed(1)) + "%" : "—"}</strong>
          <span className={"metric-note"} id={"correctness-detail"}>{overview ? `${overview.checks_passed} / ${overview.checks_total} completed checks passed` : 'Completed correctness checks'}</span>

        </button>
      </section>
      {overview?.runs.some(r=>r.best_speedup>0) && <section className="performance-history" aria-labelledby="history-title"><div className="section-heading"><h2 id="history-title">Verified performance by run</h2><NavButton href={ '/workbench/candidates?run=' + encodeURIComponent(overview.runs[0].run_id)}>Continue latest run</NavButton></div><p>Peak measured speedup for each verified run. A value above 1× exceeds the PyTorch baseline.</p>{overview.runs.filter(r=>r.best_speedup>0).slice(0,8).map(r=><a className="performance-row" key={r.run_id} href={'/workbench/evaluation?run='+encodeURIComponent(r.run_id)}><span>{r.operator_id}</span><meter min={0} max={Math.max(1,...overview.runs.map(x=>x.best_speedup ?? 0))} value={r.best_speedup}>{r.best_speedup}×</meter><strong>{speed(r.best_speedup)}</strong></a>)}</section>}
      <div className={"overview-grid"}>
        <section className={"panel activity-panel"} id="activity" ref={activity}>
          <div className={"panel-heading"}>
            <div>

              <h2>{"Recent Optimization Activity"}</h2>
            </div>
            <span className={"live-label" + (!data.connected && !data.loading && !overview ? " unavailable" : "")}>
              <i />
              {data.connected ? ' LIVE LEDGER' : overview ? ' SAVED SNAPSHOT' : data.loading ? ' CONNECTING' : ' UNAVAILABLE'}
            </span>
          </div>
          <div className={"activity-toolbar"}>
            <div className={"filters"} role={"group"} aria-label={"Filter recent activity"}>
              <button data-filter="all" aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setSort("recent"); }}>{"All activity"}</button>
              <button data-filter="verified" aria-pressed={filter === "verified"} onClick={() => { setFilter("verified"); setSort("recent"); }}>{"Verified"}</button>
              <button data-filter="attention" aria-pressed={filter === "attention"} onClick={() => { setFilter("attention"); setSort("recent"); }}>{"Needs attention"}</button>
            </div>
            <span id={"sort-label"}>{sort === 'speedup' ? 'Peak speedup first' : 'Latest activity first'}</span>
          </div>
          <RunTable data={data} />
          <div id={"latest-run"} className="latest-run" hidden={!latest}>
            <div className={"latest-title"}>
              <svg aria-hidden={"true"}>
                <use href={"/workbench/dashboard-icons.svg#check"} />
              </svg>
              {" Latest verified run"}
            </div>
            <ol id="workflow-track" className="workflow-track">{steps.map(([label, done]) => <li key={label} className={done ? undefined : "pending"}>{icon(done ? "check" : "clock")}<span>{label}</span></li>)}</ol>
            <p id="latest-detail">{latest && `${latest.operator_id} , ${speed(latest.best_speedup)} peak measured speedup , ${latest.verified_kernels} verified kernels`}</p>
          </div>
          <div className={"panel-footer"}>
            <span id="activity-count" role="status">{overview && `Showing ${rows.length} of ${overview.total_runs} runs`}</span>
            <NavButton href={"/workbench/runs"}>{"View all optimization runs "}</NavButton>
          </div>
        </section>
        <aside className={"support-column"}>
          <section className={"panel gpu-panel"} id={"gpu"}>

            <div className={"panel-heading"}>
              <h2>
                <svg aria-hidden={"true"}>
                  <use href={"/workbench/dashboard-icons.svg#chip"} />
                </svg>
                {" GPU runner"}
              </h2>
              <span className={`badge ${backend.configured ? "success" : "warning"}`} id="gpu-badge">{data.loading ? "Checking" : !data.readiness ? "Offline" : backend.configured ? "Configured" : "Setup required"}</span>
            </div>
            <dl className={"runner-facts"}>
              <div>
                <dt>{"Execution backend"}</dt>
                <dd className={!runner && !backend.selected ? "unavailable" : undefined} id="gpu-backend">{runner || backend.selected || "Unavailable"}</dd>
              </div>
              <div>
                <dt>{"Configured target"}</dt>
                <dd id="gpu-target">{target.gpu || (backend.selected === "colab_cli" ? "NVIDIA T4" : "Not reported")}</dd>
              </div>
              <div>
                <dt>{"Connection"}</dt>
                <dd className={!data.loading && !data.readiness ? "unavailable" : undefined} id={"gpu-connection"}>{data.loading ? "Checking…" : data.readiness ? "Backend reachable" : "Backend offline"}</dd>
              </div>
              <div>
                <dt>{"GPU utilization"}</dt>
                <dd>{"Not reported"}</dd>
              </div>
            </dl>
          </section>
          <section className={"panel playbook-panel"}>
            <div className={"panel-heading"}>
              <h2>
                <svg aria-hidden={"true"}>
                  <use href={"/workbench/dashboard-icons.svg#book"} />
                </svg>
                {" Latest Playbook improvements"}
              </h2>
              <span className={"badge"} id="rule-count">{overview ? overview.active_rules + " active" : "—"}</span>
            </div>
            <div id={"playbook-rules"} className={"playbook-content" + (!data.loading && !overview ? " unavailable" : "")}>{data.loading ? 'Loading Playbook…' : !overview ? 'Playbook data unavailable.' : overview.latest_rules.length
              ? overview.latest_rules.map(rule => <div className="rule" key={rule.rule_id}><strong>{rule.pattern}</strong><p>{rule.applies_when}</p><span className="badge">{rule.status}</span></div>)
              : <div className="playbook-empty"><strong>The next improvement starts here.</strong><span>No Playbook rules yet. Validated lessons from optimization runs will appear here.</span></div>}</div>
            <NavButton className={"panel-link"} href={"/workbench/playbook"}>{"Open Playbook "}</NavButton>
          </section>
        </aside>
      </div>
      <section className={"panel failures-panel"}>
        <div className={"panel-heading"}>
          <div>
            <h2>{"Recent failed candidates"}</h2>
          </div>
          <span className={"badge"} id="failure-count">{overview ? overview.recent_failures.length + " recent" : "—"}</span>
        </div>
        <div className={!data.loading && !overview ? "unavailable" : undefined} id={"failure-list"}>{data.loading ? 'Loading candidate history…' : !overview ? 'Candidate history unavailable.' : overview.recent_failures.length
          ? overview.recent_failures.map((failure, index) => <Failure key={index} failure={failure} />)
          : <div className="empty">No failed candidate evaluations recorded.</div>}</div>
      </section>
      </details>
      <footer className={"page-footer"}>
        <span id={"last-updated"}>{overview ? 'Snapshot updated ' + date(overview.as_of) : 'Waiting for system snapshot'}</span>
        <span>{"KernelBench optimization system"}</span>
      </footer>
    </main>
  </>;
}

function Failure({ failure }) {
  const reason = failure.reason?.includes('No valid default credentials') ? 'GPU evaluation could not start because Google credentials were unavailable.'
    : failure.reason || failure.status.replaceAll('_', ' ');
  return <div className="failure">{icon('alert')}<div><strong>{failure.operator_id}</strong><small>{date(failure.created_at)}</small></div>
    <p>{reason.length > 180 ? reason.slice(0, 180) + '…' : reason}</p>
    <span className={`badge ${failure.recovered ? 'success' : 'warning'}`}>{failure.recovered ? 'Recovered' : 'Needs attention'}</span>
    <OpenRun run={failure} />
  </div>;
}
