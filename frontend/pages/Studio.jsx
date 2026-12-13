export default function Studio() {
  return <>
    <header className={"studio-top"}>
      <a className={"studio-logo"} href={"/workbench/"}>
        <img src={"/kernelbench-logo.svg?v=kernel-mark"} alt={"KernelBench"} />
      </a>
      <span className={"slash"}>{"/"}</span>
      <a href={"/workbench/"}>{"Personal"}</a>
      <span className={"slash"}>{"/"}</span>
      <strong id={"top-run-name"}>{"Workspace"}</strong>
      <div className={"studio-top-actions"}>
        <span id={"studio-connection"} className={"machine-pill"}>{"Local preview"}</span>
        <a href={"/workbench/"}>{"Dashboard"}</a>
        <a id={"console-link"} className={"console-link"} href={"/workbench/"}>{"Run console ↗"}</a>
        <span className={"avatar"}>{"K"}</span>
      </div>
    </header>
    <div className={"studio-layout"}>
      <nav className={"activity-rail"} aria-label={"Workspace tools"}>
        <button className={"active"} title={"Explorer"} aria-label={"Explorer"}>{"▣"}</button>
        <button id={"rail-search"} title={"Find files"} aria-label={"Find files"}>{"⌕"}</button>
        <a href={"/workbench/setup.html"} title={"Run setup"} aria-label={"Run setup"}>{"⌘"}</a>
        <a href={"/workbench/"} title={"Dashboard"} aria-label={"Dashboard"}>{"⌂"}</a>
        <span className={"rail-spacer"} />
        <a href={"/workbench/"} title={"Run console"} aria-label={"Run console"}>{"⚙"}</a>
      </nav>
      <aside className={"explorer"} aria-label={"Run explorer"}>
        <div className={"explorer-heading"}>
          {"EXPLORER "}
          <span>{"···"}</span>
        </div>
        <button className={"explorer-folder"} id={"folder-toggle"} aria-expanded={"true"}>
          <span className={"folder-arrow"}>{"⌄"}</span>
          {" THIS RUN"}
        </button>
        <div id={"file-list"} className={"file-list"}>
          <button className={"active"} data-file={"reference"}>
            {"🐍 "}
            <span>{"reference.py"}</span>
          </button>
          <button data-file={"candidate"}>
            {"🐍 "}
            <span>{"candidate.py"}</span>
          </button>
          <button data-file={"evidence"}>
            {"▤ "}
            <span>{"evidence.json"}</span>
          </button>
          <button data-file={"events"}>
            {"⌁ "}
            <span>{"run.log"}</span>
          </button>
        </div>
        <div className={"explorer-footer"}>
          <a href={"/workbench/setup.html"}>{"＋ New run"}</a>
        </div>
      </aside>
      <main className={"ide-main"}>
        <div className={"editor-toolbar"}>
          <div className={"editor-tab"}>
            <span className={"python-icon"}>{"🐍"}</span>
            <span id={"active-file-name"}>{"reference.py"}</span>
            <span className={"tab-close"}>{"×"}</span>
          </div>
          <div className={"editor-actions"}>
            <span>{"⌗"}</span>
            <span>{"◫"}</span>
            <span>{"···"}</span>
          </div>
        </div>
        <div className={"editor-breadcrumb"}>
          <span id={"breadcrumb-run"}>{"this_run"}</span>
          {" "}
          <span>{"›"}</span>
          {" "}
          <span id={"breadcrumb-file"}>{"reference.py"}</span>
        </div>
        <div className={"editor-surface"}>
          <div id={"line-numbers"} className={"line-numbers"} aria-hidden={"true"} />
          <pre id={"code-view"} tabIndex={"0"}>
            <code>{"Open a run from the dashboard to inspect its source."}</code>
          </pre>
        </div>
        <section className={"terminal"} aria-label={"Run terminal"}>
          <div className={"terminal-tabs"}>
            <button data-terminal={"events"} className={"active"}>{"TERMINAL"}</button>
            <button data-terminal={"output"}>{"OUTPUT"}</button>
            <button data-terminal={"problems"}>{"PROBLEMS"}</button>
            <span className={"terminal-right"}>
              {"⌁ KernelBench run "}
              <span>{"＋   ▣"}</span>
            </span>
          </div>
          <div id={"terminal-content"} className={"terminal-content"} role={"log"} aria-live={"polite"}>
            <span className={"prompt"}>{"❯"}</span>
            {" Select a run to inspect its ledger."}
          </div>
        </section>
        <div className={"status-bar"}>
          <span>{"⌁ KernelBench"}</span>
          <span id={"status-run"}>{"No run selected"}</span>
          <span className={"status-right"}>{"Python   ·   UTF-8   ·   Local workspace"}</span>
        </div>
      </main>
      <aside className={"agent-panel"} aria-label={"Optimization assistant"}>
        <div className={"agent-heading"}>
          <div>
            <span className={"agent-spark"}>{"✦"}</span>
            {" KernelBench "}
            <small>{"RUN ASSISTANT"}</small>
          </div>
          <button id={"agent-refresh"} type={"button"} title={"Refresh run"} aria-label={"Refresh run"}>{"↻"}</button>
        </div>
        <div className={"agent-body"}>
          <p className={"agent-intro"}>{"From PyTorch reference to a measured Triton kernel. Every step stays in the run ledger."}</p>
          <div className={"agent-status"}>
            <span className={"status-dot"} />
            <span id={"agent-run-status"}>{"No run selected"}</span>
          </div>
          <div className={"agent-steps"}>
            <div>
              <span>{"01"}</span>
              <strong>{"Operator input"}</strong>
              <small id={"step-operator"}>{"Select a run"}</small>
            </div>
            <div>
              <span>{"02"}</span>
              <strong>{"Candidate generation"}</strong>
              <small id={"step-candidates"}>{"Awaiting candidates"}</small>
            </div>
            <div>
              <span>{"03"}</span>
              <strong>{"GPU verification"}</strong>
              <small id={"step-evaluation"}>{"Awaiting evaluation"}</small>
            </div>
            <div>
              <span>{"04"}</span>
              <strong>{"Human review"}</strong>
              <small id={"step-approval"}>{"Awaiting decision"}</small>
            </div>
          </div>
          <h2>{"Candidates"}</h2>
          <div id={"agent-candidates"} className={"agent-candidates"}>
            <p>{"No candidates to show."}</p>
          </div>
        </div>
        <div className={"agent-compose"}>
          <p>{"Need to change this run?"}</p>
          <a id={"agent-console-link"} href={"/workbench/"}>{"Open run console ↗"}</a>
        </div>
      </aside>
    </div>
  </>;
}
