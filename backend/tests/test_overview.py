from fastapi.testclient import TestClient
from dataclasses import replace

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.ledger import Ledger
from kernelbench.models import RunSpec, CandidateSubmission
from kernelbench.overview import summarize


def test_empty_overview_does_not_invent_benchmark_results(tmp_path):
    ledger = Ledger(tmp_path / 'empty.sqlite3')
    client = TestClient(create_app(settings=replace(Settings.from_env(), auth_enabled=False), ledger=ledger))
    response = client.get('/overview')
    assert response.status_code == 200
    data = response.json()
    assert data['total_runs'] == data['verified_kernels'] == 0
    assert data['average_speedup'] is None
    assert data['correctness_pass_rate'] is None


def test_latest_evaluation_counts_once_and_preserves_failure_history(tmp_path):
    ledger = Ledger(tmp_path / 'runs.sqlite3')
    spec = RunSpec(operator_id='relu', reference_code='def reference(x): return x', shapes=[{'shape': [17], 'seed': 4}])
    run_id = ledger.create_run(spec)['run_id']
    candidate = ledger.add_candidate(run_id, CandidateSubmission(code='def kernel(x): return x', strategy_note='test'))['data']['candidate_id']
    ledger.record_candidate_result(run_id, candidate, {'status': 'failed_verification', 'reason': 'Mismatch', 'results': [{'checks': [{'passed': False}]}]})
    ledger.record_candidate_result(run_id, candidate, {'status': 'passed', 'results': [{'speedup': 2, 'checks': [{'passed': True}]}, {'speedup': 4, 'checks': [{'passed': True}]}]})
    ledger.create_run(spec)
    runs = ledger.list_runs()
    assert next(r for r in runs if r['run_id'] == run_id) == ledger.get_run(run_id)
    data = summarize(runs, ledger.get_playbook())
    assert data['total_runs'] == 2
    assert data['verified_kernels'] == 1
    assert data['average_speedup'] == 3
    assert data['correctness_pass_rate'] == 100
    assert data['checks_total'] == 2
    assert data['recent_failures'][0]['recovered'] is True
    assert data['recent_failures'][0]['reason'] == 'Mismatch'
    assert all('reference_code' not in row and 'events' not in row for row in data['runs'])
