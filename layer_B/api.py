"""Standalone FastAPI application for Layer B."""
from functools import lru_cache
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from .models import Config, Trace, Decision, ReplayRequest, Strict
from .service import Service
from .integrations import IntegrationError
from .rag import RagRegistration, BenchmarkDataset, BaselineRequest
from .analysis_models import AnalysisRequest, StrategyRequest
from .patch_agent import CandidateRequest

@lru_cache
def get_service():
    return Service()

class Registration(Strict):
    agent_id: str
    config: Config

app = FastAPI(title="AGNES Layer B", version="1.0")

@app.exception_handler(IntegrationError)
async def provider_failed(request: Request, exc: IntegrationError):
    return JSONResponse(status_code=502, content={"detail": "External provider unavailable or returned invalid output"})

@app.exception_handler(KeyError)
async def missing(request: Request, exc: KeyError):
    return JSONResponse(status_code=404, content={"detail": "Resource not found"})

@app.exception_handler(ValueError)
async def invalid(request: Request, exc: ValueError):
    return JSONResponse(status_code=409, content={"detail": "Invalid configuration or workflow state"})

@app.get("/health")
def health():
    get_service().store.db.execute("SELECT 1")
    return get_service().health()

@app.get("/overview")
def overview():
    s = get_service()
    return {"agents": len(s.store.list("Agent")), "traces": len(s.traces()),
            "failed": len(s.traces(failed=True)), "clusters": s.clusters(),
            "patches": len(s.store.list("Patch")), "versions": len(s.store.list("ConfigVersion"))}

@app.get("/workspace")
def workspace():
    """Read the persisted workspace without initiating provider synchronization."""
    s = get_service()
    result = {"health": s.health(), "clusters": s.clusters(sync=False)}
    created = {row["id"]: row["created"] for row in s.store.db.execute("SELECT id,created FROM entities")}
    result["clusters"] = [{**row, "created_at": created.get(row["id"])} for row in result["clusters"]]
    for name, kind in {"agents": "Agent", "traces": "Trace", "patches": "Patch",
                       "versions": "ConfigVersion", "diagnoses": "Diagnosis",
                       "evaluations": "Evaluation", "approvals": "Approval",
                       "playbook": "Playbook", "datasets": "BenchmarkDataset",
                       "agent_runs": "AgentRun", "bottlenecks": "BottleneckAnalysis",
                       "strategies": "StrategyPlan", "candidates": "RagCandidate",
                       "comparisons": "CandidateComparison"}.items():
        result[name] = [{**row, "created_at": created[row["id"]]} for row in s.store.list(kind)]
    # The existing workspace replay UI expects patch-shaped evaluations.
    result["baseline_evaluations"] = [row for row in result["evaluations"] if row.get("kind") == "baseline"]
    result["candidate_evaluations"] = [row for row in result["evaluations"] if row.get("kind") == "candidate"]
    result["evaluations"] = [row for row in result["evaluations"] if row.get("kind") not in ("baseline", "candidate")]
    result["links"] = [dict(row) for row in s.store.db.execute(
        "SELECT source,target,relation FROM links ORDER BY source,target,relation")]
    # Generated identifiers and ISO timestamps are structural data. Applying
    # phone-number patterns to them can break links and date filtering.
    import re
    from datetime import datetime
    def clean(value, field=""):
        if field.lower() in s.redactor.fields:
            return "[REDACTED]"
        if isinstance(value, dict):
            return {key: clean(item, key) for key, item in value.items()}
        if isinstance(value, list):
            return [clean(item, field) for item in value]
        if isinstance(value, str):
            if re.fullmatch(r"(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-result)?|cluster-[0-9a-f]{24}", value):
                return value
            if field in ("timestamp", "created_at", "started_at", "ended_at", "finished_at"):
                try:
                    datetime.fromisoformat(value)
                    return value
                except ValueError:
                    pass
            return s.redactor.clean(value)
        return value
    return clean(result)

@app.post("/agents")
def register(body: Registration):
    return {"agent_id": get_service().register(body.agent_id, body.config)}

@app.post("/rag/agents")
def register_rag(body: RagRegistration):
    return get_service().register_rag(body)

@app.post("/datasets")
def create_dataset(body: BenchmarkDataset):
    return get_service().create_dataset(body)

@app.get("/datasets")
def datasets():
    return get_service().store.list("BenchmarkDataset")

@app.get("/datasets/{dataset_id}")
def dataset(dataset_id: str):
    return get_service().store.get("BenchmarkDataset", dataset_id)

@app.post("/rag/agents/{agent_id}/baseline")
def baseline(agent_id: str, body: BaselineRequest):
    return get_service().baseline(agent_id, body)

@app.get("/evaluations")
def evaluations():
    return get_service().store.list("Evaluation")

@app.post("/evaluations/{evaluation_id}/bottlenecks")
def analyze_bottlenecks(evaluation_id: str, body: AnalysisRequest):
    return get_service().analyze_bottlenecks(evaluation_id, body)

@app.get("/bottlenecks")
def bottlenecks():
    return get_service().store.list("BottleneckAnalysis")

@app.get("/bottlenecks/{analysis_id}")
def bottleneck(analysis_id: str):
    return get_service().store.get("BottleneckAnalysis", analysis_id)

@app.get("/bottlenecks/{analysis_id}/evidence")
def bottleneck_evidence(analysis_id: str):
    s = get_service()
    analysis = s.store.get("BottleneckAnalysis", analysis_id)
    if not analysis.get("trace_evidence_id"):
        raise ValueError("Analysis has no trace snapshot")
    return s.store.get("TraceEvidence", analysis["trace_evidence_id"])

@app.post("/bottlenecks/{analysis_id}/strategies")
def plan_strategies(analysis_id: str, body: StrategyRequest):
    return get_service().plan_strategies(analysis_id, body)

@app.get("/strategies")
def strategies():
    return get_service().store.list("StrategyPlan")

@app.post("/strategies/{plan_id}/candidates")
def create_candidate(plan_id: str, body: CandidateRequest):
    return get_service().create_candidate(plan_id, body)

@app.get("/candidates/{candidate_id}")
def candidate(candidate_id: str):
    return get_service().store.get("RagCandidate", candidate_id)

@app.post("/candidates/{candidate_id}/evaluate")
def evaluate_candidate(candidate_id: str):
    return get_service().evaluate_candidate(candidate_id)

@app.post("/candidates/{candidate_id}/decide")
def decide_candidate(candidate_id: str, body: Decision):
    return get_service().decide_candidate(candidate_id, body)

@app.get("/comparisons/{comparison_id}")
def comparison(comparison_id: str):
    return get_service().store.get("CandidateComparison", comparison_id)

@app.get("/strategies/{strategy_id}")
def strategy(strategy_id: str):
    return get_service().store.get("StrategyPlan", strategy_id)

@app.post("/traces")
def ingest(body: Trace):
    return {"trace_id": get_service().ingest(body)}

@app.post("/traces/sync")
def sync(limit: int = Query(100, ge=1, le=1000)):
    return get_service().sync_traces(limit)

@app.post("/traces/retry-exports")
def retry_exports():
    return get_service().retry_exports()

@app.get("/traces")
def traces(failed: bool = False, slow: float | None = Query(None, ge=0)):
    s = get_service()
    if s.lf:
        s.sync_traces()
    return s.traces(failed, slow)

@app.get("/traces/{trace_id}")
def trace(trace_id: str):
    return get_service().store.get("Trace", trace_id)

@app.get("/clusters")
def clusters():
    return get_service().clusters()

@app.get("/clusters/{cluster_id}")
def cluster_detail(cluster_id: str):
    s = get_service()
    c = s.store.get("FailureCluster", cluster_id)
    return {**c, "traces": [s.store.get("Trace", t) for t in c["trace_ids"]]}

@app.post("/clusters/{cluster_id}/diagnose")
def diagnose(cluster_id: str):
    return get_service().diagnose(cluster_id)

@app.post("/diagnoses/{diagnosis_id}/patch")
def propose(diagnosis_id: str):
    return get_service().propose(diagnosis_id)

@app.get("/patches/{patch_id}")
def inspect(patch_id: str):
    return get_service().inspect(patch_id)

@app.put("/patches/{patch_id}")
def edit(patch_id: str, body: Config):
    return get_service().edit(patch_id, body)

@app.post("/patches/{patch_id}/evaluate")
def replay(patch_id: str, body: ReplayRequest):
    return get_service().replay(patch_id, body)

@app.post("/patches/{patch_id}/decide")
def decide(patch_id: str, body: Decision):
    return get_service().decide(patch_id, body)

@app.get("/versions")
def versions():
    return get_service().store.list("ConfigVersion")

@app.post("/versions/{version_id}/sync")
def sync_version(version_id: str):
    return get_service().sync_version(version_id)

@app.get("/evaluations/{evaluation_id}")
def evaluation(evaluation_id: str):
    return get_service().store.get("EvaluationResult", evaluation_id + "-result")

@app.get("/playbook")
def playbook():
    return get_service().store.list("Playbook")

@app.get("/approvals")
def approvals():
    return get_service().store.list("Approval")


@app.post("/demo/observe")
def observe_demo():
    """Create synthetic local executions for exploring the workspace."""
    from .agent import FAULTS, SupportAgent, inject_fault, make_trace
    from .demo import REQUESTS
    from .models import uid

    service = get_service()
    run_id = uid()
    for fault in FAULTS:
        config = inject_fault(fault)
        agent_id = f"demo-{run_id}-{fault}"
        service.register(agent_id, config)
        agent = SupportAgent(config)
        for seed in range(3):
            request, kind = REQUESTS[fault]
            trace = make_trace(agent.run(request, kind, seed))
            trace.agent_id = agent_id
            service.ingest(trace, publish=False)
    return {"run_id": run_id, "status": "observed"}
