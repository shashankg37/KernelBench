import DropdownSelect from '../DropdownSelect';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel } from '../../src/components/lightswind/dropdown-menu';
import { useState } from 'react';
import CodeEditor from '../CodeEditor';
import useAction from '../useAction';
import { api, runPath, runUrl } from '../workbench-api';

export default function Setup({ initial }) {
  const action = useAction();
  const [runId, setRunId] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const recentRuns = [...(initial.recentRuns ?? [])].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')).slice(0, 12);
  const disabled = initial.loading || !!initial.error || action.busy;
  function openRun(event) {
    event.preventDefault();
    const id = new FormData(event.currentTarget).get('run_id').trim();
    action.perform('Opening run…', async () => {
      const run = await api(runPath(id));
      location.assign(runUrl('candidates', run.run_id));
    });
  }
  function createRun(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    action.perform('Creating the run…', async () => {
      if (!fields.reference_code.trim() || fields.reference_code.length > 100000) throw new Error('Provide reference code between 1 and 100,000 characters.');
      let shapes;
      try { shapes = JSON.parse(fields.shapes); }
      catch { throw new Error('Shapes must be JSON, for example [[1024], [32, 64]].'); }
      if (!Array.isArray(shapes) || !shapes.length || shapes.length > 32 ||
          !shapes.every(shape => Array.isArray(shape) && shape.length && shape.length <= 8 &&
            shape.every(n => Number.isSafeInteger(n) && n > 0))) {
        throw new Error('Provide 1–32 shapes with 1–8 positive integer dimensions each.');
      }
      const run = await api('/runs', {
        ...fields, shapes: shapes.map(shape => ({ shape })),
        rtol: Number(fields.rtol), atol: Number(fields.atol),
        iteration_budget: Number(fields.iteration_budget),
      });
      location.assign(runUrl('candidates', run.run_id));
    });
  }
  return <>
    <main id={"main"}>
      <div className={"heading"}>
        <div>
          <h1>{"From operator to evidence."}</h1>
        </div>
      </div>
      <p id="status" role="status" className={initial.error || action.error ? "error" : undefined}>{initial.error || action.message}</p>
      <section id="setup" className="setup setup-redesigned">
        <div className="setup-topbar">
          <h2>Start with PyTorch</h2>
          <form id="open-form" onSubmit={openRun}>
            <label htmlFor="run-id">Open an existing run</label>
            <div className="open-run-controls">
              <DropdownMenu open={pickerOpen} onOpenChange={setPickerOpen}>
                <div className="combined-run-picker">
                  <input value={runId} onChange={event => setRunId(event.target.value)} name="run_id" id="run-id" placeholder="Enter a run ID or choose a recent run" required maxLength="128" autoComplete="off" />
                  <DropdownMenuTrigger className="run-picker-toggle" disabled={initial.loading || !recentRuns.length} aria-label="Choose a recent run" aria-haspopup="menu" aria-controls={pickerOpen ? 'recent-runs-menu' : undefined} onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setPickerOpen(true); } }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                  </DropdownMenuTrigger>
                </div>
                <DropdownMenuContent id="recent-runs-menu" className="kb-dropdown-menu" role="menu" aria-label="Recent runs" align="end" sideOffset={8}
                  ref={node => node?.querySelector('[role="menuitem"]')?.focus({ preventScroll: true })}
                  onKeyDown={event => {
                    const items = [...event.currentTarget.querySelectorAll('[role="menuitem"]')];
                    const index = items.indexOf(document.activeElement);
                    const next = event.key === 'ArrowDown' ? items[(index + 1) % items.length] : event.key === 'ArrowUp' ? items[(index - 1 + items.length) % items.length] : event.key === 'Home' ? items[0] : event.key === 'End' ? items.at(-1) : null;
                    if (next) { event.preventDefault(); next.focus({ preventScroll: true }); }
                    if (event.key === 'Tab') { setPickerOpen(false); document.getElementById('run-id')?.focus(); }
                  }}>
                  <DropdownMenuLabel>Recent runs</DropdownMenuLabel>
                  {recentRuns.map(run => <DropdownMenuItem key={run.run_id} className="kb-dropdown-item" role="menuitem" tabIndex={0} onClick={() => { setRunId(run.run_id); setPickerOpen(false); document.getElementById('run-id')?.focus(); }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setRunId(run.run_id); setPickerOpen(false); document.getElementById('run-id')?.focus(); } }}>
                    <span><strong>{run.operator_id}</strong><small className="recent-run-meta">{run.run_id} · {run.status?.replaceAll('_', ' ')}</small></span>
                  </DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
              <button disabled={disabled}>Open run</button>
            </div>
          </form>
        </div>
        <form id="create-form" className="editor-form setup-create-form" onSubmit={createRun}>
          <div className="setup-code-column">
            <CodeEditor id="reference" name="reference_code" label="PyTorch reference" required compactControls height={430} defaultValue={"import torch\n\ndef reference(x):\n    return torch.relu(x)"} />
            <p>Define <code>reference(*args)</code> or a <code>Model</code> class with <code>forward</code>. Candidates define <code>kernel(*args)</code> with matching arguments and outputs.</p>
            <p>For multiple inputs, indices, or constrained values, add <code>make_inputs(shape, dtype, device)</code> returning a list of arguments or a dictionary of keyword arguments. KernelBench-style <code>get_inputs()</code> and <code>get_init_inputs()</code> are also supported. Outputs may contain tensors, tuples, lists, and dictionaries.</p>
            <details><summary>Example: matrix multiplication with two inputs</summary><pre>{`import torch

def reference(x, weight):
    return torch.relu(x @ weight)

def make_inputs(shape, dtype, device):
    return [torch.randn(shape, dtype=dtype, device=device),
            torch.randn((shape[-1], 32), dtype=dtype, device=device)]`}</pre><p>Try shapes <code>[[3, 17], [8, 64]]</code>. Use valid integer indices or positive values in your factory when the operator requires them.</p></details>
          </div>
          <section className="setup-options" aria-labelledby="setup-options-title">
            <h2 id="setup-options-title">Run configuration</h2>
            <div className="fields">
              <label>Operator ID
                <input name="operator_id" required maxLength="128" defaultValue="elementwise-relu" />
              </label>
              <label>Data type
                <DropdownSelect name="dtype">
                  <option value="fp32">Float32</option>
                  <option value="fp16">Float16</option>
                  <option value="bf16">BFloat16</option>
                </DropdownSelect>
              </label>
              <label>Shapes (JSON)
                <input name="shapes" required defaultValue="[[1024], [4096]]" />
              </label>
              <label>Iteration budget
                <input name="iteration_budget" type="number" min="1" max="50" required defaultValue="3" />
              </label>
            </div>
            <div className="fields">
              <label>Relative tolerance<input name="rtol" type="number" min="0" max="1" step="any" required defaultValue="0.00001" /></label>
              <label>Absolute tolerance<input name="atol" type="number" min="0" max="1" step="any" required defaultValue="0.00001" /></label>
            </div>
            <div className="form-footer">
              <button className="primary" disabled={disabled}>Create run</button>
            </div>
          </section>
        </form>
      </section>
    </main>
  </>;
}
