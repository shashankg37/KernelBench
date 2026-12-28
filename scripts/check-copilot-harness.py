"""Real Harness integration check with GPU execution deliberately unconfigured.

Uses the installed Harness runtime and model account. It can make model calls,
but cannot allocate a GPU: the temporary backend has no GPU worker credentials.
No production database, backend, profile or model account is modified.
"""
import argparse
from dataclasses import replace
import json
import os
from pathlib import Path
import socket
import tempfile
import threading
import time

import httpx
import uvicorn


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file')
    args = parser.parse_args()
    if args.env_file:
        from dotenv import dotenv_values
        for key, value in dotenv_values(args.env_file).items():
            if value is not None:
                os.environ.setdefault(key, value)
    with tempfile.TemporaryDirectory(prefix='kernelbench-harness-check-') as directory:
        os.environ['DATABASE_URL'] = ''
        os.environ['KERNELBENCH_DB'] = str(Path(directory) / 'bootstrap.sqlite')
        from kernelbench.api import create_app
        from kernelbench.config import Settings
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        settings = replace(Settings.from_env(), database_path=Path(directory) / 'check.sqlite',
                           api_port=port, auth_enabled=True, public_origin='', generator_api_key='',
                           execution_backend='colab', colab_worker_url='', colab_worker_token='')
        app = create_app(settings)
        app.state.harness_runner.check_ready()
        server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', port=port, log_level='error'))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 10
            while not server.started and time.monotonic() < deadline:
                time.sleep(.1)
            with httpx.Client(base_url=f'http://127.0.0.1:{port}', timeout=20) as client:
                response = client.post('/auth/register', json={'email': 'integration@example.com', 'password': 'temporary-smoke-password'})
                response.raise_for_status()
                plan = client.post('/copilot/plans', json={'message': 'Optimize this operator.',
                    'reference_code': 'import torch\n\ndef reference(x):\n    return torch.relu(x)\n'})
                plan.raise_for_status()
                sid = plan.json()['session_id']
                started = client.post(f'/copilot/sessions/{sid}/decision', json={
                    'revision': 1, 'decision': 'confirm', 'confirm_gpu_spend': True})
                started.raise_for_status()
                run_id = started.json()['run_id']
                deadline = time.monotonic() + settings.harness_timeout_seconds + 20
                while time.monotonic() < deadline:
                    status = client.get(f'/copilot/runs/{run_id}/status')
                    status.raise_for_status()
                    result = status.json()
                    if result['done']:
                        break
                    time.sleep(2)
                else:
                    raise RuntimeError('Harness check did not finish before its deadline')
                events = result['run']['events']
                claimed = any(e['event_type'] == 'harness.claimed' for e in events)
                calls = [e for e in events if e['event_type'] == 'model.call']
                candidates = result['run']['candidates']
                evaluations = [e for c in candidates for e in c.get('evaluations', [])]
                evidence = {'real_harness_claimed': claimed, 'recorded_model_calls': len(calls),
                            'candidates': len(candidates), 'evaluation_statuses': [e['status'] for e in evaluations],
                            'gpu_allocations_started': 0, 'approvals': len(result['run']['approvals'])}
                if not claimed or not calls or len(candidates) != 3:
                    print(json.dumps({**evidence, 'explanation': result['explanation']}))
                    raise RuntimeError('Real Harness handoff did not complete generation')
                assert not result['run']['approvals'] and not result['review']
                assert all(e['status'] == 'not_configured' for e in evaluations)
                print(json.dumps(evidence))
        finally:
            server.should_exit = True
            thread.join(timeout=10)


if __name__ == '__main__':
    main()
