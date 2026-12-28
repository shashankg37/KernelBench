import json
import os
from dataclasses import replace
from unittest.mock import patch, MagicMock

import pytest

from kernelbench.config import Settings
from kernelbench.harness import HarnessError, HarnessRunner


def test_real_harness_launch_contract_keeps_credentials_out_of_prompts(tmp_path, monkeypatch):
    settings = replace(Settings.from_env(), harness_command=('configured-node', 'agnes.mjs'),
                       harness_workspace=str(tmp_path), generator_selector='account/agnes-3.0-flash')
    monkeypatch.setenv('AGNES_API_KEY', 'never-forward-model-key')
    monkeypatch.setenv('KERNELBENCH_JWT_SECRET', 'never-forward-signing-key')
    monkeypatch.setenv('DATABASE_URL', 'never-forward-database')
    runner = HarnessRunner(settings)
    process = MagicMock(returncode=0)
    with patch('kernelbench.harness.shutil.which', return_value='configured-node'), patch('kernelbench.harness.subprocess.Popen', return_value=process) as spawn:
        runner.execute('run-confirmed', 'run-scoped-secret')
    args, kwargs = spawn.call_args
    command = args[0]
    assert command[:3] == ['configured-node', 'agnes.mjs', 'run']
    assert 'kernelbench.optimization@0.1.0' in command
    assert 'run-scoped-secret' not in json.dumps(command)
    assert kwargs['env']['KERNELBENCH_API_TOKEN'] == 'run-scoped-secret'
    assert not {'AGNES_API_KEY', 'KERNELBENCH_JWT_SECRET', 'DATABASE_URL'} & kwargs['env'].keys()
    payload = json.loads(process.communicate.call_args.args[0])
    assert payload == {'kernelbench_confirmed_run_id': 'run-confirmed'}
    assert not kwargs.get('shell')


def test_unconfigured_harness_fails_before_dispatch(tmp_path):
    settings = replace(Settings.from_env(), harness_workspace=str(tmp_path / 'missing'))
    with pytest.raises(HarnessError, match='WORKSPACE'):
        HarnessRunner(settings).check_ready()
