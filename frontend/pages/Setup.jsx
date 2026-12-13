export default function Setup() {
  return <>
    <main id={"main"}>
      <div className={"heading"}>
        <div>
          <h1>{"From operator to evidence."}</h1>
          <p>{"Define a PyTorch baseline and configure your optimization run."}</p>
        </div>
      </div>
      <p id={"status"} role={"status"} />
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
          <form id={"open-form"}>
            <label htmlFor={"run-id"}>{"Open an existing run"}</label>
            <div className={"inline"}>
              <input id={"run-id"} placeholder={"run-…"} required maxLength={"128"} />
              <button>{"Open run"}</button>
            </div>
          </form>
        </div>
        <form id={"create-form"} className={"editor-form"}>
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
          <label htmlFor={"reference"}>{"PyTorch reference"}</label>
          <textarea id={"reference"} name={"reference_code"} rows={"7"} required maxLength={"100000"} spellCheck={"false"} defaultValue={"import torch\n\ndef reference(x):\n    return torch.relu(x)"} />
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
            <button className={"primary"}>{"Create run"}</button>
          </div>
        </form>
      </section>
    </main>
  </>;
}
