"""Normalize and redact at every trace boundary."""
import re
from typing import Any
from .models import Trace, Step

REDACTED = "[REDACTED]"

def execution_totals(steps):
    """RAG execution parents already include child latency and usage."""
    parent = next((s for s in steps if s["step_type"] == "agent" and s["step_name"] == "rag.execute"), None)
    return {metric: parent[metric] if parent else sum(s[metric] for s in steps)
            for metric in ("latency", "cost")}

PATTERNS = [
    re.compile(r"(?i)\b(?:sk-[a-z0-9_-]{8,}|(?:pk|sk)_(?:live|test)_[a-z0-9]+|gh[pousr]_[a-z0-9_]{12,}|bearer\s+[a-z0-9._~+/-]+)"),
    re.compile(r"\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b"),
    re.compile(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}"),
    re.compile(r"\b\d{3}-\d{2}-\d{4}\b"),
    re.compile(r"(?<!\d)(?:\d[ -]?){13,19}(?!\d)"),
    re.compile(r"(?<!\w)(?:\+?\d[\d ().-]{7,}\d)(?!\w)"),
    re.compile(r"(?i)\b(?:api[_-]?key|token|password|secret)\s*[:=]\s*[^\s,;]+"),
]
DEFAULT_FIELDS = {"email", "phone", "ssn", "creditcard", "credit_card", "api_key", "apikey",
                  "token", "password", "secret", "authorization"}

class Redactor:
    def __init__(self, sensitive_fields=()):
        self.fields = DEFAULT_FIELDS | {str(x).lower() for x in sensitive_fields}

    def clean(self, value: Any) -> Any:
        if isinstance(value, str):
            for pattern in PATTERNS:
                value = pattern.sub(REDACTED, value)
            return value
        if isinstance(value, dict):
            return {self.clean(str(k)): REDACTED if str(k).lower() in self.fields else self.clean(v)
                    for k, v in value.items()}
        if isinstance(value, (list, tuple)):
            return [self.clean(v) for v in value]
        return value

    def trace(self, trace: Trace) -> Trace:
        data = trace.model_dump(mode="json")
        cleaned = self.clean(data)
        # Execution metadata is not free text. Phone patterns must not alter a
        # generated UUID or make a valid execution timestamp unparsable.
        if re.fullmatch(r"[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", trace.trace_id):
            cleaned["trace_id"] = trace.trace_id
        cleaned["timestamp"] = data["timestamp"]
        for original, step in zip(data["steps"], cleaned["steps"]):
            for field in ("started_at", "ended_at"):
                step[field] = original[field]
        for field in ("config_version_id", "evaluation_id", "dataset_id", "case_id"):
            cleaned[field] = data[field]
        return Trace.model_validate(cleaned)

    def passes(self) -> bool:
        sample = {"email": "person@example.com", "text": "123-45-6789", "token": "secret",
                  "other": "sk-abcdefgh12345678"}
        return all(REDACTED in str(v) for v in self.clean(sample).values())

def cluster(traces: list[Trace]) -> list[dict]:
    groups = {}
    for trace in traces:
        errors = [(s.step_name, s.error) for s in trace.steps if s.error]
        for step, error in set(errors):
            key = (step, error)
            g = groups.setdefault(key, {"step": step, "error_type": error, "trace_ids": [], "cost": 0.0})
            g["trace_ids"].append(trace.trace_id)
            g["cost"] += execution_totals([s.model_dump() for s in trace.steps])["cost"]
    result = []
    for g in groups.values():
        g["frequency"] = len(g["trace_ids"])
        g["score"] = g["frequency"] * g["cost"]
        result.append(g)
    return sorted(result, key=lambda x: (-x["score"], x["step"], x["error_type"]))

