"""Typed contracts for evidence-backed bottleneck and strategy agents."""
from typing import Literal
from pydantic import Field
from .models import Strict
from .rag import RagConfig

Category = Literal["latency", "cost", "reliability", "retrieval_quality", "answer_quality",
                   "repeated_calls", "evaluation_gap", "observability_gap"]


class AnalysisRequest(Strict):
    trace_source: Literal["langfuse_mcp", "local"] = "langfuse_mcp"
    max_traces: int = Field(default=25, ge=1, le=100)
    max_pages_per_trace: int = Field(default=10, ge=1, le=20)
    quality_threshold: float = Field(default=.8, ge=0, le=1, allow_inf_nan=False)
    latency_budget_seconds: float = Field(default=5, gt=0, allow_inf_nan=False)
    step_latency_budget_seconds: float = Field(default=2, gt=0, allow_inf_nan=False)
    cost_budget: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    repeated_call_limit: int = Field(default=2, ge=2, le=100)


class Finding(Strict):
    category: Category
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=3000)
    hypothesis: str = Field(min_length=1, max_length=2000)
    confidence: float = Field(ge=0, le=1, allow_inf_nan=False)
    priority: Literal["high", "medium", "low"]
    evidence_ids: list[str] = Field(min_length=1, max_length=100)
    affected_step: str | None = None


class BottleneckReport(Strict):
    summary: str = Field(min_length=1, max_length=3000)
    findings: list[Finding] = Field(max_length=30)
    limitations: list[str] = Field(default_factory=list, max_length=30)


class StrategyRequest(Strict):
    max_strategies: int = Field(default=5, ge=1, le=20)


class AcceptanceCriterion(Strict):
    metric: Literal["exact_match", "string_presence", "faithfulness", "context_precision", "context_recall", "factual_correctness",
                    "avg_latency", "max_step_latency", "execution_success_rate", "avg_cost", "max_step_cost", "scored_case_coverage",
                    "trace_coverage", "internal_trace_coverage", "retrieval_nonempty_rate", "repeated_call_count"]
    operator: Literal["gte", "lte"]
    target: float = Field(ge=0, allow_inf_nan=False)


class Strategy(Strict):
    title: str = Field(min_length=1, max_length=200)
    finding_ids: list[str] = Field(min_length=1, max_length=30)
    rationale: str = Field(min_length=1, max_length=3000)
    change_scope: Literal["configuration", "agent_code", "retrieval_index", "evaluator", "observability"]
    actions: list[str] = Field(min_length=1, max_length=20)
    proposed_config: RagConfig | None = None
    acceptance_criteria: list[AcceptanceCriterion] = Field(min_length=1, max_length=20)
    risks: list[str] = Field(min_length=1, max_length=20)


class StrategyReport(Strict):
    summary: str = Field(min_length=1, max_length=3000)
    strategies: list[Strategy] = Field(max_length=20)
    limitations: list[str] = Field(default_factory=list, max_length=30)
