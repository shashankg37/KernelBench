import DropdownSelect from '../DropdownSelect';
import NavButton from '../NavButton';
import CodeEditor from '../CodeEditor';
import { useEffect, useRef, useState } from 'react';
import useAction from '../useAction';
import { api, pretty, runPath, runUrl } from '../workbench-api';

export default function Studio({ initial }) {
  const [updated, setRun] = useState();
  const [file, setFile] = useState('reference');
  const [terminal, setTerminal] = useState('events');
  const [expanded, setExpanded] = useState(true);
  const [findFile, setFindFile] = useState(false);
  const firstFile = useRef(null);
  const action = useAction();
  const run = updated ?? initial.run;
  const id = run?.run_id ?? initial.runId;
  const consoleUrl = id ? runUrl('candidates', id) : '/workbench/';
  const candidates = run?.candidates ?? [];
  const events = run?.events ?? [];
  const approvals = run?.approvals ?? [];
  const evaluations = candidates.flatMap(candidate => candidate.evaluations ?? []);
  const files = {
    reference: ['reference.py', run?.spec.reference_code ?? 'Open a run from My runs to inspect its source.'],
    candidate: ['candidate.py', candidates.at(-1)?.code ?? '# No candidate has been submitted yet.'],
    evidence: ['evidence.json', pretty(run ? { run_id: id, status: run.status,
      candidates: candidates.map(({ candidate_id, gate, evaluations }) => ({ candidate_id, gate, evaluations })), approvals }
      : { message: 'Open a run to inspect evidence.' })],
    events: ['run.log', events.map(event => `[${event.created_at}] ${event.event_type}  ${pretty(event.data)}`).join('\n') || '# No events recorded yet.'],
  };
  const [name, source] = files[file];
  const output = terminal === 'events' ? events.map(event => `❯ ${event.event_type}    ${new Date(event.created_at).toLocaleTimeString()}`).join('\n') || '❯ Select a run to inspect its ledger.'
    : terminal === 'output' ? run ? `Run: ${id}\nOperator: ${run.spec.operator_id}\nCandidates: ${candidates.length}\nStatus: ${run.status}` : 'No run output yet.'
    : candidates.flatMap(candidate => candidate.gate?.reasons ?? []).join('\n') || 'No candidate issues recorded.';
  useEffect(() => {
    if (findFile && expanded) {
      firstFile.current?.focus();
      setFindFile(false);
    }
  }, [findFile, expanded]);
  return <>
    <header className={"studio-top"}>
      <NavButton className={"studio-logo"} href={"/workbench/"}>
        <img src={"/kernelbench-logo.svg?v=transparent-mark"} alt={"KernelBench"} />
      </NavButton>
      <span className={"slash"}>{"/"}</span>
      <NavButton href={"/workbench/"}>{"Personal"}</NavButton>
      <span className={"slash"}>{"/"}</span>
      <strong id={"top-run-name"}>{run?.spec.operator_id ?? "Workspace"}</strong>
      <div className={"studio-top-actions"}>
        <span id={"studio-connection"} className={"machine-pill" + (action.error || (!updated && initial.error) ? " unavailable" : "")}>{action.busy || initial.loading ? "Loading run…" : action.error || (!updated && initial.error) ? "Run unavailable" : run ? "Run connected" : "Local preview"}</span>
        <NavButton href={"/workbench/"}>{"Dashboard"}</NavButton>
        <NavButton id="console-link" className="console-link" href={consoleUrl}>{"Run console "}</NavButton>
        <span className={"avatar"}>{"K"}</span>
      </div>
    </header>
    <div className={"studio-layout"}>
      <nav className={"activity-rail"} aria-label={"Workspace tools"}>
        <button className={"active"} title={"Explorer"} aria-label={"Explorer"}>{"▣"}</button>
        <button id="rail-search" onClick={() => { setExpanded(true); setFindFile(true); }} title={"Find files"} aria-label={"Find files"}>{"⌕"}</button>
        <NavButton href={"/workbench/setup"} title={"Run setup"} aria-label={"Run setup"}>{"⌘"}</NavButton>
        <NavButton href={"/workbench/"} title={"Dashboard"} aria-label={"Dashboard"}>{"⌂"}</NavButton>
        <span className={"rail-spacer"} />
        <NavButton href={"/workbench/"} title={"Run console"} aria-label={"Run console"}>{"⚙"}</NavButton>
      </nav>
      <aside className={"explorer"} aria-label={"Run explorer"}>
        <div className={"explorer-heading"}>
          {"EXPLORER "}
          <span>{"…"}</span>
        </div>
        <button className={"explorer-folder"} id="folder-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
          <span className={"folder-arrow"}>{"⌄"}</span>
          {" THIS RUN"}
        </button>
        <div id="file-list" className="file-list" hidden={!expanded}>
          <button ref={firstFile} className={file === "reference" ? "active" : undefined} data-file="reference" onClick={() => setFile("reference")}>
            {"🐍 "}
            <span>{"reference.py"}</span>
          </button>
          <button data-file="candidate" className={file === "candidate" ? "active" : undefined} onClick={() => setFile("candidate")}>
            {"🐍 "}
            <span>{"candidate.py"}</span>
          </button>
          <button data-file="evidence" className={file === "evidence" ? "active" : undefined} onClick={() => setFile("evidence")}>
            {"▤ "}
            <span>{"evidence.json"}</span>
          </button>
          <button data-file="events" className={file === "events" ? "active" : undefined} onClick={() => setFile("events")}>
            {"⌁ "}
            <span>{"run.log"}</span>
          </button>
        </div>
        <div className={"explorer-footer"}>
          <NavButton href={"/workbench/setup"}>{"＋ New run"}</NavButton>
        </div>
      </aside>
      <main className={"ide-main"}><h1 className="kb-visually-hidden">Optimization workspace</h1><label className="mobile-file-picker">Open file<DropdownSelect value={file} onChange={e=>setFile(e.target.value)}>{Object.entries(files).map(([key,value])=><option key={key} value={key}>{value[0]}</option>)}</DropdownSelect></label>
        <div className={"editor-toolbar"}>
          <div className={"editor-tab"}>
            <span className={"python-icon"}>{"🐍"}</span>
            <span id="active-file-name">{name}</span>
            <span className={"tab-close"}>{"×"}</span>
          </div>
          <div className={"editor-actions"}>
            <span>{"⌗"}</span>
            <span>{"◫"}</span>
            <span>{"…"}</span>
          </div>
        </div>
        <div className={"editor-breadcrumb"}>
          <span id="breadcrumb-run">{id ?? "this_run"}</span>
          {" "}
          <span>{"›"}</span>
          {" "}
          <span id="breadcrumb-file">{name}</span>
        </div>
        <div className="editor-surface studio-monaco">
          <CodeEditor key={file} value={source} label={name} language={name.endsWith('.json') ? 'json' : name.endsWith('.log') ? 'plaintext' : 'python'} readOnly height="100%" />
        </div>
        <section className={"terminal"} aria-label={"Run terminal"}>
          <div className={"terminal-tabs"}>
            <button data-terminal="events" className={terminal === "events" ? "active" : undefined} onClick={() => setTerminal("events")}>{"TERMINAL"}</button>
            <button data-terminal="output" className={terminal === "output" ? "active" : undefined} onClick={() => setTerminal("output")}>{"OUTPUT"}</button>
            <button data-terminal="problems" className={terminal === "problems" ? "active" : undefined} onClick={() => setTerminal("problems")}>{"PROBLEMS"}</button>
            <span className={"terminal-right"}>
              {"⌁ KernelBench run "}
              <span>{"＋   ▣"}</span>
            </span>
          </div>
          <div id={"terminal-content"} tabIndex={0} className={"terminal-content"} role={"log"} aria-live={"polite"}>
            {output}
          </div>
        </section>
        <div className={"status-bar"}>
          <span>{"⌁ KernelBench"}</span>
          <span id="status-run">{id ?? "No run selected"}</span>
          <span className={"status-right"}>{"Python   ,   UTF-8   ,   Local workspace"}</span>
        </div>
      </main>
      <aside className={"agent-panel"} aria-label={"Optimization assistant"}>
        <div className={"agent-heading"}>
          <div>

            {" KernelBench "}
            <small>{"RUN ASSISTANT"}</small>
          </div>
          <button id="agent-refresh" disabled={!id || initial.loading || action.busy} onClick={() => action.perform("Loading run…", async () => setRun(await api(runPath(id))))} type="button" title={"Refresh run"} aria-label={"Refresh run"}>{"↻"}</button>
        </div>
        <div className={"agent-body"}>
          <p className={"agent-intro"}>{"From PyTorch reference to a measured Triton kernel. Every step stays in the run ledger."}</p>
          <div className={"agent-status"}>
            <span className={"status-dot"} />
            <span id="agent-run-status">{action.message || (!updated && initial.error) || run?.status.replaceAll("_", " ") || "No run selected"}</span>
          </div>
          <div className={"agent-steps"}>
            <div>

              <strong>{"Operator input"}</strong>
              <small id={"step-operator"}>{run ? `${run.spec.operator_id} , ${run.spec.dtype}` : "Select a run"}</small>
            </div>
            <div>

              <strong>{"Candidate generation"}</strong>
              <small id={"step-candidates"}>{candidates.length ? candidates.length + " candidate(s)" : "Awaiting candidates"}</small>
            </div>
            <div>

              <strong>{"GPU verification"}</strong>
              <small id={"step-evaluation"}>{evaluations.length ? evaluations.length + " evaluation(s)" : "Awaiting evaluation"}</small>
            </div>
            <div>

              <strong>{"Human review"}</strong>
              <small id={"step-approval"}>{approvals.length ? approvals.length + " decision(s)" : "Awaiting decision"}</small>
            </div>
          </div>
          <h2>{"Candidates"}</h2>
          <div id={"agent-candidates"} className={"agent-candidates"}>
             {candidates.length ? candidates.map(candidate => <div className="agent-candidate" key={candidate.candidate_id}>
              <strong title={candidate.candidate_id}>Round {candidate.round_index + 1} · Candidate {candidates.filter(c=>c.round_index===candidate.round_index).indexOf(candidate)+1}</strong><span>{approvals.findLast(item => item.candidate_id === candidate.candidate_id)?.decision === 'approve'
                ? 'Approved for promotion' : candidate.evaluations?.length ? 'Evaluated , ' + candidate.evaluations.at(-1).status
                : candidate.gate?.passed ? 'Gate passed , ready to evaluate' : 'Gate rejected'}</span>
            </div>) : <p>No candidates to show.</p>}
          </div>
        </div>
        <div className={"agent-compose"}>
          <p>{"Need to change this run?"}</p>
          <NavButton id="agent-console-link" href={consoleUrl}>{"Open run console "}</NavButton>
        </div>
      </aside>
    </div>
  </>;
}
