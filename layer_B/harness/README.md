# Agnes Harness for Layer B

The standalone `kernelbench.layer-b@0.1.0` workflow runs the Layer B feedback loop through the Agnes Harness primary model. It uses the Layer B API for redacted evidence, persistent diagnoses and drafts, deterministic replay and review. It has no dependency on the kernel optimization plugin.

## Setup in WSL

Use the existing pinned Agnes Harness checkout at `$HOME/src/agnes-harness`, built with its toolchain. Set `AGNES_HARNESS_ROOT` or `MISE_BIN` if your paths differ. The setup script checks the pinned revision in `scripts/agnes-harness-revision.txt`.

```bash
python3 -m venv "$HOME/.cache/layer-b-venv"
"$HOME/.cache/layer-b-venv/bin/python" -m pip install -r layer_B/requirements.txt
bash layer_B/harness/install.sh
bash layer_B/harness/verify.sh
bash layer_B/harness/run.sh -p demo --mode json
```

Installation builds the plugin and installs it into the `local-dev` Harness profile. The profile must have a configured model route and credentials. The launcher selects the route for `agnes-3.0-pro` from the resolved profile. Set `LAYER_B_HARNESS_MODEL` at installation to select another configured model. The plugin refuses a different primary model. Set `LAYER_B_HARNESS_PROFILE` to use another existing profile. Re-run installation after changing these settings.

`install.sh` writes non-secret settings to the ignored `runtime.json`. Set `LAYER_B_API_URL` at installation to change the default `http://127.0.0.1:8766`. The launcher starts a local API if necessary and stops only the API process it started. Set `LAYER_B_PYTHON` for a different interpreter. For a non-default API URL, start that API separately.

## Workflow

Use `demo` to generate four synthetic fault scenarios. Pass a cluster ID to process one existing cluster, or another prompt to process current clusters. Harness calls the selected model for diagnosis and patch generation using redacted failure evidence. The backend validates and stores both outputs, then runs three-seed replay. Sealed passing cases stay inside the evaluator.

The workflow returns patch IDs and eligibility. Review each patch with `python -m layer_B.cli inspect PATCH_ID` and record a human decision with `python -m layer_B.cli decide PATCH_ID` using the same database and environment as the API. Approval is deliberately unavailable to the Harness workflow. Approved versions, scores and Playbook entries are persisted by Layer B, with Langfuse write-back when configured.

## Verification

`bash layer_B/harness/verify.sh` runs the plugin tests. With the Layer B API running, set `LAYER_B_INTEGRATION=1` to also run the cross-language bridge test using a simulated model. This test creates synthetic records in the API database, so use a test database.

A real Harness session additionally requires a supported local workspace runtime and a working provider route. On this machine the session launch returned `E_SANDBOX_WORKSPACE` with the required backend unavailable. Plugin installation and bridge tests succeeded, but live Harness model inference remains unverified until that environment is available.

The Harness provider diagnostic reached the models endpoint, but reported a model mismatch for the profile's default `agnes-3.0-flash`. The explicit Pro gateway conformance probe also failed. Its scenarios include tool calls and other capabilities beyond this text-only workflow, so it does not establish whether Pro text inference works. Confirm the account's model route before relying on live execution.

