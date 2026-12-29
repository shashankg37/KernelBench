from __future__ import annotations

import os
import json
import platform
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


@dataclass(frozen=True)
class Settings:
    database_url: str
    api_host: str
    api_port: int
    colab_worker_url: str
    colab_worker_token: str
    execution_timeout_seconds: int
    generator_model: str
    planner_model: str
    generator_selector: str
    sys1_enabled: bool = False
    execution_backend: str = "colab"
    colab_cli_executable: str = "colab"
    colab_cli_auth: str = "oauth2"
    modal_app_name: str = "kernelbench-sandbox"
    modal_image: str = ""
    modal_gpu: str = "T4"
    sandbox_timeout_seconds: int = 300
    sandbox_cpu_cores: float = 4.0
    sandbox_memory_mib: int = 16384
    generator_api_base_url: str = "https://apihub.agnes-ai.com/v1"
    generator_api_key: str = field(default="", repr=False)
    auth_enabled: bool = False
    google_client_id: str = ""
    auth_cookie_secure: bool = False
    jwt_secret: str = field(default="", repr=False)
    harness_command: tuple[str, ...] = ()
    harness_workspace: str = ""
    harness_timeout_seconds: int = 1200
    rsi_heldout_suite: str = str(Path(__file__).with_name("heldout-suite.json"))
    rsi_max_rules_per_run: int = 1
    harness_worker_url: str = ""
    harness_worker_token: str = field(default="", repr=False)
    harness_api_url: str = ""
    allowed_origins: tuple[str, ...] = ()

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            database_url=os.getenv("DATABASE_URL", os.getenv("KERNELBENCH_DATABASE_URL", "postgresql://localhost/kernelbench")),
            api_host=os.getenv("KERNELBENCH_API_HOST", "127.0.0.1"),
            api_port=int(os.getenv("KERNELBENCH_API_PORT", "8765")),
            colab_worker_url=os.getenv("KERNELBENCH_COLAB_WORKER_URL", "").rstrip("/"),
            colab_worker_token=os.getenv("KERNELBENCH_COLAB_WORKER_TOKEN", ""),
            execution_timeout_seconds=int(os.getenv("KERNELBENCH_EXECUTION_TIMEOUT", "300")),
            generator_model=os.getenv("AGNES_GENERATOR_MODEL", "agnes-3.0-flash"),
            planner_model=os.getenv("AGNES_PLANNER_MODEL", "agnes-3.0-flash"),
            generator_selector=os.getenv("AGNES_GENERATOR_SELECTOR", ""),
            sys1_enabled=os.getenv("KERNELBENCH_SYS1_ENABLED", "false").lower() in {"1", "true", "yes"},
            execution_backend=os.getenv("KERNELBENCH_EXECUTION_BACKEND", "colab").lower(),
            colab_cli_executable=os.getenv("KERNELBENCH_COLAB_CLI", "colab"),
            colab_cli_auth=os.getenv("KERNELBENCH_COLAB_CLI_AUTH", "oauth2").lower(),
            modal_app_name=os.getenv("KERNELBENCH_MODAL_APP_NAME", "kernelbench-sandbox"),
            modal_image=os.getenv("KERNELBENCH_MODAL_IMAGE", ""),
            modal_gpu=os.getenv("KERNELBENCH_MODAL_GPU", "T4"),
            sandbox_timeout_seconds=int(os.getenv("KERNELBENCH_SANDBOX_TIMEOUT", "300")),
            sandbox_cpu_cores=float(os.getenv("KERNELBENCH_SANDBOX_CPU", "4")),
            sandbox_memory_mib=int(os.getenv("KERNELBENCH_SANDBOX_MEMORY_MIB", "16384")),
            generator_api_base_url=os.getenv("AGNES_API_BASE_URL", "https://apihub.agnes-ai.com/v1").rstrip("/"),
            generator_api_key=os.getenv("AGNES_API_KEY", ""),
            auth_enabled=os.getenv("KERNELBENCH_AUTH_ENABLED", "true").lower() == "true",
            auth_cookie_secure=os.getenv("KERNELBENCH_COOKIE_SECURE", "false").lower() == "true",
            jwt_secret=os.getenv("KERNELBENCH_JWT_SECRET", ""),
            harness_command=tuple(json.loads(os.getenv("KERNELBENCH_HARNESS_COMMAND", "[]"))),
            harness_workspace=os.getenv("KERNELBENCH_HARNESS_WORKSPACE", str(Path.home() / "workspaces/kernelbench-demo")),
            harness_timeout_seconds=int(os.getenv("KERNELBENCH_HARNESS_TIMEOUT", "1200")),
            rsi_heldout_suite=os.getenv("KERNELBENCH_RSI_HELDOUT_SUITE") or str(Path(__file__).with_name("heldout-suite.json")),
            rsi_max_rules_per_run=int(os.getenv("KERNELBENCH_RSI_MAX_RULES_PER_RUN", "1")),
            harness_worker_url=os.getenv("KERNELBENCH_HARNESS_WORKER_URL", "").rstrip("/"),
            harness_worker_token=os.getenv("KERNELBENCH_HARNESS_WORKER_TOKEN", ""),
            harness_api_url=os.getenv("KERNELBENCH_HARNESS_API_URL", "").rstrip("/"),
            allowed_origins=tuple(
                origin.strip().rstrip("/")
                for origin in os.getenv("KERNELBENCH_ALLOWED_ORIGINS", "").split(",")
                if origin.strip()
            ),
            google_client_id=os.getenv("KERNELBENCH_GOOGLE_CLIENT_ID", ""),
        )

    @classmethod
    def for_database(cls, database_url: str, **overrides) -> "Settings":
        """Build normal settings with a test or explicitly supplied database URL."""
        from dataclasses import replace

        return replace(cls.from_env(), database_url=database_url, **overrides)

    def readiness(self) -> dict[str, object]:
        """Return safe setup status; never include credential values."""
        worker_ready = False
        gpu_name = None
        worker_error = None
        if self.colab_worker_url and self.colab_worker_token:
            if urlparse(self.colab_worker_url).scheme != "https":
                worker_error = "Colab worker URL must use HTTPS."
            else:
                try:
                    request = Request(
                        self.colab_worker_url + "/health",
                        headers={"Authorization": f"Bearer {self.colab_worker_token}"},
                    )
                    with urlopen(request, timeout=10) as response:
                        import json

                        status = json.loads(response.read())
                        worker_ready = (
                            response.status == 200
                            and status.get("cuda_available") is True
                            and "T4" in str(status.get("gpu_name", ""))
                        )
                        gpu_name = status.get("gpu_name")
                        if not worker_ready:
                            worker_error = "Colab worker is reachable but does not report a T4 CUDA GPU."
                except (OSError, URLError, ValueError) as error:
                    worker_error = f"Colab worker health check failed: {type(error).__name__}"
        cli_path = shutil.which(self.colab_cli_executable)
        cli_supported = platform.system() in {"Linux", "Darwin"}
        cli_configured = (
            bool(cli_path and cli_supported)
            and self.colab_cli_auth in {"oauth2", "adc"}
            and (
                self.colab_cli_auth != "adc"
                or Path(os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "")).is_file()
            )
        )
        modal_token_configured = bool(
            (os.getenv("MODAL_TOKEN_ID") and os.getenv("MODAL_TOKEN_SECRET"))
            or Path(os.getenv("MODAL_CONFIG_PATH", str(Path.home() / ".modal.toml"))).is_file()
        )
        try:
            from importlib.util import find_spec

            modal_sdk_installed = find_spec("modal") is not None
        except (ImportError, ValueError):
            modal_sdk_installed = False
        modal_configured = bool(self.modal_image and modal_token_configured and modal_sdk_installed)
        from .harness import HarnessError, HarnessRunner
        try:
            HarnessRunner(self).check_ready()
            harness_ready, harness_note = True, "Manual generation runs through Agnes Harness; evaluate candidates separately."
        except HarnessError as error:
            harness_ready, harness_note = False, str(error)
        checks = {
            "harness_generation": {
                "configured": harness_ready,
                "model": self.generator_model,
                "note": harness_note,
            },
            "agnes_generator_model": {
                "configured": self.generator_model == "agnes-3.0-flash" and self.generator_selector.endswith("/agnes-3.0-flash"),
                "model": self.generator_model,
                "route_selector_configured": bool(self.generator_selector),
                "note": "Set AGNES_GENERATOR_SELECTOR to the Agnes Harness route ending in /agnes-3.0-flash.",
            },
            "agnes_planner_model": {
                "configured": self.planner_model == "agnes-3.0-flash",
                "model": self.planner_model,
                "note": "Select Agnes 3.0 Flash as the primary model for the KernelBench Agnes Harness agent.",
            },
            "sys1": {
                "configured": not self.sys1_enabled or bool(os.getenv("AGNES_SYS1_ROUTE")),
                "enabled": self.sys1_enabled,
                "model": "agnes-sys1-1.0",
                "note": "When enabled, set AGNES_SYS1_ROUTE to a granted Harness side-call route for Agnes Sys1 1.0.",
            },
            "colab_t4": {
                "configured": worker_ready,
                "worker_url_configured": bool(self.colab_worker_url),
                "token_configured": bool(self.colab_worker_token),
                "gpu": gpu_name,
                "error": worker_error,
                "note": "Start the Colab notebook with a T4 GPU, expose its worker URL, and set KERNELBENCH_COLAB_WORKER_URL and KERNELBENCH_COLAB_WORKER_TOKEN.",
            },
            "colab_cli_t4": {
                "configured": cli_configured,
                "executable_found": bool(cli_path),
                "platform_supported": cli_supported,
                "auth_method": self.colab_cli_auth,
                "gpu": "T4" if cli_path and cli_supported else None,
                "note": "Install google-colab-cli and use Linux or macOS. Set KERNELBENCH_COLAB_CLI_AUTH to oauth2 or adc; ADC requires GOOGLE_APPLICATION_CREDENTIALS. Set KERNELBENCH_COLAB_CLI if the executable is not named colab.",
            },
            "modal_sandbox": {
                "configured": modal_configured,
                "image_configured": bool(self.modal_image),
                "credentials_configured": modal_token_configured,
                "sdk_installed": modal_sdk_installed,
                "gpu": self.modal_gpu,
                "image": self.modal_image or None,
                "note": "Build and name the Modal image with PyTorch/CUDA/Triton, configure Modal credentials, and set KERNELBENCH_EXECUTION_BACKEND=modal.",
            },
            "execution_backend": {
                "configured": (
                    worker_ready if self.execution_backend == "colab"
                    else cli_configured if self.execution_backend == "colab_cli"
                    else modal_configured if self.execution_backend == "modal"
                    else False
                ),
                "selected": self.execution_backend,
                "note": "Set KERNELBENCH_EXECUTION_BACKEND to colab, colab_cli, or modal.",
            },
        }
        required_checks = ("agnes_generator_model", "agnes_planner_model", "sys1", "execution_backend")
        return {"ready": all(bool(checks[name]["configured"]) for name in required_checks), "checks": checks}
