"""Versioned HTTP RAG execution and Ragas scoring, independent of agent frameworks."""
from __future__ import annotations

import math
import asyncio
import os
import json
from time import perf_counter
from typing import Literal, Protocol

import httpx
from pydantic import Field, model_validator

from .models import Strict, Step, uid
from .integrations import IntegrationError

MetricName = Literal["exact_match", "string_presence", "faithfulness", "context_precision", "context_recall", "factual_correctness"]


class RagConfig(Strict):
    system_prompt: str = Field(min_length=1)
    top_k: int = Field(default=5, ge=1, le=100)
    filters: dict[str, str] = Field(default_factory=dict)


class RagRegistration(Strict):
    agent_id: str = Field(min_length=1, max_length=120)
    adapter_key: str = Field(min_length=1)
    config: RagConfig


class BenchmarkCase(Strict):
    id: str = Field(default_factory=uid)
    question: str = Field(min_length=1)
    reference: str | None = Field(default=None, min_length=1)


class BenchmarkDataset(Strict):
    name: str = Field(min_length=1)
    cases: list[BenchmarkCase] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def unique_cases(self):
        if len({c.id for c in self.cases}) != len(self.cases):
            raise ValueError("Case identifiers must be unique")
        return self


class BaselineRequest(Strict):
    dataset_id: str
    metrics: list[MetricName] = Field(default_factory=lambda: ["faithfulness"], min_length=1)

    @model_validator(mode="after")
    def unique_metrics(self):
        if len(set(self.metrics)) != len(self.metrics):
            raise ValueError("Metrics must be unique")
        return self


class RagOutput(Strict):
    config_version_id: str
    response: str = Field(min_length=1)
    retrieved_contexts: list[str]
    steps: list[Step] = Field(default_factory=list)
    # Missing usage is unknown, never a synthetic zero.
    tokens: int | None = Field(default=None, ge=0)
    cost: float | None = Field(default=None, ge=0, allow_inf_nan=False)


class AgentAdapter(Protocol):
    def run(self, *, question: str, config: RagConfig, config_version_id: str,
            trace_id: str) -> tuple[RagOutput, float]: ...


class HttpRagAdapter:
    """Endpoint credentials are operator-configured, never accepted in API payloads."""

    def __init__(self, url: str, api_key: str = "", timeout: float = 60, transport=None, patch_url=None):
        self.url, self.api_key, self.timeout = url, api_key, timeout
        self.transport = transport
        self.patch_url = patch_url

    @classmethod
    def from_key(cls, key):
        try:
            settings = json.loads(os.getenv("LAYER_B_RAG_ENDPOINTS", "{}"))[key]
            url = httpx.URL(settings["url"])
            if url.scheme not in ("http", "https") or not url.host or url.userinfo or url.query or url.fragment:
                raise ValueError()
            key_env = settings.get("api_key_env")
            api_key = os.environ[key_env] if key_env else ""
            timeout = float(settings.get("timeout", 60))
            if not math.isfinite(timeout) or not 0 < timeout <= 300:
                raise ValueError()
            patch_url = settings.get("patch_url")
            if patch_url:
                parsed = httpx.URL(patch_url)
                if parsed.scheme not in ("http", "https") or not parsed.host or parsed.userinfo or parsed.query or parsed.fragment:
                    raise ValueError()
            return cls(str(url), api_key, timeout, patch_url=patch_url)
        except (KeyError, ValueError, TypeError):
            raise ValueError("RAG adapter is not configured by the operator") from None

    def run(self, *, question, config, config_version_id, trace_id):
        headers = {"X-Layer-B-Trace-Id": trace_id}
        if self.api_key:
            headers["Authorization"] = "Bearer " + self.api_key
        started = perf_counter()
        try:
            with httpx.Client(timeout=self.timeout, transport=self.transport, follow_redirects=False) as client:
                response = client.post(self.url, headers=headers, json={
                    "question": question, "config": config.model_dump(),
                    "config_version_id": config_version_id, "trace_id": trace_id})
                response.raise_for_status()
                output = RagOutput.model_validate(response.json())
            if output.config_version_id != config_version_id:
                raise ValueError("Agent used a different configuration version")
            return output, perf_counter() - started
        except (httpx.HTTPError, ValueError, TypeError):
            raise IntegrationError("RAG endpoint failed or returned invalid output") from None

    def apply_strategy(self, *, strategy, base_version, candidate_version, config):
        if not self.patch_url:
            raise ValueError("Configure an isolated patch endpoint for this strategy scope")
        headers = {"Authorization": "Bearer " + self.api_key} if self.api_key else {}
        try:
            with httpx.Client(timeout=self.timeout, transport=self.transport, follow_redirects=False) as client:
                response = client.post(self.patch_url, headers=headers, json={
                    "strategy": strategy, "base_version": base_version,
                    "candidate_version": candidate_version, "config": config.model_dump(),
                    "activate": False})
                response.raise_for_status()
                result = response.json()
            if result.get("candidate_version") != candidate_version or result.get("applied") is not True or result.get("activated") is not False:
                raise ValueError("Invalid isolated patch receipt")
            return {"candidate_version": candidate_version, "applied": True, "activated": False}
        except (httpx.HTTPError, ValueError, TypeError, AttributeError):
            raise IntegrationError("Isolated agent patch failed") from None


class RagasScorer:
    """Explicit evaluator model; no fallback to local/demo scores or implicit models."""

    def __init__(self, llm=None):
        self.llm = llm
        self.model = None

    def describe(self):
        if getattr(self, "model_free", False):
            return {"model": None, "api": "collections.ascore", "mode": "model_free"}
        return {"model": self.model, "api": "collections.ascore", "temperature": 0,
                "metric_timeout": 90, "max_retries": 1}

    def prepare(self, metrics):
        os.environ.setdefault("RAGAS_DO_NOT_TRACK", "true")
        self.model_free = all(m in ("exact_match", "string_presence") for m in metrics)
        if self.model_free:
            from ragas.metrics.collections import ExactMatch, StringPresence
            self.metrics = {"exact_match": ExactMatch, "string_presence": StringPresence}
            return
        from ragas.metrics.collections import Faithfulness, ContextPrecisionWithReference, ContextRecall, FactualCorrectness
        self.metrics = {"faithfulness": Faithfulness,
                        "context_precision": ContextPrecisionWithReference,
                        "context_recall": ContextRecall,
                        "factual_correctness": FactualCorrectness}
        self.fields = {
            "faithfulness": ("user_input", "response", "retrieved_contexts"),
            "context_precision": ("user_input", "reference", "retrieved_contexts"),
            "context_recall": ("user_input", "reference", "retrieved_contexts"),
            "factual_correctness": ("response", "reference")}
        if self.llm is None:
            key = os.getenv("RAGAS_API_KEY") or os.getenv("AGNES_API_KEY")
            self.model = os.getenv("RAGAS_MODEL") or os.getenv("AGNES_EVALUATOR_MODEL") or os.getenv("AGNES_PLANNER_MODEL")
            if not key or not self.model:
                raise ValueError("Configure AGNES_API_KEY and AGNES_EVALUATOR_MODEL (or RAGAS_MODEL and evaluator credentials)")
            self.client_settings = {"api_key": key, "timeout": 60, "max_retries": 1,
                "base_url": os.getenv("RAGAS_BASE_URL") or os.getenv("AGNES_API_BASE_URL", "https://apihub.agnes-ai.com/v1")}

    def score(self, sample: dict, metrics: list[str]):
        return asyncio.run(self._score(sample, metrics))

    async def _score(self, sample, metrics):
        if self.model_free:
            scores = {}
            for name in metrics:
                result = await self.metrics[name]().ascore(response=sample["response"], reference=sample["reference"])
                scores[name] = float(result.value)
            return scores
        client = None
        llm = self.llm
        try:
            if llm is None:
                from openai import AsyncOpenAI
                from ragas.llms import llm_factory
                client = AsyncOpenAI(**self.client_settings)
                llm = llm_factory(self.model, client=client, temperature=0, max_retries=1)
            scores = {}
            for name in metrics:
                try:
                    metric = self.metrics[name](llm=llm)
                    result = await asyncio.wait_for(metric.ascore(**{
                        field: sample[field] for field in self.fields[name]}), timeout=90)
                    value = float(result.value)
                    scores[name] = value if math.isfinite(value) else None
                except Exception:
                    scores[name] = None
            return scores
        finally:
            if client is not None:
                await client.close()
