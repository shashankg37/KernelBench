"""Deterministic LangGraph support agent and independently injected faults."""
import ast
import operator
import random
from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from pydantic import BaseModel, ValidationError
from .models import Config, Step, Trace

class SearchArgs(BaseModel):
    query: str

class CalcArgs(BaseModel):
    expression: str

class CustomerArgs(BaseModel):
    customer_id: str

SCHEMAS = {"search_knowledge_base": SearchArgs, "calculator": CalcArgs,
           "retrieve_customer_info": CustomerArgs}

def search_knowledge_base(query: str) -> dict:
    return {"article": "Returns are available within 30 days.", "query": query}

def calculator(expression: str) -> dict:
    ops = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv}
    def compute(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return node.value
        if isinstance(node, ast.BinOp) and type(node.op) in ops:
            return ops[type(node.op)](compute(node.left), compute(node.right))
        raise ValueError("Unsupported arithmetic")
    return {"result": compute(ast.parse(expression, mode="eval").body)}

def retrieve_customer_info(customer_id: str) -> dict:
    return {"customer_id": customer_id, "plan": "standard"}

TOOLS = {"search_knowledge_base": search_knowledge_base, "calculator": calculator,
         "retrieve_customer_info": retrieve_customer_info}
FAULTS = ("vague_description", "malformed_arguments", "retry_loop", "missing_instruction")

def inject_fault(fault: str) -> Config:
    c = Config()
    if fault == "vague_description":
        c.tool_descriptions["search_knowledge_base"] = "Get customer information."
    elif fault == "malformed_arguments":
        c.argument_mode = "malformed"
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
    called: str
    error: bool

class SupportAgent:
    def __init__(self, config: Config):
        self.config = config.validate_tools()
        graph = StateGraph(State)
        graph.add_node("select", self.select)
        graph.add_node("execute", self.execute)
        graph.add_node("respond", self.respond)
        graph.add_edge(START, "select")
        graph.add_edge("select", "execute")
        graph.add_edge("execute", "respond")
        graph.add_edge("respond", END)
        self.graph = graph.compile()

    def select(self, s: State):
        kind = s["kind"]
        tool = {"policy": "search_knowledge_base", "math": "calculator", "account": "retrieve_customer_info"}[kind]
        if kind == "policy" and "Get customer information." == self.config.tool_descriptions["search_knowledge_base"]:
            tool = "retrieve_customer_info"
        return {"called": tool, "steps": [Step(step_type="selection", step_name="select", output=tool,
                                               error="wrong_tool" if kind == "policy" and tool != "search_knowledge_base" else None,
                                               cost=0.001, latency=0.01)]}

    def execute(self, s: State):
        tool = s["called"]
        args = {"search_knowledge_base": {"query": s["request"]},
                "calculator": {"expression": "2+3"},
                "retrieve_customer_info": {"customer_id": "C123"}}[tool]
        if self.config.argument_mode == "malformed" and s["kind"] == "math":
            args = {"unexpected": "value"}
        steps = list(s["steps"])
        output = {}
        failed = False
        retries = self.config.max_retries if s["kind"] == "account" else 0
        for attempt in range(retries + 1):
            try:
                parsed = SCHEMAS[tool].model_validate(args)
                output = TOOLS[tool](**parsed.model_dump())
                error = None
            except (ValidationError, ValueError, ArithmeticError):
                error = "schema_validation"
                failed = True
            steps.append(Step(step_type="tool", step_name=tool, input=args, output=output,
                              error=error, cost=0.002, latency=0.02))
            if retries == 0:
                break
            # Injected retry policy repeats even successful calls.
        if retries:
            steps[-1].error = "retry_loop"
            failed = True
        return {"steps": steps, "error": failed, "answer": output}

    def respond(self, s: State):
        answer = {"summary": "Support result"}
        if "next_step" in self.config.system_prompt or s["kind"] != "policy":
            answer["next_step"] = "Review the result"
        return {"answer": answer, "steps": s["steps"] + [
            Step(step_type="response", step_name="respond", output=answer,
                 error="missing_fields" if "next_step" not in answer else None, cost=0.001, latency=0.01)]}

    def run(self, request: str, kind: str, seed: int = 0) -> State:
        # Seed is part of replay inputs. Synthetic latency varies reproducibly.
        result = self.graph.invoke({"request": request, "kind": kind, "seed": seed})
        rng = random.Random(seed)
        for step in result["steps"]:
            step.latency *= rng.uniform(0.9, 1.1)
        return result

def make_trace(result: State) -> Trace:
    return Trace(execution_status="failed" if result.get("error") or any(s.error for s in result["steps"]) else "success", steps=result["steps"])

