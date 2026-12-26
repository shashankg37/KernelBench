from __future__ import annotations
from datetime import datetime, timezone
from typing import Any, Literal
from uuid import uuid4
from pydantic import BaseModel, ConfigDict, Field

def uid() -> str:
    return str(uuid4())

def now() -> datetime:
    return datetime.now(timezone.utc)

class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")

class Config(Strict):
    system_prompt: str = "Answer support requests with a summary and next_step."
    tool_descriptions: dict[str, str] = Field(default_factory=lambda: {
        "search_knowledge_base": "Search support articles for policies and instructions.",
        "calculator": "Calculate arithmetic expressions.",
        "retrieve_customer_info": "Retrieve a customer's account details."})
    max_retries: int = Field(default=0, ge=0, le=4)
    argument_mode: Literal["valid", "malformed"] = "valid"
    max_steps: int = Field(default=6, ge=2, le=20)

    def validate_tools(self):
        if set(self.tool_descriptions) != set(Config.model_fields["tool_descriptions"].default_factory()):
            raise ValueError("Exactly the three supported tool descriptions are required")
        if not self.system_prompt.strip() or any(not v.strip() for v in self.tool_descriptions.values()):
            raise ValueError("Prompt and descriptions must be nonempty")
        return self

class Step(Strict):
    step_type: str
    step_name: str
    input: Any = None
    output: Any = None
    error: str | None = None
    latency: float = Field(default=0, ge=0)
    tokens: int = Field(default=0, ge=0)
    cost: float = Field(default=0, ge=0)

class Trace(Strict):
    trace_id: str = Field(default_factory=lambda: uuid4().hex)
    agent_id: str = "support"
    timestamp: datetime = Field(default_factory=now)
    execution_status: Literal["success", "failed"]
    steps: list[Step]

class Diagnosis(Strict):
    failure_description: str
    root_cause: str
    affected_step: str
    fault_category: Literal["vague_description", "malformed_arguments", "retry_loop", "missing_instruction"]
    evidence: list[str]
    confidence: float = Field(ge=0, le=1)
    recommended_correction: str

class PatchProposal(Strict):
    config: Config
    reason: str
    expected_improvement: str

class JudgeScores(Strict):
    relevance: float = Field(ge=0, le=1)
    completeness: float = Field(ge=0, le=1)
    instruction_following: float = Field(ge=0, le=1)

class Decision(Strict):
    reviewer: str = Field(min_length=1, max_length=120)
    action: Literal["approve", "request_changes", "reject"]
    comment: str = ""

class ReplayRequest(Strict):
    seeds: list[int] = Field(default_factory=lambda: [11, 22, 33], min_length=2, max_length=20)
    judge: bool = False

