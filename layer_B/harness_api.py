"""Structured bridge for Agnes Harness. Only redacted failure context is exposed."""
from fastapi import APIRouter
from .runtime import get_service
from .models import Diagnosis, PatchProposal, ReplayRequest, Strict, uid
from .agent import FAULTS, SupportAgent, inject_fault, make_trace
from .demo import REQUESTS

router = APIRouter(prefix="/harness", tags=["Agnes Harness"])

class SubmittedProposal(Strict):
    base_version: str
    proposal: PatchProposal

@router.post("/demo/observe")
def observe_demo():
    s = get_service()
    run = uid()
    for fault in FAULTS:
        config = inject_fault(fault)
        agent_id = f"demo-{run}-{fault}"
        s.register(agent_id, config)
        agent = SupportAgent(config)
        for seed in range(3):
            request, kind = REQUESTS[fault]
            trace = make_trace(agent.run(request, kind, seed))
            trace.agent_id = agent_id
            s.ingest(trace, publish=False)
    return {"run_id": run, "status": "observed"}

@router.get("/clusters/{cluster_id}/context")
def diagnosis_context(cluster_id: str):
    return get_service().diagnosis_context(cluster_id)

@router.post("/clusters/{cluster_id}/diagnosis")
def record_diagnosis(cluster_id: str, body: Diagnosis):
    return get_service().record_diagnosis(cluster_id, body)

@router.get("/diagnoses/{diagnosis_id}/context")
def proposal_context(diagnosis_id: str):
    diagnosis, baseline, version = get_service().proposal_context(diagnosis_id)
    return {"diagnosis": diagnosis, "baseline": baseline, "base_version": version}

@router.post("/diagnoses/{diagnosis_id}/proposal")
def record_proposal(diagnosis_id: str, body: SubmittedProposal):
    return get_service().record_proposal(diagnosis_id, body.proposal, body.base_version)

