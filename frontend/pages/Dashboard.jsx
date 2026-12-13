export default function Dashboard() {
  return <>
    <a className={"skip-link"} href={"#main"}>{"Skip to content"}</a>
    <main id={"main"}>
      <div className={"page-heading"}>
        <div>
          <p className={"eyebrow"}>{"KERNELBENCH / OPTIMIZATION SYSTEM"}</p>
          <h1>{"Optimization overview"}</h1>
          <p>{"Every experiment, verified kernel, and improvement. One clear view."}</p>
        </div>
        <a className={"primary"} href={"/workbench/setup.html"}>
          <svg aria-hidden={"true"}>
            <use href={"/workbench/dashboard-icons.svg#plus"} />
          </svg>
          {"New optimization"}
        </a>
      </div>
      <div className={"system-strip"}>
        <span id={"api-status"} role={"status"}>{"Connecting to optimization system…"}</span>
        <button id={"refresh"} className={"quiet"}>
          <svg aria-hidden={"true"}>
            <use href={"/workbench/dashboard-icons.svg#refresh"} />
          </svg>
          {" Refresh"}
        </button>
      </div>
      <section className={"metrics"} aria-label={"System metrics"}>
        <button className={"metric"} data-metric={"runs"}>
          <span className={"metric-label"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#layers"} />
            </svg>
            {"Total optimization runs"}
          </span>
          <strong id={"stat-runs"}>{"—"}</strong>
          <span className={"metric-note"}>{"All recorded runs"}</span>
          <span className={"tile-arrow"}>{"↗"}</span>
        </button>
        <button className={"metric"} data-metric={"verified"}>
          <span className={"metric-label"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#shield"} />
            </svg>
            {"Verified kernels"}
          </span>
          <strong id={"stat-verified"}>{"—"}</strong>
          <span className={"metric-note"}>{"Passed GPU verification"}</span>
          <span className={"tile-arrow"}>{"↗"}</span>
        </button>
        <button className={"metric"} data-metric={"speedup"}>
          <span className={"metric-label"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#bolt"} />
            </svg>
            {"Average speedup"}
          </span>
          <strong id={"stat-speedup"}>{"—"}</strong>
          <span className={"metric-note"}>{"Across verified shape benchmarks"}</span>
          <span className={"tile-arrow"}>{"↗"}</span>
        </button>
        <button className={"metric"} data-metric={"correctness"}>
          <span className={"metric-label"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#check"} />
            </svg>
            {"Correctness pass rate"}
          </span>
          <strong id={"stat-correctness"}>{"—"}</strong>
          <span className={"metric-note"} id={"correctness-detail"}>{"Completed correctness checks"}</span>
          <span className={"tile-arrow"}>{"↗"}</span>
        </button>
      </section>
      <div className={"overview-grid"}>
        <section className={"panel activity-panel"} id={"activity"}>
          <div className={"panel-heading"}>
            <div>
              <p className={"eyebrow"}>{"YOUR OPTIMIZATION PULSE"}</p>
              <h2>{"Recent Optimization Activity"}</h2>
              <p>{"From PyTorch input to a faster, verified kernel."}</p>
            </div>
            <span className={"live-label"}>
              <i />
              {" LIVE LEDGER"}
            </span>
          </div>
          <div className={"activity-toolbar"}>
            <div className={"filters"} role={"group"} aria-label={"Filter recent activity"}>
              <button data-filter={"all"} aria-pressed={"true"}>{"All activity"}</button>
              <button data-filter={"verified"} aria-pressed={"false"}>{"Verified"}</button>
              <button data-filter={"attention"} aria-pressed={"false"}>{"Needs attention"}</button>
            </div>
            <span id={"sort-label"}>{"Latest activity first"}</span>
          </div>
          <div className={"table-scroll"}>
            <table>
              <caption className={"sr-only"}>{"Optimization runs"}</caption>
              <thead>
                <tr>
                  <th>{"Operator / Run"}</th>
                  <th>{"Status"}</th>
                  <th>{"Candidates"}</th>
                  <th>{"Best speedup"}</th>
                  <th>{"Last activity"}</th>
                  <th>
                    <span className={"sr-only"}>{"Open"}</span>
                  </th>
                </tr>
              </thead>
              <tbody id={"run-rows"}>
                <tr>
                  <td colSpan={"6"} className={"empty"}>{"Loading optimization activity…"}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div id={"latest-run"} className={"latest-run"} hidden>
            <div className={"latest-title"}>
              <svg aria-hidden={"true"}>
                <use href={"/workbench/dashboard-icons.svg#check"} />
              </svg>
              {" Latest verified run"}
            </div>
            <ol id={"workflow-track"} className={"workflow-track"} />
            <p id={"latest-detail"} />
          </div>
          <div className={"panel-footer"}>
            <span id={"activity-count"} />
            <a href={"/workbench/runs.html"}>{"View all optimization runs →"}</a>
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
              <span className={"badge"} id={"gpu-badge"}>{"Checking"}</span>
            </div>
            <figure className={"gpu-visual"}>
              <img src={"/_astro/hgx_h100_sxm5_png-600x600_2jyFCn.webp"} width={"430"} height={"430"} alt={"NVIDIA GPU board"} />
            </figure>
            <dl className={"runner-facts"}>
              <div>
                <dt>{"Execution backend"}</dt>
                <dd id={"gpu-backend"}>{"—"}</dd>
              </div>
              <div>
                <dt>{"Configured target"}</dt>
                <dd id={"gpu-target"}>{"—"}</dd>
              </div>
              <div>
                <dt>{"Connection"}</dt>
                <dd id={"gpu-connection"}>{"Checking…"}</dd>
              </div>
              <div>
                <dt>{"GPU utilization"}</dt>
                <dd>{"Not reported"}</dd>
              </div>
            </dl>
            <details>
              <summary>{"Connection details"}</summary>
              <p id={"runner-note"}>{"Checking runner configuration."}</p>
              <p>{"The configured GPU is listed above; live utilization telemetry is unavailable."}</p>
            </details>
          </section>
          <section className={"panel playbook-panel"}>
            <div className={"panel-heading"}>
              <h2>
                <svg aria-hidden={"true"}>
                  <use href={"/workbench/dashboard-icons.svg#book"} />
                </svg>
                {" Latest Playbook improvements"}
              </h2>
              <span className={"badge"} id={"rule-count"}>{"—"}</span>
            </div>
            <div id={"playbook-rules"} className={"playbook-content"}>{"Loading Playbook…"}</div>
            <a className={"panel-link"} href={"/workbench/playbook.html"}>{"Open Playbook →"}</a>
          </section>
        </aside>
      </div>
      <section className={"panel failures-panel"}>
        <div className={"panel-heading"}>
          <div>
            <h2>{"Recent failed candidates"}</h2>
            <p>{"Learn from every attempt. History stays visible after recovery."}</p>
          </div>
          <span className={"badge"} id={"failure-count"}>{"—"}</span>
        </div>
        <div id={"failure-list"}>{"Loading candidate history…"}</div>
      </section>
      <footer className={"page-footer"}>
        <span id={"last-updated"}>{"Waiting for system snapshot"}</span>
        <span>{"KernelBench optimization system"}</span>
      </footer>
    </main>
  </>;
}
