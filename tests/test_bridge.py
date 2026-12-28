import json
import os
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import uuid
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from server import FrontendHandler


class Upstream(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(409 if self.path == '/conflict' else 200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps({'detail': 'Gate rejected', 'path': self.path}).encode())

    def do_POST(self):
        body = self.rfile.read(int(self.headers['Content-Length']))
        self.send_response(201)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass

    do_PUT = do_POST


def start(server):
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return f'http://127.0.0.1:{server.server_port}'


class BridgeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.upstream = ThreadingHTTPServer(('127.0.0.1', 0), Upstream)
        backend = start(cls.upstream)
        cls.frontend = ThreadingHTTPServer(('127.0.0.1', 0), partial(FrontendHandler, backend=backend, layer_b=backend+'/layer-b'))
        cls.url = start(cls.frontend)

    @classmethod
    def tearDownClass(cls):
        for server in [cls.frontend, cls.upstream]:
            server.shutdown()
            server.server_close()

    def test_proxy_preserves_query_body_and_status(self):
        with urlopen(self.url + '/api/playbook?include_inactive=false') as response:
            self.assertEqual(json.load(response)['path'], '/playbook?include_inactive=false')
        request = Request(self.url + '/api/runs', data=b'{"operator_id":"relu"}', headers={'Content-Type': 'application/json'})
        with urlopen(request) as response:
            self.assertEqual(response.status, 201)
            self.assertEqual(json.load(response)['operator_id'], 'relu')
        with self.assertRaises(HTTPError) as result:
            urlopen(self.url + '/api/conflict')
        self.assertEqual(result.exception.code, 409)
        self.assertEqual(json.load(result.exception)['detail'], 'Gate rejected')

    def test_static_routes_and_private_files(self):
        with urlopen(self.url + '/agnes/') as response:
            html = response.read()
            self.assertIn(b'id="root"', html)
            self.assertIn(b'/agnes/app.js', html)
        with urlopen(self.url + '/workbench/?run=run-example') as response:
            html = response.read()
            self.assertIn(b'Optimization overview', html)
            self.assertNotIn(b'aria-label="Home"', html)
        with urlopen(self.url + '/workbench/candidates.html?run=run-example') as response:
            self.assertEqual(response.geturl(), self.url + '/workbench/candidates?run=run-example')
            self.assertIn(b'Candidates &amp; review', response.read())
        with urlopen(self.url + '/workbench/evaluation?run=run-example') as response:
            self.assertIn(b'Evaluation &amp; benchmarks', response.read())
        for path in ['/server.py', '/.git/config', '/workbench/../.git/config', '/tests/test_bridge.py', '/_astro/', '/frontend/agnes/main.jsx']:
            with self.assertRaises(HTTPError) as result:
                urlopen(self.url + path)
            self.assertEqual(result.exception.code, 404)

    def test_layer_b_proxy_preserves_read_and_edit_routes(self):
        with urlopen(self.url + '/layer-b/workspace') as response:
            self.assertEqual(json.load(response)['path'], '/layer-b/workspace')
        request = Request(self.url + '/layer-b/patches/example', method='PUT',
                          data=b'{"max_retries":2}', headers={'Content-Type':'application/json'})
        with urlopen(request) as response:
            self.assertEqual(response.status, 201)
            self.assertEqual(json.load(response)['max_retries'], 2)

    def test_cross_origin_write_rejected(self):
        with self.assertRaises(HTTPError) as result:
            urlopen(Request(self.url + '/api/runs', data=b'{}', headers={'Origin': 'https://example.com'}))
        self.assertEqual(result.exception.code, 403)

    def test_unreachable_backend_returns_json(self):
        unavailable = ThreadingHTTPServer(('127.0.0.1', 0), Upstream)
        port = unavailable.server_port
        unavailable.server_close()
        frontend = ThreadingHTTPServer(('127.0.0.1', 0), partial(FrontendHandler, backend=f'http://127.0.0.1:{port}'))
        url = start(frontend)
        try:
            with self.assertRaises(HTTPError) as result:
                urlopen(url + '/api/health')
            self.assertEqual(result.exception.code, 502)
            self.assertIn('unreachable', json.load(result.exception)['detail'])
        finally:
            frontend.shutdown()
            frontend.server_close()


@unittest.skipUnless(os.getenv('KERNELBENCH_SOURCE') and os.getenv('KERNELBENCH_TEST_DATABASE_URL'), 'Set KERNELBENCH_SOURCE and KERNELBENCH_TEST_DATABASE_URL to run real backend integration')
class BackendContractTest(unittest.TestCase):
    def test_run_candidate_review_and_replay(self):
        from http.cookiejar import CookieJar
        from urllib.request import HTTPCookieProcessor, build_opener

        with tempfile.TemporaryDirectory() as directory:
            env = dict(os.environ, PYTHONPATH=str(Path(os.environ['KERNELBENCH_SOURCE']) / 'backend'),
                       DATABASE_URL=os.environ['KERNELBENCH_TEST_DATABASE_URL'],
                       KERNELBENCH_EXECUTION_BACKEND='colab', KERNELBENCH_COLAB_WORKER_URL='', KERNELBENCH_COLAB_WORKER_TOKEN='',
                       KERNELBENCH_AUTH_ENABLED='true', KERNELBENCH_COOKIE_SECURE='false')
            # Bind a free port before spawning uvicorn to avoid a fixed test port.
            import socket
            with socket.socket() as sock:
                sock.bind(('127.0.0.1', 0))
                port = sock.getsockname()[1]
            process = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'kernelbench.api:app', '--host', '127.0.0.1', '--port', str(port)], env=env, cwd=os.environ['KERNELBENCH_SOURCE'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            frontend = ThreadingHTTPServer(('127.0.0.1', 0), partial(FrontendHandler, backend=f'http://127.0.0.1:{port}'))
            url = start(frontend)
            client = build_opener(HTTPCookieProcessor(CookieJar()))
            def request(path, body=None):
                payload = None if body is None else json.dumps(body).encode()
                with client.open(Request(url + '/api' + path, data=payload, headers={'Content-Type': 'application/json'}), timeout=5) as response:
                    return json.load(response)
            try:
                for attempt in range(50):
                    try:
                        request('/health')
                        break
                    except OSError:
                        time.sleep(.1)
                else:
                    self.fail('Backend failed to start')
                request('/auth/register', {'email': f'bridge-{uuid.uuid4().hex}@example.com', 'password': 'LocalBridgeTestOnly123!'})
                self.assertIn('checks', request('/ready'))
                run = request('/runs', {'operator_id': 'relu', 'reference_code': 'import torch\ndef reference(x): return torch.relu(x)', 'shapes': [{'shape': [1024]}]})
                path = '/runs/' + run['run_id']
                candidate = request(path + '/candidates', {'code': 'def kernel(x):\n    return x', 'strategy_note': 'Contract check'})
                self.assertIn('gate', candidate)
                self.assertFalse(candidate['gate']['passed'])
                with self.assertRaises(HTTPError) as gated:
                    request(path + '/candidates/' + candidate['candidate_id'] + '/evaluate', {})
                self.assertEqual(gated.exception.code, 409)
                passing = request(path + '/candidates', {'code': 'import triton\n@triton.jit\ndef compute():\n    pass\ndef kernel(x):\n    return x'})
                self.assertTrue(passing['gate']['passed'])
                with self.assertRaises(HTTPError) as unconfigured:
                    request(path + '/candidates/' + passing['candidate_id'] + '/evaluate', {})
                self.assertEqual(unconfigured.exception.code, 503)
                self.assertEqual(request(path)['candidates'][-1]['evaluations'][-1]['status'], 'not_configured')
                with self.assertRaises(HTTPError) as rejected:
                    request(path + '/approval', {'decision': 'approve', 'candidate_id': candidate['candidate_id'], 'reviewer': 'test'})
                self.assertEqual(rejected.exception.code, 409)
                request(path + '/approval', {'decision': 'revise', 'reviewer': 'test', 'note': 'Needs evaluation'})
                self.assertEqual(request(path)['status'], 'revision_requested')
                self.assertTrue(request(path + '/replay')['replay'])
                self.assertIn('rules', request('/playbook'))
                with self.assertRaises(HTTPError) as invalid:
                    request('/runs', {'operator_id': 'invalid'})
                self.assertEqual(invalid.exception.code, 422)
                with self.assertRaises(HTTPError) as missing:
                    request('/runs/missing')
                self.assertEqual(missing.exception.code, 404)
            finally:
                frontend.shutdown()
                frontend.server_close()
                process.terminate()
                process.wait(timeout=10)


if __name__ == '__main__':
    unittest.main()
