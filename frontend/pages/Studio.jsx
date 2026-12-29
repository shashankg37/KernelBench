import DropdownSelect from '../DropdownSelect';
import NavButton from '../NavButton';
import CodeEditor from '../CodeEditor';
import WorkingStatus from '../WorkingStatus';
import useCopilotRun from '../useCopilotRun';
import { getReferenceDraft, starterReference } from '../copilot-context';
import { useEffect, useRef, useState } from 'react';
import useAction from '../useAction';
import { api, pretty, runPath, runUrl } from '../workbench-api';

export default function Studio({ initial }) {
  const [updated, setRun] = useState();
  const copilot = useCopilotRun(initial.run);
  const [draftReference, setDraftReference] = useState(starterReference);
  useEffect(() => { setDraftReference(getReferenceDraft().source); }, []);
  const [file, setFile] = useState('reference');
  const [terminal, setTerminal] = useState('events');
  const [terminalCollapsed, setTerminalCollapsed] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [findFile, setFindFile] = useState(false);
  const firstFile = useRef(null);
  const action = useAction();
  const run = copilot.working ? copilot.run : updated ?? copilot.run ?? initial.run;
  const id = run?.run_id ?? initial.runId;
  const consoleUrl = id ? runUrl('candidates', id) : '/workbench/';
  const candidates = run?.candidates ?? [];
  const events = run?.events ?? [];
  const approvals = run?.approvals ?? [];
  const evaluations = candidates.flatMap(candidate => candidate.evaluations ?? []);
  const files = {
    reference: ['reference.py', run?.spec.reference_code ?? draftReference],
    candidate: ['candidate.py', candidates.at(-1)?.code ?? '# No candidate has been submitted yet.'],
    evidence: ['evidence.json', pretty(run ? { run_id: id, status: run.status,
      candidates: candidates.map(({ candidate_id, gate, evaluations }) => ({ candidate_id, gate, evaluations })), approvals }
      : { message: 'Open a run to inspect evidence.' })],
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
    <div className={"studio-layout"}>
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

        </div>
        <div className={"explorer-footer"}>
          <NavButton href={"/workbench/setup"}>{"＋ New run"}</NavButton>
        </div>
      </aside>
      <main className={"ide-main"} aria-busy={initial.loading || copilot.working}><h1 className="kb-visually-hidden">Optimization workspace</h1><label className="mobile-file-picker">Open file<DropdownSelect value={file} onChange={e=>setFile(e.target.value)}>{Object.entries(files).map(([key,value])=><option key={key} value={key}>{value[0]}</option>)}</DropdownSelect></label>
        {(initial.loading || copilot.working) && <WorkingStatus compact={true} message={initial.loading ? "Loading optimization workspace…" : copilot.message}/>}
        <div className={"editor-toolbar"}>
          <div className={"editor-tab"}>
            <span className={"python-icon"}>{"🐍"}</span>
            <span id="active-file-name">{name}</span>
            <span className={"tab-close"}>{"×"}</span>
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
          <CodeEditor contextEnabled={!!run && ['reference', 'candidate'].includes(file)} key={file} value={source} label={name} language={name.endsWith('.json') ? 'json' : name.endsWith('.log') ? 'plaintext' : 'python'} readOnly height="100%" />
        </div>
        <section className={terminalCollapsed ? "terminal terminal-collapsed" : "terminal"} aria-label="Run terminal">
          <div className={"terminal-tabs"}>
            <button data-terminal="events" className={terminal === "events" ? "active" : undefined} onClick={() => setTerminal("events")}>{"TERMINAL"}</button>
            <button data-terminal="output" className={terminal === "output" ? "active" : undefined} onClick={() => setTerminal("output")}>{"OUTPUT"}</button>
            <button data-terminal="problems" className={terminal === "problems" ? "active" : undefined} onClick={() => setTerminal("problems")}>{"PROBLEMS"}</button>
            <button className="terminal-collapse-toggle" type="button" aria-expanded={!terminalCollapsed} aria-controls="terminal-content" aria-label={terminalCollapsed ? 'Expand terminal' : 'Collapse terminal'} onClick={() => setTerminalCollapsed(value => !value)}>{terminalCollapsed ? 'Expand ▴' : 'Collapse ▾'}</button>
          </div>
          <div id={"terminal-content"} hidden={terminalCollapsed} tabIndex={0} className={"terminal-content"} role={"log"} aria-live={"polite"}>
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
          <div className={"agent-status"}>
            <span className={"status-dot"} />
            <span id="agent-run-status">{(copilot.working ? copilot.message : action.message) || (!updated && initial.error) || run?.status.replaceAll("_", " ") || "No run selected"}</span>
          </div>
          {run && <dl className="studio-run-facts"><div><dt>Operator</dt><dd>{run.spec.operator_id}</dd></div><div><dt>Evaluated</dt><dd>{candidates.filter(c => c.evaluations?.length).length} / {candidates.length}</dd></div><div><dt>Data type</dt><dd>{run.spec.dtype.toUpperCase()}</dd></div></dl>}
          <h2>{"Candidates"}</h2>
          <div id={"agent-candidates"} className={"agent-candidates"}>
             {candidates.length ? candidates.map(candidate => <div className="agent-candidate" key={candidate.candidate_id}>
              <strong title={candidate.candidate_id}>Candidate {String.fromCharCode(65 + candidates.filter(c=>c.round_index===candidate.round_index).indexOf(candidate))} · Round {candidate.round_index + 1}</strong><span>{approvals.findLast(item => item.candidate_id === candidate.candidate_id)?.decision === 'approve'
                ? 'Approved for promotion' : candidate.evaluations?.length ? 'Evaluation ' + candidate.evaluations.at(-1).status
                : candidate.gate?.passed ? 'Ready to evaluate' : 'Gate rejected'}</span>
            </div>) : <p>{copilot.working ? "Copilot is working. Candidate kernels will appear here." : "No candidates to show."}</p>}
          </div>
        </div>
        <div className={"agent-compose"}>
          <NavButton id="agent-console-link" href={consoleUrl}>{"Open run console "}</NavButton>
        </div>
      </aside>
    </div>
  </>;
}
