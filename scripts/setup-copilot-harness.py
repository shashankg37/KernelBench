"""Connect the installed WSL Harness to the existing backend model account."""
import json
import os
from pathlib import Path
import subprocess
import sys

from dotenv import load_dotenv, set_key

root = Path(__file__).resolve().parents[1]
load_dotenv(root / '.env')
sys.path.insert(0, str(root / 'backend'))
from kernelbench.config import Settings

settings = Settings.from_env()
node = '/home/agnes/.local/share/mise/installs/node/24.20.0/bin/node'
harness = '/home/agnes/src/agnes-harness/agnes.mjs'
workspace = '/home/agnes/workspaces/kernelbench-copilot'
prefix = ['wsl.exe', '-d', 'Ubuntu-24.04', '--cd', workspace, '--', node, harness]


def cli(*args, payload=None):
    result = subprocess.run(prefix + list(args), input=None if payload is None else json.dumps(payload),
                            capture_output=True, text=True, timeout=120)
    if result.returncode:
        # Do not print provider/credential diagnostics.
        raise SystemExit('Harness setup failed for ' + args[0] + '; exit ' + str(result.returncode))
    return json.loads(result.stdout) if result.stdout.strip().startswith(('{', '[')) else None


account_id = settings.generator_selector.split('/')[0].removeprefix('account-')
if not account_id or not settings.generator_api_key:
    raise SystemExit('Configure AGNES_GENERATOR_SELECTOR and AGNES_API_KEY in the backend environment first.')
snapshot = cli('api', '_agnes/v1/config.get', '--json')
accounts = snapshot.get('accounts', [])
if not any(item.get('accountId') == account_id for item in accounts):
    if accounts:
        raise SystemExit('Harness contains another model account. Set the backend selector to that account before continuing.')
    payload = {'providerId': 'agnes-ai', 'baseUrl': settings.generator_api_base_url,
               'apiKey': settings.generator_api_key, 'accountId': account_id,
               'label': 'KernelBench copilot', 'model': settings.generator_model,
               'expectedRevision': snapshot['revision']}
    cli('api', '_agnes/v1/config.save', '--json', '--params', '-', payload=payload)
cli('plugins', 'add', workspace + '/.agh/plugins/optimization', '--yes')
set_key(str(root / '.env'), 'KERNELBENCH_HARNESS_COMMAND', json.dumps([sys.executable.replace('\\', '/'), (root / 'scripts/harness-wsl.py').as_posix()]))
set_key(str(root / '.env'), 'KERNELBENCH_HARNESS_WORKSPACE', root.as_posix())
print('Installed WSL Harness connected to the existing model account. Restart the existing API port with scripts/serve-copilot-backend.py.')
