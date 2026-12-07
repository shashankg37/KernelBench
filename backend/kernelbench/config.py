from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    database_path: Path
    api_host: str
    api_port: int
    modal_app_name: str
    modal_image: str | None
    modal_gpu: str
    sandbox_timeout_seconds: int
    sandbox_memory_mib: int
    sandbox_cpu_cores: float
    generator_model: str
    planner_model: str
    generator_selector: str
    sys1_enabled: bool = False

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            database_path=Path(os.getenv("KERNELBENCH_DB", "data/kernelbench.sqlite3")),
            api_host=os.getenv("KERNELBENCH_API_HOST", "127.0.0.1"),
            api_port=int(os.getenv("KERNELBENCH_API_PORT", "8765")),
            modal_app_name=os.getenv("MODAL_APP_NAME", "kernelbench"),
            modal_image=os.getenv("MODAL_IMAGE_NAME") or None,
            modal_gpu=os.getenv("MODAL_GPU", "T4"),
            sandbox_timeout_seconds=int(os.getenv("MODAL_SANDBOX_TIMEOUT", "300")),
            sandbox_memory_mib=int(os.getenv("MODAL_SANDBOX_MEMORY_MIB", "8192")),
            sandbox_cpu_cores=float(os.getenv("MODAL_SANDBOX_CPU", "4")),
            generator_model=os.getenv("AGNES_GENERATOR_MODEL", "agnes-3.0-flash"),
            planner_model=os.getenv("AGNES_PLANNER_MODEL", "agnes-3.0-pro"),
            generator_selector=os.getenv("AGNES_GENERATOR_SELECTOR", ""),
            sys1_enabled=os.getenv("KERNELBENCH_SYS1_ENABLED", "false").lower() in {"1", "true", "yes"},
        )

    def readiness(self) -> dict[str, object]:
        """Return safe setup status; never include credential values."""
        checks = {
            "agnes_generator_model": {
                "configured": self.generator_model == "agnes-3.0-flash" and self.generator_selector.endswith("/agnes-3.0-flash"),
                "model": self.generator_model,
                "route_selector_configured": bool(self.generator_selector),
                "note": "Set AGNES_GENERATOR_SELECTOR to the exact Agnes Harness route/model selector ending in /agnes-3.0-flash.",
            },
            "agnes_planner_model": {
                "configured": self.planner_model == "agnes-3.0-pro",
                "model": self.planner_model,
                "note": "Select Agnes 3.0 Pro as the primary model for the KernelBench Agnes Harness agent.",
            },
            "sys1": {
                "configured": not self.sys1_enabled or bool(os.getenv("AGNES_SYS1_ROUTE")),
                "enabled": self.sys1_enabled,
                "model": "agnes-sys1-1.0",
                "note": "When enabled, set AGNES_SYS1_ROUTE to a granted Harness side-call route for Agnes Sys1 1.0.",
            },
            "modal_credentials": {
                "configured": bool(
                    (os.getenv("MODAL_TOKEN_ID") and os.getenv("MODAL_TOKEN_SECRET"))
                    or Path(os.getenv("MODAL_CONFIG_PATH", str(Path.home() / ".modal.toml"))).is_file()
                ),
                "note": "Authenticate with `modal setup` or provide Modal credentials in the local environment.",
            },
            "modal_image": {
                "configured": bool(self.modal_image),
                "note": "Build the pinned image and set MODAL_IMAGE_NAME to its Modal image name.",
            },
        }
        return {"ready": all(bool(item["configured"]) for item in checks.values()), "checks": checks}
