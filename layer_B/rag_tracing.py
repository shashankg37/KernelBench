"""Export recorded RAG execution times through Langfuse's OpenTelemetry endpoint.

The synchronous exporter surfaces failures to Layer B's existing export retry queue.
No global tracer provider is changed. Redaction happens before this module is called.
"""
import base64
import hashlib
import json

from opentelemetry import trace as otel
from opentelemetry.context import Context
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.id_generator import RandomIdGenerator
from opentelemetry.sdk.trace.export import SimpleSpanProcessor, SpanExportResult
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter


def recorded_spans(trace):
    class RecordedIds(RandomIdGenerator):
        def generate_trace_id(self):
            return int(trace.trace_id, 16)

        def generate_span_id(self):
            # Stable span IDs make export retries target the same observations.
            self.counter = getattr(self, "counter", 0) + 1
            return int(hashlib.sha256(f"{trace.trace_id}:{self.counter}".encode()).hexdigest()[:16], 16) or 1

    exporter = InMemorySpanExporter()
    provider = TracerProvider(id_generator=RecordedIds(), shutdown_on_exit=False)
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    tracer = provider.get_tracer("layer_b.rag")
    parent = trace.steps[0]
    nanos = lambda value: int(value.timestamp() * 1_000_000_000)
    metadata = {k: getattr(trace, k) for k in
                ("config_version_id", "evaluation_id", "dataset_id", "case_id", "execution_status")}
    metadata["steps"] = [s.model_dump(mode="json") for s in trace.steps[1:]]
    metadata["latency"] = parent.latency
    metadata["tokens"] = parent.tokens
    metadata["cost"] = parent.cost
    attributes = {
        "langfuse.trace.name": trace.agent_id,
        "langfuse.trace.metadata": json.dumps(metadata),
        "langfuse.version": trace.config_version_id,
        "langfuse.observation.type": "agent",
        "langfuse.observation.metadata": json.dumps(metadata),
        "langfuse.observation.input": json.dumps(parent.input),
        "langfuse.observation.output": json.dumps(parent.output),
        "langfuse.observation.level": "ERROR" if parent.error else "DEFAULT",
    }
    if parent.error:
        attributes["langfuse.observation.status_message"] = parent.error
    root = tracer.start_span(trace.agent_id, context=Context(),
                             start_time=nanos(parent.started_at), attributes=attributes)
    for step in trace.steps[1:]:
        # Untimed remote steps remain in metadata rather than inventing a timeline.
        if not step.started_at or not step.ended_at:
            continue
        child = tracer.start_span(step.step_name, context=otel.set_span_in_context(root),
            start_time=nanos(step.started_at), attributes={
                "langfuse.observation.type": {"tool": "tool", "retrieval": "retriever", "generation": "generation"}.get(step.step_type, "span"),
                "langfuse.observation.metadata": json.dumps(step.model_dump(mode="json")),
                "langfuse.observation.input": json.dumps(step.input),
                "langfuse.observation.output": json.dumps(step.output),
                "langfuse.observation.level": "ERROR" if step.error else "DEFAULT",
                "langfuse.observation.status_message": step.error or ""})
        child.end(end_time=nanos(step.ended_at))
    root.end(end_time=nanos(parent.ended_at))
    spans = exporter.get_finished_spans()
    provider.shutdown()
    return spans


def export_trace(trace, host, auth):
    encoded = base64.b64encode(":".join(auth).encode()).decode()
    exporter = OTLPSpanExporter(endpoint=host + "/api/public/otel/v1/traces", timeout=15,
        headers={"Authorization": "Basic " + encoded, "x-langfuse-ingestion-version": "4"})
    try:
        result = exporter.export(recorded_spans(trace))
        if result != SpanExportResult.SUCCESS:
            raise RuntimeError("Langfuse trace export failed")
    finally:
        exporter.shutdown()
