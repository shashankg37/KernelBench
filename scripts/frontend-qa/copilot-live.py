"""Verify chat and plan creation on the existing port; no GPU execution."""
import json
import secrets
from pathlib import Path

import httpx
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:4174"
CODE = "import torch\n\ndef reference(x):\n    return torch.relu(x)\n"
out = Path("artifacts/copilot")
out.mkdir(parents=True, exist_ok=True)
with httpx.Client(base_url=BASE, timeout=180) as client:
    registration = client.post('/api/auth/register', json={'email': f'copilot-qa-{secrets.token_hex(5)}@example.invalid', 'password': secrets.token_urlsafe(24)})
    registration.raise_for_status()
    chat = client.post('/api/copilot/chat', json={'message': 'Explain what this function does in two sentences.', 'reference_code': CODE, 'file_name': 'reference.py'})
    chat.raise_for_status()
    data = chat.json()
    assert data['messages'][-1]['role'] == 'assistant'
    assert data['messages'][-1]['text'].strip()
    first_answer = data['messages'][-1]['text']
    followup = client.post('/api/copilot/chat', json={'message': 'What happens to negative values in the function we just discussed?', 'conversation_id': data['conversation_id'], 'reference_code': CODE})
    followup.raise_for_status()
    assert len(followup.json()['messages']) == 4
    planned = client.post('/api/copilot/chat', json={'message': 'Optimize this exact ReLU operator. Prepare a plan with three small shapes [128], [1024], [513], one round and a 30-second GPU budget. Do not execute yet.', 'conversation_id': data['conversation_id'], 'reference_code': CODE})
    planned.raise_for_status()
    plan_data = planned.json()
    plan = plan_data['messages'][-1].get('plan_session')
    assert plan and plan['plan']['spec']['reference_code'] == CODE
    assert plan['run_id'] is None
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 1000})
        context.add_cookies([{'name': name, 'value': value, 'url': BASE} for name, value in client.cookies.items()])
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(BASE + '/workbench/setup', wait_until='networkidle')
        assert page.get_by_role('heading', name='New optimization', exact=True).is_visible()
        page.screenshot(path=str(out / 'desktop-collapsed.png'), full_page=True)
        page.get_by_role('button', name='Open AI copilot', exact=True).click()
        page.get_by_role('textbox', name='Message copilot', exact=True).fill('Explain my code in one sentence.')
        page.get_by_role('button', name='Send copilot message', exact=True).click()
        page.locator('.kb-chat-assistant').wait_for(timeout=120000)
        page.screenshot(path=str(out / 'desktop-open.png'), full_page=True)
        page.set_viewport_size({'width': 390, 'height': 844})
        assert page.locator('.kb-chat-window').bounding_box()['width'] <= 362
        page.screenshot(path=str(out / 'mobile-open.png'), full_page=True)
        assert not errors, errors
        browser.close()
    evidence = {'port': 4174, 'real_model_chat': True, 'followup_history': True, 'real_model_plan': True,
                'no_gpu_execution': True, 'plan_shapes': plan['plan']['spec']['shapes'],
                'first_reply': first_answer, 'browser_errors': errors}
    (out / 'live-verification.json').write_text(json.dumps(evidence, indent=2))
    print(json.dumps(evidence))
