import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Code2,
  Command,
  Copy,
  Cpu,
  FileCode2,
  FileText,
  FolderOpen,
  History,
  Loader2,
  PanelLeftClose,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  SquareTerminal,
  X,
  Zap,
} from "lucide-react";
import { request, type Candidate, type Run, type RunSummary } from "./api";
import "./styles.css";
import { Account } from "./Account";
import { RunEvidence } from "./RunEvidence";
import { BarChart } from "./components/charts/bar-chart";
import { Bar } from "./components/charts/bar";
import { BarXAxis } from "./components/charts/bar-x-axis";

const initialCode = `import torch\nimport torch.nn as nn\n\n\nclass Model(nn.Module):\n    """Matrix multiplication with a fused ReLU."""\n\n    def __init__(self):\n        super().__init__()\n\n    def forward(self, x):\n        output = torch.matmul(x, x.transpose(-1, -2))\n        return torch.relu(output)\n\n\ndef reference(x):\n    return torch.relu(torch.matmul(x, x.transpose(-1, -2)))\n\n\ndef get_inputs():\n    batch_size = 1024\n    in_features = 1024\n    out_features = 1024\n    return [\n        torch.randn(batch_size, in_features, device="cuda"),\n    ]\n`;
type Message = { role: "user" | "assistant"; text: string };
function App() {
  const [code, setCode] = useState(
    () => localStorage.getItem("kb-code") || initialCode,
  );
  const [tab, setTab] = useState<"model.py" | "kernel.py" | "README.md">(
    "model.py",
  );
  const [bottom, setBottom] = useState<"terminal" | "results">("terminal");
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [dtype, setDtype] = useState("fp32");
  const [shapes, setShapes] = useState("256, 1024\n512, 1024\n1024, 1024");
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [run, setRun] = useState<Run | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [candidate, setCandidate] = useState(0);
  const [selectedRound, setSelectedRound] = useState(0);
  const [connected, setConnected] = useState<"checking" | "online" | "offline">(
    "checking",
  );
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState("");
  const [error, setError] = useState("");
  const [settings, setSettings] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const [copied, setCopied] = useState(false);
  const [logs, setLogs] = useState<string[]>([
    "Workspace initialized.",
    "Open model.py to edit your reference operator.",
  ]);
  const abort = useRef<AbortController | null>(null);
  const pendingRun = useRef(new URLSearchParams(window.location.search).get("run"));
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    localStorage.setItem("kb-code", code);
  }, [code]);
  useEffect(() => {
    if (messages.length)
      end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    else if (end.current?.parentElement)
      end.current.parentElement.scrollTop = 0;
  }, [messages, busy, activity]);
  async function refresh() {
    try {
      await request("/health");
      setConnected("online");
      const overview = await request<{ runs: RunSummary[] }>("/overview");
      setRuns(overview.runs);
      setError("");
      if (pendingRun.current) {
        const id = pendingRun.current;
        pendingRun.current = null;
        await openRun(id);
      }
    } catch (e) {
      if ((e as Error & { status?: number }).status === 401)
        setSettings(true);
      else
        setConnected("offline");
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
    return () => abort.current?.abort();
  }, []);
  const log = (text: string) =>
    setLogs((items) => [
      ...items,
      `${new Date().toLocaleTimeString([], { hour12: false })}  ${text}`,
    ]);
  function showWork(text: string, file: typeof tab, panel: typeof bottom) {
    setTab(file);
    setBottom(panel);
    setSettings(false);
    setSidebar(false);
    setActivity(text);
    setMessages((items) => [...items, { role: "assistant", text }]);
    log(text);
  }
  const current: Candidate | undefined = run?.candidates[candidate];
  const rounds = [
    ...new Set((run?.candidates ?? []).map((item) => item.round_index ?? 0)),
  ].sort((a, b) => a - b);
  const roundCandidates = (run?.candidates ?? [])
    .filter((item) => (item.round_index ?? 0) === selectedRound)
    .slice(0, 3);
  const chartData = [
    { name: "Baseline", low: 1, high: 1 },
    ...roundCandidates.map((item, index) => {
      const evaluation = [...(item.evaluations ?? [])]
        .reverse()
        .find(
          (entry) =>
            (entry.round_index ?? item.round_index ?? 0) === selectedRound &&
            entry.status === "passed" &&
            entry.results?.length,
        );
      const values = (evaluation?.results ?? [])
        .map((result) => result.speedup)
        .filter(
          (value): value is number =>
            typeof value === "number" && Number.isFinite(value) && value > 0,
        );
      return {
        name: `Candidate ${index + 1}`,
        low: values.length ? Math.min(...values) : 0,
        high: values.length ? Math.max(...values) : 0,
      };
    }),
  ];
  async function openRun(id: string) {
    setBusy(true);
    setError("");
    abort.current = new AbortController();
    showWork(
      "Loading the selected run and its saved configuration…",
      "model.py",
      "terminal",
    );
    try {
      const next = await request<Run>(
        `/runs/${encodeURIComponent(id)}`,
        undefined,
        abort.current.signal,
      );
      setRun(next);
      const url = new URL(window.location.href);
      url.searchParams.set("run", next.run_id);
      window.history.replaceState(null, "", url);
      setEvidenceOpen(true);
      setCode(next.spec.reference_code);
      setDtype(next.spec.dtype);
      setShapes(next.spec.shapes.map((s) => s.shape.join(", ")).join("\n"));
      setCandidate(0);
      setSelectedRound(next.candidates[0]?.round_index ?? 0);
      setTab(next.candidates.length ? "kernel.py" : "model.py");
      setBottom(next.candidates.length ? "results" : "terminal");
      setMessages([
        {
          role: "assistant",
          text: `Loaded ${next.spec.operator_id}. ${next.candidates.length} candidate implementations are available for review.`,
        },
      ]);
      setSidebar(false);
    } catch (e) {
      setError((e as Error).message);
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          text: `Could not load the run: ${(e as Error).message}`,
        },
      ]);
    } finally {
      setBusy(false);
      setActivity("");
      abort.current = null;
    }
  }
  function parsedShapes() {
    const values = shapes
      .trim()
      .split("\n")
      .map((line) =>
        line
          .split(/[,x\s]+/)
          .filter(Boolean)
          .map(Number),
      );
    if (
      values.length !== 3 ||
      values.some(
        (row) => !row.length || row.some((n) => !Number.isInteger(n) || n < 1),
      )
    )
      throw new Error(
        "Enter exactly three shapes, with positive whole-number dimensions.",
      );
    return values.map((shape) => ({ shape, seed: 0 }));
  }
  async function generate(text = prompt) {
    if (busy) return;
    setError("");
    let cases;
    try {
      cases = parsedShapes();
      if (!code.trim())
        throw new Error("Add your PyTorch reference code before generating.");
    } catch (e) {
      setError((e as Error).message);
      setSettings(true);
      return;
    }
    const instruction =
      text.trim() ||
      "Optimize this PyTorch operator. Check three shapes before benchmarking on the GPU.";
    setMessages((items) => [...items, { role: "user", text: instruction }]);
    setPrompt("");
    setBusy(true);
    abort.current = new AbortController();
    try {
      setRun(null);
      setCandidate(0);
      showWork(
        "Creating an optimization run from model.py with your three input shapes…",
        "model.py",
        "terminal",
      );
      const next = await request<Run>(
        "/runs",
        {
          operator_id: "matmul_relu",
          reference_code: code,
          shapes: cases,
          dtype,
          iteration_budget: 3,
        },
        abort.current.signal,
      );
      setRun(next);
      setEvidenceOpen(false);
      setSelectedRound(0);
      log(`Run created: ${next.run_id}`);
      const url = new URL(window.location.href);
      url.searchParams.set("run", next.run_id);
      window.history.replaceState(null, "", url);
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          text: `Here’s the plan:\n1. Generate three candidate kernels from model.py.\n2. Verify correctness across your three input shapes.\n3. Benchmark verified candidates on the backend’s configured GPU.\n\nGenerating candidates now. Your request is kept in this conversation; generation uses the reference code and run configuration.`,
        },
      ]);
      showWork(
        "Generating candidate kernels from model.py. Waiting for the backend…",
        "kernel.py",
        "terminal",
      );
      const generated = await request<Run>(
        `/runs/${next.run_id}/generate`,
        { round_index: 0 },
        abort.current.signal,
      );
      setRun(generated);
      setCandidate(0);
      setTab("kernel.py");
      setBottom("results");
      log(
        `Generated ${generated.candidates.length} candidates. Ready for verification.`,
      );
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          text: `Generated ${generated.candidates.length} candidate implementations. Review kernel.py, then select “Verify & benchmark” to execute them on the GPU.`,
        },
      ]);
      void refresh();
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        log(
          "Request stopped locally. The server may still finish the generation.",
        );
        setMessages((items) => [
          ...items,
          {
            role: "assistant",
            text: "Stopped waiting for the request. The server may still finish it; reopen the run from history to check.",
          },
        ]);
      } else {
        setError((e as Error).message);
        log(`Request failed: ${(e as Error).message}`);
        setMessages((items) => [
          ...items,
          {
            role: "assistant",
            text: `Generation failed: ${(e as Error).message}`,
          },
        ]);
      }
    } finally {
      setBusy(false);
      setActivity("");
      abort.current = null;
    }
  }
  async function evaluate() {
    if (!run || !current || busy) return;
    setBusy(true);
    setError("");
    abort.current = new AbortController();
    setSelectedRound(current.round_index ?? 0);
    showWork(
      `Verifying and benchmarking candidate ${candidate + 1} across your three input shapes. Waiting for correctness checks and GPU timings…`,
      "kernel.py",
      "results",
    );
    try {
      log(`Verifying ${current.candidate_id}…`);
      await request(
        `/runs/${run.run_id}/candidates/${current.candidate_id}/evaluate`,
        {},
        abort.current.signal,
      );
      showWork(
        "Refreshing benchmark results and correctness checks…",
        "kernel.py",
        "results",
      );
      const updated = await request<Run>(
        `/runs/${run.run_id}`,
        undefined,
        abort.current.signal,
      );
      setRun(updated);
      log("Evaluation finished. Results refreshed.");
      const evaluation = updated.candidates
        .find((item) => item.candidate_id === current.candidate_id)
        ?.evaluations?.at(-1);
      const speedups = (evaluation?.results ?? [])
        .map((result) => result.speedup)
        .filter(
          (value): value is number =>
            typeof value === "number" && Number.isFinite(value) && value > 0,
        );
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          text: `Candidate ${candidate + 1}: ${evaluation?.status.replaceAll("_", " ") ?? "evaluation finished"}.${speedups.length ? ` Best reported speedup: ${Math.max(...speedups).toFixed(2)}×.` : ""} Review correctness checks and timings in Benchmark results.`,
        },
      ]);
      void refresh();
    } catch (e) {
      setError((e as Error).message);
      log(`Evaluation failed: ${(e as Error).message}`);
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          text:
            (e as Error).name === "AbortError"
              ? "Stopped waiting for evaluation. The server may still finish it; reopen the run from history to check."
              : `Evaluation failed: ${(e as Error).message}`,
        },
      ]);
    } finally {
      setBusy(false);
      setActivity("");
      abort.current = null;
    }
  }
  function newSession() {
    if (busy) return;
    pendingRun.current = null;
    const url = new URL(window.location.href);
    url.searchParams.delete("run");
    window.history.replaceState(null, "", url);
    setRun(null);
    setEvidenceOpen(false);
    setMessages([]);
    setActivity("");
    setBottom("terminal");
    setTab("model.py");
    setError("");
    log("Started a new copilot session.");
  }
  const displayCode =
    tab === "model.py"
      ? code
      : tab === "kernel.py"
        ? current?.code ||
          "# Your generated kernel will appear here.\n# Ask the copilot to optimize your reference operator."
        : "# KernelBench workspace\n\n1. Edit your PyTorch reference in model.py.\n2. Configure three input shapes in Run settings.\n3. Generate candidate kernels with the copilot.\n4. Verify correctness and benchmark a candidate.\n\nGPU execution uses the backend configuration.\nYour source is saved locally in this browser.";
  const tokens = (line: string) =>
    line
      .split(
        /(".*?"|'.*?'|#.*$|\b(?:import|from|as|class|def|return|super|self|in|for)\b|\b\d+\b)/g,
      )
      .map((part, i) => (
        <span
          key={i}
          className={
            /^#/.test(part)
              ? "comment"
              : /^["']/.test(part)
                ? "string"
                : /^(import|from|as|class|def|return|super|self|in|for)$/.test(
                      part,
                    )
                  ? "keyword"
                  : /^\d+$/.test(part)
                    ? "number"
                    : ""
          }
        >
          {part}
        </span>
      ));
  return (
    <div className="app">
      <header className="topbar">
        <a
          href="#"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            newSession();
          }}
        >
          <span className="brand-mark">
            <Command size={18} />
          </span>
          KernelBench<span className="workspace-label">Workspace</span>
        </a>
        <div className="top-center">
          <span className="project-dot" />
          Personal workspace
          <ChevronDown size={13} />
        </div>
        <div className="top-actions">
          <span className={`connection ${connected}`}>
            <i />
            {connected === "online"
              ? "Backend connected"
              : connected === "checking"
                ? "Connecting…"
                : "Backend offline"}
          </span>
          <button
            className="avatar"
            onClick={() => setSettings(true)}
            aria-label="Open workspace settings"
          >
            You
          </button>
        </div>
      </header>
      <div className="shell">
        <aside className={`sidebar ${sidebar ? "mobile-open" : ""}`}>
          <div className="sidebar-heading">
            <span>EXPLORER</span>
            <button
              className="icon-button"
              onClick={() => setSidebar(!sidebar)}
              aria-label="Toggle file explorer"
            >
              <PanelLeftClose size={16} />
            </button>
          </div>
          <button
            className="project-folder"
            onClick={() => setSidebar(!sidebar)}
          >
            <ChevronDown size={14} />
            <FolderOpen size={15} />
            kernel-optimization
          </button>
          <div className="files">
            {(["model.py", "kernel.py", "README.md"] as const).map((file) => (
              <button
                key={file}
                className={`file ${tab === file ? "active" : ""}`}
                onClick={() => {
                  setTab(file);
                  setSidebar(false);
                }}
              >
                {file === "README.md" ? (
                  <FileText size={15} />
                ) : (
                  <FileCode2 size={15} />
                )}
                <span>{file}</span>
                {file === "model.py" && <span className="file-dot" />}
              </button>
            ))}
          </div>
          <div className="history-heading">
            <span>RECENT RUNS</span>
            <button
              className="icon-button"
              onClick={() => void refresh()}
              aria-label="Refresh recent runs"
            >
              <RotateCcw size={13} />
            </button>
          </div>
          <div className="run-list">
            {run && <button className="history-item" onClick={() => setEvidenceOpen(true)}>Run evidence & ledger</button>}
            {runs.length ? (
              runs.slice(0, 6).map((item) => (
                <button
                  disabled={busy}
                  className={`history-item ${run?.run_id === item.run_id ? "selected" : ""}`}
                  key={item.run_id}
                  onClick={() => void openRun(item.run_id)}
                >
                  <History size={14} />
                  <span>
                    {item.operator_id}
                    <small>{item.status.replaceAll("_", " ")}</small>
                  </span>
                  {item.best_speedup != null && (
                    <em>{item.best_speedup.toFixed(2)}×</em>
                  )}
                </button>
              ))
            ) : (
              <p className="empty-history">
                Your optimization runs
                <br />
                will appear here.
              </p>
            )}
          </div>
          <div className="sidebar-bottom">
            <div className="workspace-note">
              <span className="little-logo">
                <Zap size={17} />
              </span>
              <div>
                Built for the next iteration.
                <small>Your kernels. A little faster.</small>
              </div>
            </div>
            <button className="settings-nav" onClick={() => setSettings(true)}>
              <Settings2 size={16} />
              Workspace settings
              <ChevronRight size={14} />
            </button>
          </div>
        </aside>
        <main className="workbench">
          {evidenceOpen && run ? <RunEvidence run={run} onBack={() => setEvidenceOpen(false)} onRefresh={() => void openRun(run.run_id)} /> : <>
          <div className="workspace-heading">
            <div>
              <div className="breadcrumb">
                <span>Workspace</span>
                <ChevronRight size={12} />
                <span>kernel-optimization</span>
              </div>
              <h1>Make every cycle count.</h1>
              <p>Your code, with an optimization partner.</p>
            </div>
            <button
              className="button secondary"
              onClick={() => setSettings(true)}
            >
              <Settings2 size={14} />
              Run settings
            </button>
          </div>
          <div className="workspace-grid">
            <section className="editor-panel">
              <div className="editor-tabs">
                <div className="tab-list">
                  {(["model.py", "kernel.py"] as const).map((file) => (
                    <button
                      className={`editor-tab ${tab === file ? "active" : ""}`}
                      key={file}
                      onClick={() => setTab(file)}
                    >
                      <FileCode2 size={14} />
                      {file}
                      {file === "model.py" && <span className="file-dot" />}
                    </button>
                  ))}
                </div>
                <button
                  className="icon-button mobile-files"
                  onClick={() => setSidebar(true)}
                  aria-label="Open files"
                >
                  <FolderOpen size={17} />
                </button>
                <button
                  className="icon-button"
                  aria-label="Copy current file"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(displayCode)
                      .then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      })
                      .catch(() =>
                        setError(
                          "Clipboard unavailable. Select and copy the code manually.",
                        ),
                      );
                  }}
                >
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                </button>
              </div>
              <div className="editor-path">
                kernel-optimization
                <ChevronRight size={11} />
                {tab}
                <span>Python</span>
              </div>
              <div className="code-editor">
                <div className="line-numbers" aria-hidden="true">
                  {displayCode.split("\n").map((_, i) => (
                    <div key={i}>{i + 1}</div>
                  ))}
                </div>
                <div className="source-area">
                  <pre aria-hidden={tab === "model.py"}>
                    {displayCode.split("\n").map((line, i) => (
                      <div key={i}>{tokens(line) || " "}</div>
                    ))}
                  </pre>
                  {tab === "model.py" && (
                    <textarea
                      aria-label="PyTorch reference code"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      spellCheck={false}
                      onKeyDown={(e) => {
                        if (e.key === "Tab") {
                          e.preventDefault();
                          const start = e.currentTarget.selectionStart;
                          const finish = e.currentTarget.selectionEnd;
                          setCode(
                            code.slice(0, start) + "    " + code.slice(finish),
                          );
                          const input = e.currentTarget;
                          requestAnimationFrame(() =>
                            input.setSelectionRange(start + 4, start + 4),
                          );
                        }
                      }}
                    />
                  )}
                </div>
              </div>
              <div className="editor-footer">
                <span>
                  <Circle size={8} />{" "}
                  {tab === "model.py" ? "Locally saved" : "Read only"}
                </span>
                <span>
                  UTF-8 <span>Python</span>
                  <Code2 size={13} />
                </span>
              </div>
              <div
                className={`output-panel ${bottom === "results" ? "results-open" : ""}`}
              >
                <div className="output-tabs">
                  <button
                    className={bottom === "terminal" ? "active" : ""}
                    onClick={() => setBottom("terminal")}
                  >
                    <SquareTerminal size={13} />
                    Terminal
                  </button>
                  <button
                    className={bottom === "results" ? "active" : ""}
                    onClick={() => setBottom("results")}
                  >
                    <Zap size={13} />
                    Benchmark results
                    {current?.evaluations?.length ? (
                      <span className="count">
                        {current.evaluations.length}
                      </span>
                    ) : null}
                  </button>
                  <button
                    className="icon-button"
                    onClick={() =>
                      bottom === "terminal"
                        ? setLogs([])
                        : setBottom("terminal")
                    }
                    aria-label={
                      bottom === "terminal" ? "Clear terminal" : "Close results"
                    }
                  >
                    <X size={14} />
                  </button>
                </div>
                {bottom === "terminal" ? (
                  <div className="terminal" role="log">
                    {logs.map((line, i) => (
                      <div key={i}>
                        <span className="terminal-arrow">›</span>
                        {line}
                      </div>
                    ))}
                    <div className="terminal-prompt">
                      <span>kernelbench</span>
                      <span>~ workspace</span>
                      <b>▎</b>
                    </div>
                  </div>
                ) : (
                  <div className="results">
                    {run?.candidates.length ? (
                      <>
                        <div className="speedup-heading">
                          <strong>Speedup range</strong>
                          <label>
                            Round{" "}
                            <select
                              aria-label="Select round"
                              value={selectedRound}
                              onChange={(event) =>
                                setSelectedRound(Number(event.target.value))
                              }
                            >
                              {rounds.map((round) => (
                                <option key={round} value={round}>
                                  {round + 1}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <div className="speedup-chart">
                          <BarChart
                            data={chartData}
                            xDataKey="name"
                            aspectRatio="auto"
                            className="h-full"
                            valueDomain={[0, "auto"]}
                            aria-label={`Speedup range for round ${selectedRound + 1}`}
                          >
                            <Bar dataKey="low" fill="#819a68" />
                            <Bar dataKey="high" baseKey="low" fill="#c7e99a" />
                            <BarXAxis showAllLabels />
                          </BarChart>
                        </div>
                        <div className="speedup-values">
                          {chartData.map((item) => (
                            <span key={item.name}>
                              {item.name}:{" "}
                              {item.high
                                ? `${item.low.toFixed(2)}×–${item.high.toFixed(2)}×`
                                : "Pending"}
                            </span>
                          ))}
                        </div>
                        {run.candidates.map((item, i) => (
                          <button
                            onClick={() => {
                              setCandidate(i);
                              setTab("kernel.py");
                            }}
                            className={`result-row ${candidate === i ? "selected" : ""}`}
                            key={item.candidate_id}
                          >
                            <span>Candidate {i + 1}</span>
                            <span>
                              {item.evaluations
                                ?.at(-1)
                                ?.status.replaceAll("_", " ") ||
                                "Not evaluated"}
                            </span>
                            <span>
                              {item.evaluations
                                ?.at(-1)
                                ?.results?.some((r) => r.speedup)
                                ? `${Math.max(...item.evaluations.at(-1)!.results!.map((r) => r.speedup || 0)).toFixed(2)}×`
                                : "—"}
                            </span>
                          </button>
                        ))}
                        <button
                          className="button secondary evaluate"
                          disabled={busy || !current}
                          onClick={() => void evaluate()}
                        >
                          {busy ? (
                            <Loader2 size={13} className="spin" />
                          ) : (
                            <Play size={13} />
                          )}
                          Verify & benchmark candidate {candidate + 1}
                        </button>
                      </>
                    ) : (
                      <p>
                        Generate a kernel to see correctness checks and GPU
                        timings.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>
            <section className="copilot-panel">
              <div className="copilot-header">
                <span>
                  <span className="copilot-symbol">
                    <Sparkles size={16} />
                  </span>
                  AI copilot<span className="beta">BETA</span>
                </span>
                <div>
                  <button
                    className="icon-button"
                    disabled={busy}
                    onClick={newSession}
                    aria-label="New conversation"
                  >
                    <Plus size={17} />
                  </button>
                  <button
                    className="icon-button"
                    onClick={() => setSettings(true)}
                    aria-label="Copilot settings"
                  >
                    <Settings2 size={16} />
                  </button>
                </div>
              </div>
              <div className="conversation">
                <div className="copilot-intro">
                  <div className="intro-symbol">
                    <Sparkles size={24} />
                  </div>
                  <h2>
                    A faster kernel starts
                    <br />
                    with a conversation.
                  </h2>
                  <p>
                    Bring your PyTorch operator.
                    <br />
                    We’ll work on the next iteration together.
                  </p>
                </div>
                {messages.length === 0 ? (
                  <>
                    <div className="context-attached">
                      <FileCode2 size={14} />
                      <span>model.py</span>
                      <span>In context</span>
                      <Check size={12} />
                    </div>
                    <div className="starter-message">
                      <div className="message-label">
                        <span className="assistant-avatar">
                          <Sparkles size={11} />
                        </span>
                        Copilot
                      </div>
                      <p>
                        I can help turn your PyTorch operator into an optimized
                        GPU kernel.
                      </p>
                      <p>Here’s the plan:</p>
                      <ol>
                        <li>
                          <span>Review</span> your reference operator
                        </li>
                        <li>
                          <span>Check</span> three input shapes
                        </li>
                        <li>
                          <span>Generate</span> kernels, then benchmark
                        </li>
                      </ol>
                      <span className="ready-label">
                        <i />
                        Ready when you are
                      </span>
                    </div>
                    <div className="suggestions">
                      <span>START WITH A PROMPT</span>
                      {[
                        "Optimize this operator",
                        "Generate three kernel candidates",
                        "Check my input shapes",
                      ].map((text, i) => (
                        <button
                          key={text}
                          onClick={() => {
                            if (i === 2) {
                              setSettings(true);
                            } else setPrompt(text);
                          }}
                        >
                          {i === 0 ? (
                            <Zap size={14} />
                          ) : i === 1 ? (
                            <Code2 size={14} />
                          ) : (
                            <Cpu size={14} />
                          )}
                          <span>{text}</span>
                          <ArrowUpRight size={13} />
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="messages">
                    {messages.map((message, i) => (
                      <div className={`message ${message.role}`} key={i}>
                        <div className="message-label">
                          <span
                            className={
                              message.role === "assistant"
                                ? "assistant-avatar"
                                : "user-avatar"
                            }
                          >
                            {message.role === "assistant" ? (
                              <Sparkles size={11} />
                            ) : (
                              "J"
                            )}
                          </span>
                          {message.role === "assistant" ? "Copilot" : "You"}
                        </div>
                        <p>{message.text}</p>
                      </div>
                    ))}
                  </div>
                )}
                {busy && (
                  <div className="working" role="status">
                    <Loader2 size={14} className="spin" />
                    {activity || "Working with your backend…"}
                  </div>
                )}
                <div ref={end} />
              </div>
              {error && (
                <div className="error-message" role="alert">
                  <button
                    className="sign-in-link"
                    onClick={() => setSettings(true)}
                  >
                    Account settings
                  </button>
                  <span>{error}</span>
                  <button
                    className="icon-button"
                    onClick={() => setError("")}
                    aria-label="Dismiss error"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
              <div className="composer-wrap">
                <form
                  className="composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void generate();
                  }}
                >
                  <textarea
                    aria-label="Message AI copilot"
                    placeholder="Ask copilot to optimize your code…"
                    value={prompt}
                    disabled={busy}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void generate();
                      }
                    }}
                  />
                  <div className="composer-tools">
                    <button
                      type="button"
                      className="context-chip"
                      onClick={() => setTab("model.py")}
                    >
                      <FileCode2 size={12} />
                      model.py
                    </button>
                    <span>↵</span>
                    {busy ? (
                      <button
                        type="button"
                        className="send-button"
                        onClick={() => abort.current?.abort()}
                        aria-label="Stop waiting"
                      >
                        <X size={16} />
                      </button>
                    ) : (
                      <button
                        className="send-button"
                        type="submit"
                        aria-label="Send message"
                      >
                        <ArrowUp size={17} />
                      </button>
                    )}
                  </div>
                </form>
                <div className="composer-caption">
                  <span>
                    <span className="model-dot" />
                    Model set by backend
                  </span>
                  <span>Review generated code.</span>
                </div>
              </div>
            </section>
          </div>
          <footer className="statusbar">
            <span>
              <span className="status-dot" />
              All changes saved locally
            </span>
            <span>
              <Cpu size={12} />
              GPU not checked
              <span className="status-divider" />3 input shapes
              <span className="status-divider" />
              {dtype.toUpperCase()}
            </span>
            <button onClick={() => setSettings(true)}>
              Configure
              <ArrowUpRight size={12} />
            </button>
          </footer>
          </>}
        </main>
      </div>
      {settings && (
        <div className="settings-backdrop" onClick={() => setSettings(false)}>
          <section
            className="settings-panel"
            onClick={(e) => e.stopPropagation()}
            aria-label="Run settings"
          >
            <div className="settings-title">
              <h2>Run settings</h2>
              <button
                className="icon-button"
                onClick={() => setSettings(false)}
                aria-label="Close settings"
              >
                <X size={18} />
              </button>
            </div>
            <Account onSuccess={() => {
              setSettings(false);
              void refresh();
            }} />
            <p>Configure the reference inputs before generating a kernel.</p>
            <label>
              Input shapes <span>one shape per line</span>
              <textarea
                value={shapes}
                onChange={(e) => setShapes(e.target.value)}
                rows={4}
              />
            </label>
            <label>
              Precision
              <select value={dtype} onChange={(e) => setDtype(e.target.value)}>
                <option value="fp32">Float32 · FP32</option>
                <option value="fp16">Float16 · FP16</option>
                <option value="bf16">BFloat16 · BF16</option>
              </select>
            </label>
            <p className="settings-note">
              The backend controls the execution GPU and model. Their active
              configuration has not been verified in this session.
            </p>
            <div className="backend-row">
              <span>
                Backend {connected === "online" ? "connected" : "unavailable"}
              </span>
              <button
                className="button secondary"
                onClick={() => void refresh()}
              >
                <RotateCcw size={13} />
                Reconnect
              </button>
            </div>
            <button
              className="button primary"
              onClick={() => {
                try {
                  parsedShapes();
                  setSettings(false);
                  setError("");
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Save configuration
              <Check size={14} />
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
