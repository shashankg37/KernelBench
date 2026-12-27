"""Deterministic LangGraph request-processing agent without external tools."""
import random
from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from pydantic import BaseModel, ValidationError
from .models import Config, Step, Trace

FAULTS = ("ambiguous_instruction", "malformed_output", "retry_loop", "missing_instruction")

class Answer(BaseModel):
    summary: str
    next_step: str

def inject_fault(fault: str) -> Config:
    c = Config()
    if fault == "ambiguous_instruction":
        c.task_description = "Handle things."
    elif fault == "malformed_output":
        c.output_mode = "malformed"
    elif fault == "retry_loop":
        c.max_retries = 3
    elif fault == "missing_instruction":
        c.system_prompt = "Answer support requests with a summary."
    else:
        raise ValueError("Unknown fault")
    return c

class State(TypedDict, total=False):
    request: str
    kind: str
    seed: int
    steps: list[Step]
    answer: dict

class SupportAgent:
    def __init__(self, config: Config):
        self.config = config.validate_config()
        graph = StateGraph(State)
        graph.add_node("interpret", self.interpret)
        graph.add_node("respond", self.respond)
        graph.add_edge(START, "interpret")
        graph.add_edge("interpret", "respond")
        graph.add_edge("respond", END)
        self.graph = graph.compile()

    def interpret(self, s: State):
        if s["kind"] not in ("policy", "faq", "guide"):
            raise ValueError("Unknown request kind")
        ambiguous = s["kind"] == "policy" and self.config.task_description == "Handle things."
        return {"steps": [Step(step_type="interpretation", step_name="interpret",
            input=s["request"], error="ambiguous_instruction" if ambiguous else None,
            cost=0.001, latency=0.01)]}

    def respond(self, s: State):
        steps = list(s["steps"])
        summary = "Setup starts in Settings." if s["kind"] == "guide" else "Returns are available within 30 days."
        answer = {"summary": summary}
        if "next_step" in self.config.system_prompt or s["kind"] != "policy":
            answer["next_step"] = "Review the result"
        if s["kind"] == "faq" and self.config.output_mode == "malformed":
            answer = {"unexpected": "value"}
        if steps[0].error == "ambiguous_instruction":
            answer = {"summary": "Please clarify", "next_step": "Provide more detail"}
        try:
            Answer.model_validate(answer)
            error = None
        except ValidationError:
            error = "missing_fields" if "summary" in answer and "next_step" not in answer else "output_validation"
        retries = self.config.max_retries if s["kind"] == "guide" else 0
        for _ in range(retries + 1):
            steps.append(Step(step_type="response", step_name="respond", output=answer,
                error=error, cost=0.001, latency=0.01))
        if retries:
            steps[-1].error = "retry_loop"
        return {"answer": answer, "steps": steps}

    def run(self, request: str, kind: str, seed: int = 0) -> State:
        result = self.graph.invoke({"request": request, "kind": kind, "seed": seed})
        rng = random.Random(seed)
        for step in result["steps"]:
            step.latency *= rng.uniform(0.9, 1.1)
        return result

def make_trace(result: State) -> Trace:
    return Trace(execution_status="failed" if any(s.error for s in result["steps"]) else "success",
                 steps=result["steps"])

