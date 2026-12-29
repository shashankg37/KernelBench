"""Exercise the real routes/projections without requiring a PostgreSQL service."""
import asyncio
import copy
import json
from dataclasses import replace
from threading import RLock
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.ledger import Ledger
from kernelbench.models import ModelCall, RunSpec


class MemoryLedger(Ledger):
    # The production admission, sequence checks and projection run unchanged.
    def __init__(self):
        self.rows = []
        self.lock = RLock()

    def _connect(self):
        return self.lock

    def _lock_run(self, db, run_id):
        pass

    def events(self, run_id=None):
        with self.lock:
            return copy.deepcopy([e for e in self.rows if run_id is None or e['run_id'] == run_id])

    def _transaction_events(self, db, run_id):
        return self.events(run_id)

    def _append_in_transaction(self, db, run_id, event_type, payload):
        event = dict(event_id=len(self.rows) + 1, run_id=run_id, event_type=event_type,
                     created_at='2026-01-01T00:00:00Z', data=copy.deepcopy(payload))
        self.rows.append(event)
        return copy.deepcopy(event)

    def append(self, run_id, event_type, payload):
        with self.lock:
            return self._append_in_transaction(None, run_id, event_type, payload)


@pytest.fixture
def streaming(monkeypatch):
    # Authentication's key store is independent of the event ledger.
    class KeyStore:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def execute(self, *args): return SimpleNamespace(fetchone=lambda: {'value': 'streaming-fixture-secret-key-00000000'})
    monkeypatch.setattr('kernelbench.auth.initialize_schema', lambda _: None)
    monkeypatch.setattr('kernelbench.auth.db_connect', lambda _: KeyStore())
    ledger = MemoryLedger()
    run = ledger.create_run(RunSpec(operator_id='preview', reference_code='def reference(x): return x',
                                    shapes=[{'shape': [17]}], iteration_budget=2))
    app = create_app(replace(Settings.from_env(), auth_enabled=False), ledger)
    client = TestClient(app)
    rid = run['run_id']
    gid = ledger.begin_generation(rid, 0)
    token = app.state.issue_workflow_token(rid, generation_id=gid)
    packet = dict(attempt_id='attempt-1', generation_id=gid, round_index=0, sequence=0,
                  state='running', delta='{"candidates":[{"code":"import triton')
    return app, client, ledger, rid, gid, {'Authorization': 'Bearer ' + token}, packet


def test_progress_is_visible_on_sse_while_generation_remains_incomplete(streaming):
    app, client, ledger, rid, gid, headers, packet = streaming
    path = f'/runs/{rid}/generation-progress'
    assert client.post(path, json=packet, headers=headers).status_code == 201
    # Consume the actual response iterator before the generator has recorded its batch.
    endpoint = next(route.endpoint for route in app.routes if getattr(route, 'path', '') == '/runs/{run_id}/stream')

    class Connected:
        async def is_disconnected(self):
            return False

    async def first_snapshot():
        response = await endpoint(rid, Connected())
        assert response.media_type == 'text/event-stream'
        assert response.headers['x-accel-buffering'] == 'no'
        iterator = response.body_iterator
        try:
            return json.loads((await anext(iterator)).removeprefix('data: '))
        finally:
            await iterator.aclose()

    snapshot = asyncio.run(first_snapshot())
    assert snapshot['candidates'] == []
    assert snapshot['generation_streams'][0]['output'] == packet['delta']
    assert ledger._active_generation(ledger.events(rid))['generation_id'] == gid
    # Reconnecting returns the same complete preview, without relying on Last-Event-ID.
    assert asyncio.run(first_snapshot()) == snapshot

    output = json.dumps({'candidates': [dict(code=f'import triton\n@triton.jit\ndef device_{n}():\n    pass\ndef kernel(x): return x') for n in range(3)]})
    call = ModelCall(role='generator', model='agnes-3.0-flash', selector='account/agnes-3.0-flash',
                     prompt='fixture', output=output, latency_ms=1)
    assert client.post(f'/runs/{rid}/generation/{gid}/model-calls', headers=headers,
                       json=call.model_dump()).status_code == 201
    ledger.complete_generation(rid, gid)
    assert len(ledger.get_run(rid)['candidates']) == 3
    assert client.post(path, json={**packet, 'sequence': 1}, headers=headers).status_code == 409


def test_progress_credentials_sequence_limits_and_retry_replacement(streaming):
    app, client, ledger, rid, gid, headers, packet = streaming
    path = f'/runs/{rid}/generation-progress'
    assert client.post(path, json=packet).status_code == 403
    assert client.post(path, json={**packet, 'generation_id': 'other'}, headers=headers).status_code == 403
    other = ledger.create_run(RunSpec(operator_id='other', reference_code='def reference(x): return x', shapes=[{'shape': [1]}]))
    assert client.post(f'/runs/{other["run_id"]}/generation-progress', json=packet, headers=headers).status_code == 403
    assert client.post(path, json={**packet, 'delta': 'x' * 16385}, headers=headers).status_code == 422
    assert client.post(path, json={**packet, 'sequence': 1}, headers=headers).status_code == 409
    assert client.post(path, json=packet, headers=headers).status_code == 201
    assert client.post(path, json=packet, headers=headers).status_code == 201  # idempotent delivery
    assert ledger.get_run(rid)['generation_streams'][0]['output'] == packet['delta']
    assert client.post(path, json={**packet, 'sequence': 2}, headers=headers).status_code == 409
    failed = {**packet, 'sequence': 1, 'state': 'failed', 'delta': ''}
    assert client.post(path, json=failed, headers=headers).status_code == 201
    assert client.post(path, json={**packet, 'sequence': 2}, headers=headers).status_code == 409
    retry = {**packet, 'attempt_id': 'attempt-2', 'delta': '{"candidates":['}
    assert client.post(path, json=retry, headers=headers).status_code == 201
    assert ledger.get_run(rid)['generation_streams'][0]['output'] == retry['delta']
    ledger.fail_generation(rid, gid, 'fixture stopped')
    assert ledger.get_run(rid)['generation_streams'][0]['state'] == 'failed'
    assert not ledger.get_run(rid)['candidates']


def test_managed_workflow_previews_use_run_scope_and_stop_after_finish(streaming):
    app, client, ledger, rid, gid, _, packet = streaming
    ledger.fail_generation(rid, gid, 'switch to managed fixture')
    ledger.append(rid, 'copilot.confirmed', {'gpu': 'T4'})
    headers = {'Authorization': 'Bearer ' + app.state.issue_workflow_token(rid)}
    packet = {**packet, 'generation_id': None}
    path = f'/runs/{rid}/generation-progress'
    assert client.post(path, json=packet, headers=headers).status_code == 201
    ledger.append(rid, 'run.failed', {'reason': 'provider interrupted'})
    assert ledger.get_run(rid)['generation_streams'][0]['state'] == 'failed'
    assert client.post(path, json={**packet, 'sequence': 1}, headers=headers).status_code == 409
