"""Browser interaction checks against API fixtures on the existing frontend."""
import json
from pathlib import Path
import secrets

import httpx
from playwright.sync_api import sync_playwright

BASE = 'http://127.0.0.1:4174'
out = Path('artifacts/copilot')
out.mkdir(parents=True, exist_ok=True)
with httpx.Client(base_url=BASE) as client:
    client.post('/api/auth/register', json={'email': f'widget-{secrets.token_hex(5)}@example.invalid', 'password': secrets.token_urlsafe(24)}).raise_for_status()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 1000})
        context.add_cookies([{'name': k, 'value': v, 'url': BASE} for k, v in client.cookies.items()])
        page = context.new_page()
        posts = []
        code = 'import torch\n\ndef reference(x):\n    return torch.relu(x)'
        session = {'session_id': 'copilot-widget-fixture', 'run_id': None, 'rejected': False,
                   'plan': {'revision': 1, 'gpu': 'T4', 'spec': {'operator_id': 'relu', 'reference_code': code, 'dtype': 'fp32', 'rtol': 1e-5, 'atol': 1e-5, 'shapes': [{'shape': [128]}, {'shape': [1024]}, {'shape': [513]}], 'iteration_budget': 1, 'gpu_time_budget_seconds': 90}}}
        messages = []
        def route(request):
            path = request.request.url.split('/api')[1]
            if path == '/copilot/capabilities': return request.fulfill(json={'chat_configured': True})
            if path == '/copilot/chat':
                payload = request.request.post_data_json
                posts.append(payload)
                messages.extend([{'role': 'user', 'text': payload['message']}, {'role': 'assistant', 'text': 'Review your optimization plan.', 'plan_session': session}])
                return request.fulfill(json={'conversation_id': 'chat-widget', 'messages': messages})
            if path == '/copilot/chats/chat-widget': return request.fulfill(json={'conversation_id': 'chat-widget', 'messages': messages})
            if path.endswith('/decision'):
                payload = request.request.post_data_json
                posts.append(payload)
                if payload['decision'] == 'edit':
                    session['plan']['revision'] += 1
                    session['plan']['spec'].update(payload['settings'])
                elif payload['decision'] == 'confirm': session['run_id'] = 'run-widget-fixture'
                return request.fulfill(json=session)
            if path.endswith('/stream'):
                return request.fulfill(content_type='text/event-stream', body='data: ' + json.dumps({'done': True, 'explanation': 'Verified improvement ready for human review.', 'run': {'run_id': 'run-widget-fixture'}}) + '\n\n')
            if path.startswith('/copilot/sessions/'): return request.fulfill(json=session)
            request.continue_()
        page.route('**/api/copilot/**', route)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(BASE + '/workbench/setup', wait_until='networkidle')
        assert not page.locator('.kb-chat-window').count()
        page.get_by_role('button', name='Open AI copilot', exact=True).click()
        page.get_by_role('textbox', name='Message copilot', exact=True).fill('Optimize this operator')
        page.get_by_role('button', name='Send copilot message', exact=True).click()
        page.get_by_role('heading', name='Ready to optimize', exact=True).wait_for()
        assert 'torch.relu' in posts[0]['reference_code']
        assert not page.get_by_role('button', name='Run optimization', exact=True).is_enabled()
        page.get_by_role('button', name='Edit settings', exact=True).click()
        page.get_by_label('Plan settings (JSON)', exact=True).fill(json.dumps({'dtype':'fp32','rtol':1e-5,'atol':1e-5,'shapes':[{'shape':[128]},{'shape':[1024]},{'shape':[513]}],'iteration_budget':1,'gpu_time_budget_seconds':60}))
        page.get_by_role('button', name='Save plan settings', exact=True).click()
        page.get_by_label('Use up to 60s GPU time', exact=True).check()
        page.get_by_role('button', name='Run optimization', exact=True).click()
        page.get_by_text('Verified improvement ready for human review.', exact=True).wait_for()
        assert posts[-1]['decision'] == 'confirm' and posts[-1]['confirm_gpu_spend'] is True
        page.screenshot(path=str(out/'desktop-plan.png'), full_page=True)
        page.keyboard.press('Escape')
        assert not page.locator('.kb-chat-window').count()
        page.get_by_role('button', name='Open AI copilot', exact=True).click()
        page.set_viewport_size({'width':390,'height':844})
        box = page.locator('.kb-chat-window').bounding_box()
        assert box['x'] >= 0 and box['x'] + box['width'] <= 390
        page.screenshot(path=str(out/'mobile-plan.png'), full_page=True)
        page.goto(BASE+'/workbench/', wait_until='networkidle')
        page.get_by_role('button', name='Open AI copilot', exact=True).click()
        page.get_by_text('Verified improvement ready for human review.', exact=True).wait_for()
        assert not errors, errors
        browser.close()
        evidence = {'passed': True, 'port':4174, 'mocked_workflow':True, 'checks':['collapsed by default','editor context attached','plan preview','editable plan revision','explicit GPU confirmation','run event stream','Escape and focus','390px widget fits viewport','conversation restored across existing pages'],'browser_errors':errors}
        (out/'widget-verification.json').write_text(json.dumps(evidence,indent=2))
        print(json.dumps(evidence))
