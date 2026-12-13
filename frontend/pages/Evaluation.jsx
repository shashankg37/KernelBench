export default function Evaluation() {
  return <>
    <main id={"main"}>
      <div className={"heading"}>
        <div>
          <h1>{"Evaluation & benchmarks"}</h1>
          <p>{"Compare passing candidates against the PyTorch baseline on the same GPU."}</p>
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
          <div className={"section-heading"}>
            <h2>{"GPU comparison"}</h2>
            <button id={"evaluate-all"} disabled>{"Evaluate eligible candidates"}</button>
          </div>
          <p id={"recommendation"} />
          <div id={"candidates"} className={"candidate-list"} />
        </div>
      </section>
    </main>
    <dialog id={"review-dialog"} aria-labelledby={"review-title"} aria-describedby={"review-target"}>
      <form id={"approval-form"}>
        <h2 id={"review-title"}>{"Review candidate"}</h2>
        <p id={"review-target"} />
        <label>
          {"Reviewer name"}
          <input name={"reviewer"} maxLength={"200"} required autoComplete={"name"} autoFocus />
        </label>
        <label>
          {"Review note "}
          <span className={"field-hint"}>{"(optional)"}</span>
          <textarea name={"note"} rows={"4"} maxLength={"5000"} />
        </label>
        <p id={"review-error"} role={"alert"} />
        <div className={"dialog-actions"}>
          <button id={"review-cancel"} type={"button"}>{"Cancel"}</button>
          <button className={"primary"} type={"submit"}>{"Record decision"}</button>
        </div>
      </form>
    </dialog>
  </>;
}
