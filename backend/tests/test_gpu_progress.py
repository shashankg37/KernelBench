import json
import sys
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import Mock
import pytest
from kernelbench.progress import EvaluationProgress
from kernelbench.config import Settings
from kernelbench.modal_runner import ModalSandboxRunner
from kernelbench.models import RunSpec
from kernelbench.colab_eval import _evaluate_cases

def test_attempt_progress_preserves_measured_duration_and_fails_open_stages():
    ledger=Mock()
    progress=EvaluationProgress(ledger,'run-test','candidate-test')
    progress.emit('provisioning','running')
    progress.emit('provisioning','completed',elapsed_seconds=1.25)
    progress.emit('compiling','running',key='compiling:0',shape=[1024])
    progress.finish(failed=True)
    events=[call.args[2] for call in ledger.append.call_args_list]
    assert len({event['attempt_id'] for event in events})==1
    assert events[2]['elapsed_seconds']==1.25
    assert events[-1]['stage']=='compiling' and events[-1]['state']=='failed'
    assert events[-1]['elapsed_seconds']>=0
    assert all(event['candidate_id']=='candidate-test' for event in events)
    before=len(events)
    progress.finish()
    assert ledger.append.call_count==before

def test_modal_runner_consumes_live_stage_lines_and_keeps_result_contract(monkeypatch):
    monkeypatch.setenv('MODAL_TOKEN_ID','test-id')
    monkeypatch.setenv('MODAL_TOKEN_SECRET','test-secret')
    spec=RunSpec(operator_id='relu',reference_code='def reference(x): return x',shapes=[{'shape':[1024]}])
    sandbox=Mock()
    sandbox.object_id='sb-test'
    sandbox.exec.return_value=SimpleNamespace(
        stdout=iter([json.dumps({'kernelbench_progress':{'stage':'compiling','state':'running','key':'compiling:0','shape':[1024]}}),
                     json.dumps({'kernelbench_progress':{'stage':'compiling','state':'completed','key':'compiling:0','shape':[1024],'elapsed_seconds':2.5}}),
                     json.dumps({'status':'passed','results':[]})]),
        stderr=SimpleNamespace(read=lambda:''),
        wait=lambda:0,
    )
    modal=SimpleNamespace(App=SimpleNamespace(lookup=Mock()),Image=SimpleNamespace(from_name=Mock()),
                          Sandbox=SimpleNamespace(create=Mock(return_value=sandbox)))
    monkeypatch.setitem(sys.modules,'modal',modal)
    events=[]
    settings=replace(Settings.from_env(),modal_image='test-image')
    result=ModalSandboxRunner(settings).evaluate('run-test',spec,'def kernel(x): return x','candidate-test',
                                               progress=lambda *args,**kwargs:events.append((args,kwargs)))
    assert result['status']=='passed'
    assert result['execution_backend']=='modal'
    assert events[0][0]==('provisioning','running')
    assert any(args==('provisioning','completed') for args,_ in events)
    assert events[-1][1]['elapsed_seconds']==2.5
    sandbox.terminate.assert_called_once()
    assert sandbox.exec.call_args.kwargs["bufsize"]==1

@pytest.mark.parametrize('candidate,passed',[('def kernel(x): return x',True),('def kernel(x): return x+1',False)])
def test_worker_stages_follow_actual_correctness_and_benchmark_calls(candidate,passed):
    torch=pytest.importorskip('torch')
    spec=RunSpec(operator_id='identity',reference_code='def reference(x): return x',shapes=[{'shape':[4]}])
    events=[]
    def bench(function,**kwargs):
        function()
        return 1.0
    result=_evaluate_cases({'spec':spec.model_dump(mode='json'),'candidate_code':candidate},
        torch,SimpleNamespace(testing=SimpleNamespace(do_bench=bench)),None,device='cpu',
        progress=lambda *args,**kwargs:events.append((args,kwargs)))
    assert result[0]['passed'] is passed
    states=[args for args,_ in events]
    assert states[:2]==[('compiling','running'),('compiling','completed')]
    assert ('correctness','completed' if passed else 'failed') in states
    assert ('benchmarking','completed' if passed else 'skipped') in states
    if not passed:assert ('benchmarking','running') not in states


def test_worker_emits_its_own_stage_duration(monkeypatch,tmp_path,capsys):
    from kernelbench import modal_entry
    job=tmp_path/'job.json'
    job.write_text('{}')
    monkeypatch.setattr(sys,'argv',['modal_entry.py',str(job)])
    times=iter([10.0,12.5])
    monkeypatch.setattr(modal_entry,'monotonic',lambda:next(times))
    def evaluate(job,progress):
        progress('compiling','running',key='compile:0',shape=[4])
        progress('compiling','completed',key='compile:0',shape=[4])
        return {'status':'passed','results':[]}
    monkeypatch.setattr(modal_entry,'evaluate',evaluate)
    modal_entry.main()
    lines=[json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert lines[1]['kernelbench_progress']['elapsed_seconds']==2.5
    assert lines[-1]['status']=='passed'
