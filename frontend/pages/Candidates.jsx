export default function Candidates() {
  return <>
    <main id={"main"}>
      <div className={"heading"}>
        <div>
          <h1>{"Candidates & review"}</h1>
          <p>{"Inspect the reference and the pre-compile results for each candidate."}</p>
        </div>
      </div>
      <p id={"status"} role={"status"} />
      <section id={"workspace"}>
        <div className={"section-heading"}>
          <p id={"run-summary"}>{"Loading run…"}</p>
          <button id={"refresh-run"} disabled>{"Refresh run"}</button>
        </div>
        <div id={"run-content"} hidden>
          <article className={"flow-card baseline"}>
            <h2>{"PyTorch baseline"}</h2>
            <p id={"baseline-meta"} />
            <details>
              <summary>{"Reference source"}</summary>
              <pre id={"baseline-code"} />
            </details>
          </article>
          <div className={"generation"}>
            <div>
              <h3>{"Generate with Agnes 3.0 Flash"}</h3>
              <p id={"generation-summary"}>{"Generate three distinct Triton candidates from this run’s reference. Review their gates before starting GPU execution."}</p>
              <p id={"generation-connection"} role={"status"}>{"Checking model connection…"}</p>
            </div>
            <button id={"generate-candidates"} className={"primary"} disabled>{"Generate 3 candidates"}</button>
          </div>
          <h2>{"Triton candidates"}</h2>
          <p id={"candidate-count"} />
          <div id={"candidates"} className={"candidate-list"} />
          <details className={"flow-card"}>
            <summary>{"Submit a candidate manually"}</summary>
            <form id={"candidate-form"}>
              <h3>{"Submit source manually"}</h3>
              <p>{"You can also paste a candidate from Agnes Harness. Submission runs the same pre-compile gate."}</p>
              <label htmlFor={"candidate-code"}>{"Candidate Python / Triton code"}</label>
              <textarea id={"candidate-code"} rows={"12"} required maxLength={"100000"} spellCheck={"false"} placeholder={"def kernel(x):\n    …"} />
              <label>
                {"Strategy note"}
                <input name={"strategy_note"} maxLength={"2000"} placeholder={"Describe the optimization"} />
              </label>
              <label>
                {"Round index"}
                <input name={"round_index"} type={"number"} min={"0"} max={"49"} required defaultValue={"0"} />
              </label>
              <button>{"Submit candidate"}</button>
            </form>
          </details>
          <div className={"next-step"}>
            <a id={"evaluation-link"} className={"flow-primary"}>{"Evaluation & benchmarks →"}</a>
          </div>
        </div>
      </section>
    </main>
  </>;
}
