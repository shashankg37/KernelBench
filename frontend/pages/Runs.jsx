import { useOverview, OverviewStatus, RunTable, date } from './overview-data';

export default function Runs({ initial }) {
  const data = useOverview(initial, 'runs');
  const { overview, rows, filter, setFilter, sort, setSort, query, setQuery } = data;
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
      <OverviewStatus data={data} />
      <section className={"panel all-runs"}>
        <div className={"runs-toolbar"}>
          <label className={"search-field"}>
            <svg aria-hidden={"true"}>
              <use href={"/workbench/dashboard-icons.svg#search"} />
            </svg>
            <span className={"sr-only"}>{"Search runs"}</span>
            <input value={query} onChange={event => setQuery(event.target.value)} id="run-search" type={"search"} placeholder={"Search operator or run ID"} />
          </label>
          <label>
            <span className={"sr-only"}>{"Filter status"}</span>
            <select id="run-status" value={filter} onChange={event => setFilter(event.target.value)}>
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
            <select id="run-sort" value={sort} onChange={event => setSort(event.target.value)}>
              <option value={"recent"}>{"Latest activity"}</option>
              <option value={"speedup"}>{"Best speedup"}</option>
              <option value={"oldest"}>{"Oldest first"}</option>
            </select>
          </label>
        </div>
        <RunTable data={data} />
        <div className={"panel-footer"}>
          <span id="activity-count" role="status">{overview && `Showing ${rows.length} of ${overview.total_runs} runs`}</span>
          <button className={"quiet"} id="clear-filters" onClick={() => { setQuery(""); setFilter("all"); setSort("recent"); }}>{"Clear filters"}</button>
        </div>
      </section>
      <footer className={"page-footer"}>
        <span id={"last-updated"}>{overview ? 'Snapshot updated ' + date(overview.as_of) : 'Waiting for system snapshot'}</span>
        <span>{"KernelBench optimization system"}</span>
      </footer>
    </main>
  </>;
}
