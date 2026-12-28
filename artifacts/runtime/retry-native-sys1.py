import json, os
from pathlib import Path
from dotenv import dotenv_values
for key, value in dotenv_values('.env').items():
    if value is not None: os.environ.setdefault(key,value)
os.environ.update(DATABASE_URL='', KERNELBENCH_DB='/home/aman/.local/share/kernelbench/kernelbench.sqlite3',
    KERNELBENCH_API_PORT='8767')
from kernelbench.api import create_app
from kernelbench.config import Settings
app = create_app(Settings.from_env())
rid = 'run-50d545ebc6c1'
token = app.state.issue_workflow_token(rid, ranking_only=True)
try:
    app.state.harness_runner.rank(rid, token)
except Exception as error:
    print(type(error).__name__)
run = app.state.ledger.get_run(rid)
calls = [e for e in run['events'] if e['event_type']=='model.call' and e['data']['role']=='sys1']
for call in calls[-1:]:
    print(json.dumps({'prompt_bytes':len(call['data']['prompt'].encode()),
                      'output':json.loads(call['data']['output'])}))
assert not run['approvals']
