from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings
from kernelbench.ledger import Ledger


@pytest.fixture
def client(database_url):
    settings = replace(Settings.from_env(), database_url=database_url, auth_enabled=False, generator_api_key="")
    return TestClient(create_app(settings, Ledger(database_url)))


def test_manual_and_copilot_accept_multi_input_contract_without_running_source(client):
    code = """def reference(x, y): return x @ y
def make_inputs(shape, dtype, device):
    raise RuntimeError('must run only in worker')
SHAPES = [[3, 17], [5, 32]]
"""
    manual = client.post("/runs", json={"operator_id": "matmul", "reference_code": code, "shapes": [{"shape": [3, 17]}]})
    assert manual.status_code == 201, manual.text
    planned = client.post("/copilot/plans", json={"message": "Optimize this operator", "reference_code": code})
    assert planned.status_code == 201, planned.text
    spec = planned.json()["plan"]["spec"]
    assert [case["shape"] for case in spec["shapes"]] == [[3, 17], [5, 32]]
    assert spec["reference_code"] == code


def test_kernelbench_model_plans_without_a_reference_wrapper(client):
    code = "class Model(torch.nn.Module):\n    def forward(self, x): return x.relu()\ndef get_inputs(): return [torch.randn(4, 17)]"
    response = client.post("/copilot/plans", json={"message": "Optimize this operator", "reference_code": code})
    assert response.status_code == 201, response.text


def test_broken_python_is_rejected_before_manual_run_or_plan(client):
    code = "def reference(: return x"
    manual = client.post("/runs", json={"operator_id": "broken", "reference_code": code, "shapes": [{"shape": [3]}]})
    assert manual.status_code == 422 and "line 1" in manual.text
    planned = client.post("/copilot/plans", json={"message": "Optimize this operator", "reference_code": code})
    assert planned.status_code == 422 and "line 1" in planned.text
    assert client.app.state.ledger.list_runs() == []
