from dataclasses import replace
from unittest.mock import patch

from kernelbench.config import Settings


def test_colab_cli_missing_adc_is_not_ready(tmp_path):
    settings = replace(
        Settings.from_env(),
        execution_backend="colab_cli",
        colab_cli_auth="adc",
        colab_worker_url="",
        colab_worker_token="",
        generator_selector="account/agnes-3.0-flash",
        sys1_enabled=False,
    )
    with (
        patch("kernelbench.config.shutil.which", return_value="/bin/colab"),
        patch("kernelbench.config.platform.system", return_value="Linux"),
        patch.dict("os.environ", {"GOOGLE_APPLICATION_CREDENTIALS": str(tmp_path / "missing.json")}),
    ):
        readiness = settings.readiness()
    assert readiness["checks"]["colab_cli_t4"]["configured"] is False
    assert readiness["checks"]["execution_backend"]["configured"] is False
    assert readiness["ready"] is False


def test_readiness_does_not_wait_for_unselected_colab_worker():
    settings = replace(Settings.from_env(), execution_backend="modal",
                       colab_worker_url="https://worker.example", colab_worker_token="test")
    with patch("kernelbench.config.urlopen", side_effect=AssertionError("unexpected worker probe")):
        readiness = settings.readiness()
    assert readiness["checks"]["colab_t4"]["checked"] is False
