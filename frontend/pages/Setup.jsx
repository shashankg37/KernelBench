import CodeEditor from '../CodeEditor';
import useAction from '../useAction';
import { api, runPath, runUrl } from '../workbench-api';

export default function Setup({ initial }) {
  const action = useAction();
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
        iteration_budget: Number(fields.iteration_budget),
        gpu_time_budget_seconds: Number(fields.gpu_time_budget_seconds),
        playbook_rule_ids: fields.playbook_rule_ids.split(',').map(id => id.trim()).filter(Boolean),
      });
      location.assign(runUrl('candidates', run.run_id));
    });
  }
  return <>
    <main id={"main"}>
      <div className={"heading"}>
        <div>
          <h1>{"From operator to evidence."}</h1>
          <p>{"Define a PyTorch baseline and configure your optimization run."}</p>
        </div>
      </div>
      <p id="status" role="status" className={initial.error || action.error ? "error" : undefined}>{initial.error || action.message}</p>
      <section id={"setup"} className={"setup"}>
        <div className={"section-intro"}>
          <h2>{"Start with PyTorch"}</h2>
          <p>
            {"The reference defines "}
            <code>{"reference(x)"}</code>
            {". Candidates define "}
            <code>{"kernel(x)"}</code>
            {" and are checked before GPU execution."}
          </p>
          <form id="open-form" onSubmit={openRun}>
            <label htmlFor={"run-id"}>{"Open an existing run"}</label>
            <div className={"inline"}>
              <input name="run_id" id="run-id" placeholder={"run-…"} required maxLength={"128"} />
              <button disabled={disabled}>Open run</button>
            </div>
          </form>
        </div>
        <form id="create-form" className="editor-form" onSubmit={createRun}>
          <div className={"fields"}>
            <label>
              {"Operator ID"}
              <input name={"operator_id"} required maxLength={"128"} defaultValue={"elementwise-relu"} />
            </label>
            <label>
              {"Data type"}
              <select name={"dtype"}>
                <option value={"fp32"}>{"Float32"}</option>
                <option value={"fp16"}>{"Float16"}</option>
                <option value={"bf16"}>{"BFloat16"}</option>
              </select>
            </label>
            <label>
              {"Dataset split"}
              <select name={"split"}>
                <option value={"user"}>{"User"}</option>
                <option value={"dev"}>{"Dev"}</option>
                <option value={"held_out"}>{"Held out"}</option>
              </select>
            </label>
          </div>
          <div className="code-label">PyTorch reference</div>
          <CodeEditor id="reference" name="reference_code" label="PyTorch reference" required defaultValue={"import torch\n\ndef reference(x):\n    return torch.relu(x)"} />
          <div className={"fields"}>
            <label>
              {"Shapes (JSON)"}
              <input name={"shapes"} required defaultValue={"[[1024], [4096]]"} />
            </label>
            <label>
              {"Iteration budget"}
              <input name={"iteration_budget"} type={"number"} min={"1"} max={"50"} required defaultValue={"3"} />
            </label>
            <label>
              {"GPU budget (seconds)"}
              <input name={"gpu_time_budget_seconds"} type={"number"} min={"1"} max={"3600"} required defaultValue={"300"} />
            </label>
          </div>
          <label>
            {"Playbook rule IDs (comma separated, optional)"}
            <input name={"playbook_rule_ids"} placeholder={"pb-…"} />
          </label>
          <div className={"form-footer"}>
            <span>{"Creates a ledger entry. GPU execution starts separately."}</span>
            <button className="primary" disabled={disabled}>Create run</button>
          </div>
        </form>
      </section>
    </main>
  </>;
}
