"""Real HTTP/SSE/proxy/UI smoke test with a held, synthetic Harness generation."""
import json
import runpy
import socket
import sys
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest
import uvicorn
from playwright.sync_api import sync_playwright, expect

from server import FrontendHandler


def main():
    module = runpy.run_path('backend/tests/test_generation_streaming.py')
    patch = pytest.MonkeyPatch()
    app, client, ledger, rid, gid, _, _ = module['streaming'].__wrapped__(patch)
    ledger.fail_generation(rid, gid, 'fixture reservation released')
    second, finish = threading.Event(), threading.Event()
    output = json.dumps({'candidates': [dict(code=f'import triton\n@triton.jit\ndef compute_{n}():\n    pass\ndef kernel(x):\n    return x # {n}', strategy_note=f'strategy {n}') for n in range(3)]})
    first_cut = output.index('\\n@triton') + 2
    second_cut = output.index('def compute_1')
    complete = threading.Event()

    class HeldHarness:
        def check_ready(self): pass
        def generate(self, run_id, generation_id, round_index, token):
            headers = {'Authorization': 'Bearer ' + token}
            for sequence, (delta, gate) in enumerate([
                (output[:first_cut], second), (output[first_cut:second_cut], finish),
                (output[second_cut:], None),
            ]):
                response = client.post(f'/runs/{rid}/generation-progress', headers=headers, json={
                    'attempt_id': 'browser-attempt', 'generation_id': generation_id,
                    'round_index': round_index, 'sequence': sequence,
                    'state': 'running' if gate else 'completed', 'delta': delta,
                })
                assert response.status_code == 201, response.text
                if gate: assert gate.wait(30), 'Browser did not release the held generation'
            response = client.post(f'/runs/{rid}/generation/{generation_id}/model-calls', headers=headers,
                json={'role': 'generator', 'model': 'agnes-3.0-flash', 'selector': 'fixture/agnes-3.0-flash',
                      'prompt': 'synthetic fixture', 'output': output, 'latency_ms': 1})
            assert response.status_code == 201, response.text
            complete.set()

    app.state.harness_runner = HeldHarness()
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    backend_url = f'http://127.0.0.1:{sock.getsockname()[1]}'
    server = uvicorn.Server(uvicorn.Config(app, log_level='error'))
    backend_thread = threading.Thread(target=lambda: server.run(sockets=[sock]), daemon=True)
    backend_thread.start()
    proxy = ThreadingHTTPServer(('127.0.0.1', 0), partial(FrontendHandler, backend=backend_url))
    proxy_thread = threading.Thread(target=proxy.serve_forever, daemon=True)
    proxy_thread.start()
    url = f'http://127.0.0.1:{proxy.server_port}/workbench/candidates?run={rid}'
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='msedge')
            page = browser.new_page(viewport={'width': 1500, 'height': 1000})
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route('**/api/auth/me', lambda route: route.fulfill(json={'email': 'fixture@example.test'}))
            page.route('**/api/ready', lambda route: route.fulfill(json={'checks': {'harness_generation': {'configured': True}}}))
            if '--polling' in sys.argv:
                page.route('**/api/runs/*/stream', lambda route: route.abort())
            page.goto(url, wait_until='domcontentloaded')
            generate = page.locator('#generate-candidates')
            generate.wait_for()
            generate.click()
            expect(page.locator('.round-code-panel .candidate-grid-item')).to_have_count(1)
            page.get_by_text('Generating…', exact=True).wait_for()
            assert not complete.is_set()
            assert not ledger.get_run(rid)['candidates']
            assert page.locator('.candidate-grid-item button').filter(has_text='Evaluate on GPU').is_disabled()
            # Confirm the real Monaco editor, not just the fallback textarea, has live code.
            page.locator('.candidate-grid-item .monaco-editor').wait_for()
            expect(page.locator('.candidate-grid-item .view-lines')).to_contain_text('import')
            assert generate.is_disabled()
            second.set()
            expect(page.locator('.round-code-panel .candidate-grid-item')).to_have_count(2)
            expect(page.locator('.candidate-grid-item .view-lines').first).to_contain_text('compute_0')
            assert not complete.is_set()
            # Refresh/reconnect while Harness is still blocked; the preview is replayed.
            page.reload(wait_until='domcontentloaded')
            expect(page.locator('.round-code-panel .candidate-grid-item')).to_have_count(2)
            assert page.locator('#generate-candidates').is_disabled()
            finish.set()
            expect(page.locator('.round-code-panel .candidate-grid-item')).to_have_count(3)
            expect(page.locator('.generation-preview-status')).to_have_count(0)
            assert complete.is_set()
            assert len(ledger.get_run(rid)['candidates']) == 3
            assert page.locator('.candidate-grid-item .gate-pass').count() == 3
            assert page.locator('.candidate-grid-item button').filter(has_text='Evaluate on GPU').first.is_enabled()
            page.set_viewport_size({'width': 390, 'height': 844})
            assert page.evaluate('() => document.documentElement.scrollWidth') <= 390
            page.set_viewport_size({'width': 1500, 'height': 1000})
            page.goto(url.replace('/candidates?', '/studio?'), wait_until='domcontentloaded')
            collapse = page.get_by_role('button', name='Collapse terminal', exact=True)
            collapse.wait_for()
            collapse.click()
            expect(page.locator('#terminal-content')).to_be_hidden()
            page.get_by_role('button', name='Expand terminal', exact=True).click()
            expect(page.locator('#terminal-content')).to_be_visible()
            assert not errors, errors
            browser.close()
        transport = 'polling fallback' if '--polling' in sys.argv else 'SSE'
        print(f'PASS synthetic Harness progress -> backend {transport} -> HTTP proxy -> live Monaco cards; reconnect and gated finalization.')
    finally:
        second.set()
        finish.set()
        proxy.shutdown()
        proxy.server_close()
        server.should_exit = True
        backend_thread.join(timeout=5)
        patch.undo()


if __name__ == '__main__':
    main()
