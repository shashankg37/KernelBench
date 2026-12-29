from dataclasses import replace
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from kernelbench.api import create_app
from kernelbench.config import Settings


def test_copilot_resolves_lazy_ledger_without_database_at_app_creation():
    ledger = Mock()
    ledger.events.return_value = []
    settings = replace(Settings.from_env(), auth_enabled=False)
    with patch("kernelbench.api.Ledger", return_value=ledger) as constructor:
        app = create_app(settings)
        constructor.assert_not_called()
        with TestClient(app) as client:
            response = client.get("/copilot/sessions/missing-session")
        assert response.status_code == 404
        assert response.json()["detail"] == "Copilot session not found"
        ledger.events.assert_called_once_with("missing-session")
        constructor.assert_called_once_with(settings.database_url)
