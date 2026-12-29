from __future__ import annotations

from datetime import datetime, timezone
from enum import StrEnum
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class DType(StrEnum):
    FP32 = "fp32"
    FP16 = "fp16"
    BF16 = "bf16"


class ApprovalDecision(StrEnum):
    APPROVE = "approve"
    REVISE = "revise"
    REJECT = "reject"


class ShapeCase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    shape: list[int] = Field(min_length=1, max_length=8)
    seed: int = 0

    @field_validator("shape")
    @classmethod
    def positive_dimensions(cls, value: list[int]) -> list[int]:
        if any(dimension < 1 for dimension in value):
            raise ValueError("shape dimensions must be positive")
        return value


class RunSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operator_id: str = Field(min_length=1, max_length=128)
    split: str = Field(default="user", pattern="^(dev|held_out|user)$")
    reference_code: str = Field(min_length=1, max_length=100_000)
    reference_entrypoint: str = "reference"
    candidate_entrypoint: str = "kernel"
    shapes: list[ShapeCase] = Field(min_length=1, max_length=32)
    dtype: DType = DType.FP32
    rtol: float = Field(default=1e-5, ge=0, le=1)
    atol: float = Field(default=1e-5, ge=0, le=1)
    iteration_budget: int = Field(default=3, ge=1, le=50)
    gpu_time_budget_seconds: int = Field(default=300, ge=1, le=3600)
    warmup_ms: int = Field(default=25, ge=1, le=10_000)
    benchmark_repetitions: int = Field(default=100, ge=1, le=10_000)
    model_roles: dict[str, str] = Field(
        default_factory=lambda: {
            "generator": "agnes-3.0-flash",
            "planner": "agnes-3.0-flash",
        }
    )
    model_routes: dict[str, str] = Field(
        default_factory=lambda: {"generator": "unset", "planner": "primary", "sys1": "disabled"}
    )
    playbook_rule_ids: list[str] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def valid_operator(self) -> "RunSpec":
        from .operators import inspect_operator
        import keyword

        inspect_operator(self.reference_code, self.reference_entrypoint)
        if not self.candidate_entrypoint.isidentifier() or keyword.iskeyword(self.candidate_entrypoint):
            raise ValueError("Candidate entrypoint must be a Python identifier.")
        return self

    @model_validator(mode="after")
    def fixed_model_roles(self) -> "RunSpec":
        expected = {"generator": "agnes-3.0-flash", "planner": "agnes-3.0-flash"}
        if self.model_roles != expected:
            raise ValueError("model_roles must use Agnes 3.0 Flash for generation and planning")
        if not {"generator", "planner"}.issubset(self.model_routes) or set(self.model_routes) - {"generator", "planner", "sys1"}:
            raise ValueError("model_routes must define generator and planner selectors, with optional sys1")
        if not self.model_routes.get("sys1", "disabled"):
            raise ValueError("sys1 route selector cannot be empty")
        return self


class RunCreated(BaseModel):
    run_id: str = Field(default_factory=lambda: f"run-{uuid4().hex[:12]}")
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    spec: RunSpec


class CandidateSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=1, max_length=100_000)
    source_model: str = "agnes-3.0-flash"
    strategy_note: str = ""
    round_index: int = Field(default=0, ge=0, le=49)

    @field_validator("source_model")
    @classmethod
    def flash_is_the_candidate_model(cls, value: str) -> str:
        if value != "agnes-3.0-flash":
            raise ValueError("candidate generation must use agnes-3.0-flash")
        return value


class GenerationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    round_index: int = Field(default=0, ge=0, le=49)


class GenerationProgress(BaseModel):
    model_config = ConfigDict(extra="forbid")

    attempt_id: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    generation_id: str | None = Field(default=None, max_length=128)
    round_index: int = Field(ge=0, le=49)
    sequence: int = Field(ge=0, le=10000)
    state: str = Field(pattern=r"^(running|completed|failed)$")
    delta: str = Field(default="", max_length=16384)


class HarnessClaim(BaseModel):
    model_config = ConfigDict(extra="forbid")
    session_id: str = Field(min_length=1, max_length=512)


class ApprovalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: ApprovalDecision
    candidate_id: str | None = None
    note: str = ""
    reviewer: str = "local-user"


class PlannerOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    round_index: int = Field(ge=0, le=49)
    model: str = "agnes-3.0-flash"
    output: str = Field(min_length=1, max_length=50_000)

    @field_validator("model")
    @classmethod
    def planner_is_flash(cls, value: str) -> str:
        if value != "agnes-3.0-flash":
            raise ValueError("planning must use agnes-3.0-flash")
        return value


class RunFinish(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stop_reason: str = Field(min_length=1, max_length=200)
    best_candidate_id: str | None = None


class ModelCall(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: str = Field(pattern="^(generator|planner|sys1)$")
    model: str
    selector: str = Field(min_length=1, max_length=512)
    prompt: str = Field(min_length=1, max_length=200_000)
    output: str = Field(min_length=1, max_length=200_000)
    latency_ms: int = Field(ge=0)

    @model_validator(mode="after")
    def model_matches_role(self) -> "ModelCall":
        expected = {"generator": "agnes-3.0-flash", "planner": "agnes-3.0-flash", "sys1": "agnes-sys1-1.0"}[self.role]
        if self.model != expected:
            raise ValueError(f"{self.role} calls must use {expected}")
        return self


class PlaybookRuleDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pattern: str = Field(min_length=1, max_length=2_000)
    applies_when: str = Field(min_length=1, max_length=2_000)


class PlaybookProposal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    evidence_run_ids: list[str] = Field(min_length=1, max_length=100)
    rules: list[PlaybookRuleDraft] = Field(min_length=1, max_length=50)


class ValidationPair(BaseModel):
    model_config = ConfigDict(extra="forbid")

    control_run_id: str = Field(min_length=1)
    playbook_run_id: str = Field(min_length=1)


class PlaybookValidation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rule_id: str = Field(min_length=1)
    pairs: list[ValidationPair] = Field(min_length=2, max_length=20)


class PlaybookCampaignRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rule_id: str = Field(min_length=1, max_length=128)


class Event(BaseModel):
    event_id: int
    run_id: str
    event_type: str
    created_at: datetime
    data: dict[str, Any]
