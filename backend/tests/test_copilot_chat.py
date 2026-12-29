from dataclasses import replace
import json
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.copilot import PlanSettings
from kernelbench.ledger import Ledger

CODE = "import torch\n\ndef reference(x):\n    return torch.relu(x)"


@pytest.fixture
def chat_app(tmp_path):
    settings = Settings(database_path=tmp_path / 'chat.sqlite', api_host='127.0.0.1', api_port=8765,
                        colab_worker_url='', colab_worker_token='', execution_timeout_seconds=300,
                        generator_model='agnes-3.0-flash', planner_model='agnes-3.0-flash', generator_selector='test',
                        generator_api_key='fixture-key')
    ledger = Ledger(settings.database_path)
    app = create_app(settings, ledger)
    client = TestClient(app)
    assert client.post('/auth/register', json={'email': 'chat@example.com', 'password': 'test-password-for-chat'}).status_code == 201
    return client, ledger, settings


def test_chat_receives_code_and_followup_history_and_survives_restart(chat_app):
    client, ledger, settings = chat_app
    with patch('kernelbench.copilot_chat.complete', return_value={'content': 'This computes ReLU.'}) as model:
        first = client.post('/copilot/chat', json={'message': 'Explain this', 'reference_code': CODE}).json()
        prompt = model.call_args.args[1][-1]['content']
        assert CODE in json.loads(prompt.split('Attached workspace data:\n')[1])['reference_code']
        second = client.post('/copilot/chat', json={'message': 'What about negative inputs?', 'conversation_id': first['conversation_id']}).json()
        history = model.call_args.args[1]
        assert any(m['role'] == 'assistant' and m['content'] == 'This computes ReLU.' for m in history)
        assert len(second['messages']) == 4
        assert CODE in json.loads(history[-1]['content'].split('Attached workspace data:\n')[1])['reference_code']
    restored = TestClient(create_app(settings, ledger))
    restored.cookies.update(client.cookies)
    assert len(restored.get('/copilot/chats/' + first['conversation_id']).json()['messages']) == 4
    assert ledger.list_runs() == []


def test_chat_can_prepare_existing_plan_without_executing(chat_app):
    client, ledger, _ = chat_app
    tool = {'tool_calls': [{'id': 'call-1', 'type': 'function', 'function': {'name': 'prepare_optimization', 'arguments': json.dumps({'instruction': 'Optimize this ReLU with three shapes'})}}]}
    with patch('kernelbench.copilot_chat.complete', side_effect=[tool, {'content': 'Review this optimization plan.'}]), patch('kernelbench.copilot.propose_settings', return_value=(PlanSettings(), None)):
        response = client.post('/copilot/chat', json={'message': 'Optimize my code', 'reference_code': CODE})
    assert response.status_code == 200
    plan = response.json()['messages'][-1]['plan_session']
    assert plan['plan']['spec']['reference_code'] == CODE
    assert len(plan['plan']['spec']['shapes']) == 3
    assert client.get('/copilot/sessions/' + plan['session_id']).status_code == 200
    assert ledger.list_runs() == []
    # Confirmation is still mandatory at the existing endpoint.
    assert client.post('/copilot/sessions/' + plan['session_id'] + '/decision', json={'revision': 1, 'decision': 'confirm'}).status_code == 422


def test_chat_ownership_is_enforced(chat_app):
    client, _, _ = chat_app
    with patch('kernelbench.copilot_chat.complete', return_value={'content': 'Hello'}):
        cid = client.post('/copilot/chat', json={'message': 'Hello'}).json()['conversation_id']
    client.post('/auth/logout')
    assert client.post('/copilot/chat', json={'message': 'Hello'}).status_code == 401
    client.post('/auth/register', json={'email': 'other@example.com', 'password': 'other-test-password'})
    assert client.get('/copilot/chats/' + cid).status_code == 404
    assert client.post('/copilot/chat', json={'message': 'Continue', 'conversation_id': cid}).status_code == 404


def test_unknown_model_action_never_dispatches(chat_app):
    client, ledger, _ = chat_app
    with patch('kernelbench.copilot_chat.complete', return_value={'tool_calls': [{'id': 'bad', 'function': {'name': 'execute_shell', 'arguments': '{}'}}]}):
        response = client.post('/copilot/chat', json={'message': 'Explain this', 'reference_code': CODE})
    assert response.status_code == 502
    assert ledger.list_runs() == []


def test_missing_model_key_is_explicit(chat_app):
    client, ledger, settings = chat_app
    app = create_app(replace(settings, generator_api_key=''), ledger)
    other = TestClient(app)
    other.cookies.update(client.cookies)
    result = other.post('/copilot/chat', json={'message': 'Hello'})
    assert result.status_code == 503
    assert 'AGNES_API_KEY' in result.json()['detail']
