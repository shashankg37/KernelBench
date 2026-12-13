export default function Playbook() {
  return <>
    <main id={"main"}>
      <div className={"heading"}>
        <div>
          <h1>{"Playbook"}</h1>
          <p>{"Browse optimization rules and their validation status."}</p>
        </div>
      </div>
      <p id={"status"} role={"status"} />
      <section id={"playbook"}>
        <div className={"section-heading"}>
          <div>
            <h2>{"Rules"}</h2>
            <p>{"Inspect learned rules. Copy an active or candidate rule ID into a new run."}</p>
          </div>
          <button id={"load-playbook"}>{"Refresh Playbook"}</button>
        </div>
        <div id={"rules"}>
          <p className={"empty"}>{"Loading rules…"}</p>
        </div>
      </section>
    </main>
  </>;
}
