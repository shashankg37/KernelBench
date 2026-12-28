"""Exercise the real subprocess handoff without provider calls or GPU work."""
import json
import sys
from dataclasses import replace

import pytest

from kernelbench.config import Settings
from kernelbench.harness import HarnessError, HarnessRunner


@pytest.mark.parametrize("mode", ["manual", "copilot", "ranking"])
def test_headless_subprocess_receives_scoped_input_and_filtered_environment(tmp_path, monkeypatch, mode):
    script = tmp_path / "harness_stub.py"
    captured = tmp_path / "captured.json"
    script.write_text('''import json, os, sys
from pathlib import Path
assert os.environ['KERNELBENCH_API_TOKEN'] == 'fixture-scoped-token'
assert os.environ['KERNELBENCH_API_URL'] == 'http://127.0.0.1:8765'
assert all(key not in os.environ for key in ['AGNES_API_KEY', 'DATABASE_URL', 'KERNELBENCH_LOGIN_EMAIL'])
assert 'fixture-scoped-token' not in ' '.join(sys.argv)
Path(sys.argv[1]).write_text(json.dumps({'input': json.load(sys.stdin), 'args': sys.argv[2:]}))
''')
    monkeypatch.setenv("AGNES_API_KEY", "fixture-private-key")
    monkeypatch.setenv("DATABASE_URL", "fixture-private-database")
    monkeypatch.setenv("KERNELBENCH_LOGIN_EMAIL", "fixture@example.com")
    settings = replace(Settings.from_env(), harness_workspace=str(tmp_path), api_port=8765,
                       generator_selector="account/agnes-3.0-flash",
                       harness_command=(sys.executable, str(script), str(captured)))
    runner = HarnessRunner(settings)
    if mode == "manual":
        runner.generate("run-manual", "a" * 32, 1, "fixture-scoped-token")
        expected = {"kernelbench_generation": {"run_id": "run-manual", "generation_id": "a" * 32, "round_index": 1}}
    elif mode == "ranking":
        runner.rank("run-ranked", "fixture-scoped-token")
        expected = {"kernelbench_ranking_run_id": "run-ranked"}
    else:
        runner.execute("run-confirmed", "fixture-scoped-token")
        expected = {"kernelbench_confirmed_run_id": "run-confirmed"}
    result = json.loads(captured.read_text())
    assert result["input"] == expected
    assert result["args"][0] == "run"
    assert "kernelbench.optimization@0.1.0" in result["args"]
    assert "primary=account/agnes-3.0-flash" in result["args"]
    assert "fixture-private" not in captured.read_text()


def test_generation_subprocess_failure_does_not_expose_private_diagnostics(tmp_path):
    script = tmp_path / "failing_harness.py"
    script.write_text("import sys\nprint('private-provider-diagnostic', file=sys.stderr)\nsys.exit(7)\n")
    settings = replace(Settings.from_env(), harness_workspace=str(tmp_path),
                       generator_selector="account/agnes-3.0-flash", harness_command=(sys.executable, str(script)))
    with pytest.raises(HarnessError, match="exit code 7") as error:
        HarnessRunner(settings).generate("run-manual", "a" * 32, 0, "fixture-token")
    assert "private-provider-diagnostic" not in str(error.value)
