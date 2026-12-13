export default function Replay() {
  return <>
    <main id={"main"}>
      <div className={"heading"}>
        <div>
          <h1>{"Replay the evidence"}</h1>
          <p>{"Inspect the recorded decisions and measurements for an existing run."}</p>
        </div>
      </div>
      <p id={"status"} role={"status"} />
      <form id={"open-form"} className={"flow-card"}>
        <label htmlFor={"run-id"}>{"Run ID"}</label>
        <div className={"inline"}>
          <input id={"run-id"} required placeholder={"run-…"} />
          <button>{"Open replay"}</button>
        </div>
      </form>
      <section id={"replay"}>
        <div className={"section-heading"}>
          <div>
            <h2>{"Run ledger"}</h2>
            <p>{"Read the recorded event stream without rerunning GPU work."}</p>
          </div>
          <button id={"load-replay"} disabled>{"Load replay"}</button>
        </div>
        <div id={"events"}>
          <p className={"empty"}>{"Open a run to inspect its ledger."}</p>
        </div>
      </section>
    </main>
  </>;
}
