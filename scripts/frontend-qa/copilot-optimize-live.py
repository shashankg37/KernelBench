"""Run one bounded, real optimization through the existing copilot workflow."""
import json
from pathlib import Path
import secrets
import time

import httpx

out = Path('artifacts/copilot')
out.mkdir(parents=True, exist_ok=True)
with httpx.Client(base_url='http://127.0.0.1:4174/api', timeout=180) as client:
    client.post('/auth/register', json={'email': f'copilot-run-{secrets.token_hex(5)}@example.invalid', 'password': secrets.token_urlsafe(24)}).raise_for_status()
    code = 'import torch\n\ndef reference(x):\n    return torch.relu(x)\n'
    reply = client.post('/copilot/chat', json={'message': 'Optimize this operator. Prepare an optimization plan.', 'reference_code': code})
    reply.raise_for_status()
    session = reply.json()['messages'][-1]['plan_session']
    assert session
    spec = session['plan']['spec']
    settings = {key: spec[key] for key in ['dtype', 'rtol', 'atol']}
    settings.update(shapes=[{'shape': s} for s in [[128], [1024], [513]]], iteration_budget=1, gpu_time_budget_seconds=90)
    edited = client.post(f"/copilot/sessions/{session['session_id']}/decision", json={'revision': session['plan']['revision'], 'decision': 'edit', 'settings': settings})
    edited.raise_for_status()
    session = edited.json()
    started = client.post(f"/copilot/sessions/{session['session_id']}/decision", json={'revision': session['plan']['revision'], 'decision': 'confirm', 'confirm_gpu_spend': True})
    started.raise_for_status()
    run_id = started.json()['run_id']
    (out / 'optimization-run-id.txt').write_text(run_id)
    print('Started real copilot optimization: ' + run_id, flush=True)
    deadline = time.monotonic() + 480
    previous = None
    while time.monotonic() < deadline:
        response = client.get(f'/copilot/runs/{run_id}/status')
        response.raise_for_status()
        status = response.json()
        events = status['run']['events']
        last = events[-1]['event_type']
        if last != previous:
            print(last, flush=True)
            previous = last
        if status['done']:
            summary = {'run_id': run_id, 'port': 4174, 'done': True, 'status': status['run']['status'],
                       'harness_claimed': any(e['event_type'] == 'harness.claimed' for e in events),
                       'candidates': len(status['run']['candidates']),
                       'evaluations': [{'candidate_id': c['candidate_id'], 'results': c.get('evaluations', [])} for c in status['run']['candidates']],
                       'explanation': status['explanation']}
            (out / 'optimization-verification.json').write_text(json.dumps(summary, indent=2))
            print(json.dumps(summary), flush=True)
            assert summary['harness_claimed'], summary['explanation']
            assert summary['candidates'] == 3, summary['explanation']
            assert any(e['status'] == 'passed' for c in status['run']['candidates'] for e in c.get('evaluations', [])), summary['explanation']
            break
        time.sleep(3)
    else:
        raise RuntimeError('Run remains active; inspect the saved run ID before starting anything else.')
