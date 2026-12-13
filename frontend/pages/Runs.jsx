export default function Runs() {
  return <>
    <a className={"skip-link"} href={"#main"}>{"Skip to content"}</a>
    <main id={"main"}>
      <div className={"page-heading"}>
        <div>
          <p className={"eyebrow"}>{"KERNELBENCH / OPTIMIZATION SYSTEM"}</p>
          <h1>{"My Runs"}</h1>
          <p>{"Your complete optimization history, from first input to approval."}</p>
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
      <section className={"panel all-runs"}>
        <div className={"runs-toolbar"}>
          <label className={"search-field"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#search"} />
            </svg>
            <span className={"sr-only"}>{"Search runs"}</span>
            <input id={"run-search"} type={"search"} placeholder={"Search operator or run ID"} />
          </label>
          <label>
            <span className={"sr-only"}>{"Filter status"}</span>
            <select id={"run-status"}>
              <option value={"all"}>{"All statuses"}</option>
              <option value={"approved"}>{"Approved"}</option>
              <option value={"verified"}>{"Verified"}</option>
              <option value={"attention"}>{"Needs attention"}</option>
              <option value={"created"}>{"Created"}</option>
              <option value={"candidate_submitted"}>{"Candidates ready"}</option>
            </select>
          </label>
          <label>
            <span className={"sr-only"}>{"Sort runs"}</span>
            <select id={"run-sort"}>
              <option value={"recent"}>{"Latest activity"}</option>
              <option value={"speedup"}>{"Best speedup"}</option>
              <option value={"oldest"}>{"Oldest first"}</option>
            </select>
          </label>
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
        <div className={"panel-footer"}>
          <span id={"activity-count"} role={"status"} />
          <button className={"quiet"} id={"clear-filters"}>{"Clear filters"}</button>
        </div>
      </section>
      <footer className={"page-footer"}>
        <span id={"last-updated"}>{"Waiting for system snapshot"}</span>
        <span>{"KernelBench optimization system"}</span>
      </footer>
    </main>
  </>;
}
