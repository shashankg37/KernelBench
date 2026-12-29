import io
import runpy
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest


def test_route_discovery_cannot_consume_workflow_input(monkeypatch):
    module = runpy.run_path(str(Path(__file__).resolve().parents[2] / 'scripts/harness-wsl.py'))
    data = b'{"kernelbench_confirmed_run_id":"run-confirmed"}'
    calls = []
    def run(command, **options):
        calls.append((command, options))
        return SimpleNamespace(stdout='default via 172.30.160.1 dev eth0\n', returncode=0)
    stdin = SimpleNamespace(buffer=io.BytesIO(data))
    stdout = SimpleNamespace(buffer=io.BytesIO())
    stderr = SimpleNamespace(buffer=io.BytesIO())
    with patch('sys.stdin', stdin), patch('sys.stdout', stdout), patch('sys.stderr', stderr), patch('sys.argv', ['harness-wsl.py', 'run', '--cwd', 'E:/Hackathon/KernelBench__']), patch('subprocess.run', side_effect=run):
        with pytest.raises(SystemExit) as result:
            module['main']()
    assert result.value.code == 0
    assert calls[0][1]['stdin'] == __import__('subprocess').DEVNULL
    assert calls[1][1]['input'] == data
    assert calls[1][0][calls[1][0].index('--cwd') + 1] == '/home/agnes/workspaces/kernelbench-copilot'
