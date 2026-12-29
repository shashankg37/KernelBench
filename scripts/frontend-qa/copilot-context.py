"""Exercise the embedded Copilot's workspace context without model/GPU calls."""
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
BASE = 'http://127.0.0.1:4174'
CODE = 'import torch\n\ndef reference(x):\n    return torch.sigmoid(x)'
posts = []
messages = []
run = {'run_id': 'context-run', 'spec': {'operator_id': 'sigmoid', 'reference_code': CODE, 'dtype': 'fp32', 'shapes': [{'shape': [128]}]}, 'candidates': [], 'events': [], 'approvals': [], 'status': 'created'}

def serve(route):
    path = urlsplit(route.request.url).path
    if path == '/api/copilot/chat':
        payload = route.request.post_data_json
        posts.append(payload)
        messages.extend([{'role': 'user', 'text': payload['message']}, {'role': 'assistant', 'text': 'Received workspace source.'}])
        return route.fulfill(json={'conversation_id': 'context-chat', 'messages': messages})
    if path == '/api/copilot/chats/context-chat':
        return route.fulfill(json={'conversation_id': 'context-chat', 'messages': messages})
    if path.startswith('/api/'):
        result = {'/api/auth/me': {'user': {'email': 'fixture@example.invalid'}}, '/api/overview': {'runs': []}, '/api/playbook': {'rules': []}, '/api/ready': {}, '/api/runs/context-run': run}.get(path, {})
        return route.fulfill(json=result)
    if path.startswith('/workbench/editor/'):
        return route.abort()
    target = ROOT / path.lstrip('/')
    if target.is_dir(): target = target / 'index.html'
    elif not target.suffix: target = target.with_suffix('.html')
    if target.is_file() and target.resolve().is_relative_to(ROOT):
        return route.fulfill(path=target, **({'content_type': 'text/javascript'} if target.suffix == '.js' else {}))
    route.abort()

if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='msedge', headless=True)
        try:
            page = browser.new_page(viewport={'width': 1440, 'height': 1000})
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route('**/*', serve)
            def send():
                if not page.locator('.kb-chat-window').count():
                    page.get_by_role('button', name='Open AI copilot', exact=True).click()
                page.get_by_role('textbox', name='Message copilot', exact=True).fill('Explain the attached operator')
                page.get_by_role('button', name='Send copilot message', exact=True).click()
                expect(page.locator('.kb-chat-working')).to_have_count(0)
            page.goto(BASE + '/workbench/studio')
            expect(page.locator('#studio-connection')).to_have_text('Local preview')
            send()
            assert 'def reference(' in (posts[-1].get('reference_code') or ''), 'Empty workspace must attach the starter operator, not placeholder prose'
            assert 'example' in page.locator('.kb-chat-context').inner_text().lower()
            page.goto(BASE + '/workbench/setup')
            page.get_by_role('textbox', name='PyTorch reference', exact=True).fill(CODE)
            page.goto(BASE + '/workbench/studio')
            send()
            assert posts[-1]['reference_code'] == CODE, 'Draft source must survive page navigation'
            page.evaluate("sessionStorage.setItem('kernelbench-active-run', 'context-run')")
            page.goto(BASE + '/workbench/playbook')
            send()
            assert posts[-1]['run_id'] == 'context-run', 'Current run must be attached outside run-specific pages'
            assert posts[-1]['reference_code'] == CODE
            page.locator('.kb-chat-context input').uncheck()
            send()
            assert posts[-1]['include_context'] is False
            assert not posts[-1].get('reference_code') and not posts[-1].get('run_id')
            page.locator('.kb-chat-context input').check()
            attached = 'def reference(x):\n    return x.square()'
            page.locator('input[type=file]').set_input_files({'name': 'custom.py', 'mimeType': 'text/x-python', 'buffer': attached.encode()})
            send()
            assert posts[-1]['reference_code'] == attached and posts[-1]['file_name'] == 'custom.py'
            assert not posts[-1].get('run_id'), 'Explicit attachments must take precedence over saved runs'
            assert not errors, errors
            print('Passed: starter source, draft persistence, active run context, explicit context opt-out, attachment precedence. API fixtures; no model/GPU execution.')
        finally:
            browser.close()
