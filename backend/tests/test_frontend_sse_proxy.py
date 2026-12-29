import io
from pathlib import Path
import runpy
from types import SimpleNamespace


def test_frontend_relay_flushes_each_event_without_waiting_for_run_end():
    module = runpy.run_path(str(Path(__file__).resolve().parents[2] / 'server.py'))
    handler = object.__new__(module['FrontendHandler'])
    headers = {}
    flushes = []
    class Output(io.BytesIO):
        def flush(self):
            flushes.append(self.getvalue())
    handler.wfile = Output()
    handler.send_response = lambda status: headers.update(status=status)
    handler.send_header = lambda key, value: headers.update({key: value})
    handler.end_headers = lambda: None
    lines = iter([b'data: {"done": false}\n', b'\n', b'data: {"done": true}\n', b'\n', b''])
    response = SimpleNamespace(status=200, readline=lambda: next(lines))
    handler.relay_events(response)
    assert len(flushes) == 4
    assert flushes[0] == b'data: {"done": false}\n'
    assert headers['Content-Type'] == 'text/event-stream'
    assert 'Content-Length' not in headers
    assert handler.close_connection
