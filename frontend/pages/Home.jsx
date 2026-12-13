export default function Home() {
  return <>
    <main id={"main"}>
      <div className={"heading"}>
        <div>
          <h1>{"Workbench"}</h1>
          <p>{"Start an optimization or pick up a recent run."}</p>
        </div>
      </div>
      <p id={"status"} role={"status"} />
      <a className={"flow-primary"} href={"/workbench/setup.html"}>{"New optimization →"}</a>
      <section id={"history"}>
        <div className={"section-heading"}>
          <h2>{"Activity"}</h2>
          <a href={"/workbench/runs.html"}>{"View all runs →"}</a>
        </div>
        <div id={"recent-activity"} aria-live={"polite"}>
          <p>{"Loading run history…"}</p>
        </div>
      </section>
    </main>
  </>;
}
