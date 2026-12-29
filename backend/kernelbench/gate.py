from __future__ import annotations

import ast
from dataclasses import dataclass


ALLOWED_IMPORTS = {"torch", "triton", "triton.language"}
FORBIDDEN_CALLS = {"compile", "eval", "exec", "open", "__import__", "input"}


@dataclass(frozen=True)
class GateResult:
    passed: bool
    reasons: tuple[str, ...]


def check_candidate(code: str, entrypoint: str = "kernel") -> GateResult:
    """Conservative syntax/security preflight; this does not establish correctness."""
    try:
        tree = ast.parse(code)
    except SyntaxError as error:
        return GateResult(False, (f"syntax error at line {error.lineno}: {error.msg}",))

    reasons: list[str] = []
    definitions = [node for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]
    names = [node.name for node in definitions]
    duplicate_names = sorted({name for name in names if names.count(name) > 1})
    if duplicate_names:
        reasons.append(f"top-level function names must be unique: {', '.join(duplicate_names)}")
    if not any(isinstance(node, ast.FunctionDef) and node.name == entrypoint for node in definitions):
        reasons.append(f"required entrypoint `{entrypoint}` is missing")
    if any(isinstance(node, ast.AsyncFunctionDef) for node in definitions):
        reasons.append("async candidate functions are not supported")

    jit_functions = [node for node in definitions if any(_is_jit_decorator(item) for item in node.decorator_list)]
    if any(function.name == entrypoint for function in jit_functions):
        reasons.append(f"entrypoint `{entrypoint}` must be a plain Python function without @triton.jit")
    if not jit_functions:
        reasons.append("candidate must define at least one @triton.jit kernel")

    entrypoint_function = next(
        (node for node in definitions if node.name == entrypoint and isinstance(node, ast.FunctionDef)),
        None,
    )
    if entrypoint_function is not None:
        for call in (node for node in ast.walk(entrypoint_function) if isinstance(node, ast.Call)):
            if (
                isinstance(call.func, ast.Attribute)
                and isinstance(call.func.value, ast.Name)
                and call.func.value.id == "tl"
            ):
                reason = (
                    f"tl.{call.func.attr} at line {call.lineno} cannot be called from the plain Python entrypoint; "
                    "Triton language calls belong inside @triton.jit kernels"
                )
                if call.func.attr == "cdiv":
                    reason += "; use triton.cdiv(...) for host-side launch-grid math"
                reasons.append(reason)

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name not in ALLOWED_IMPORTS:
                    reasons.append(f"import is not allowed: {alias.name}")
        elif isinstance(node, ast.ImportFrom) and node.module not in ALLOWED_IMPORTS:
            reasons.append(f"import is not allowed: {node.module or ''}")
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            if node.func.id in FORBIDDEN_CALLS:
                reasons.append(f"call is not allowed: {node.func.id}")

    for function in jit_functions:
        for call in (node for node in ast.walk(function) if isinstance(node, ast.Call)):
            if _is_tl_call(call, "load") and not _has_keyword(call, "mask"):
                reasons.append(f"tl.load at line {call.lineno} must specify a mask")
            if _is_tl_call(call, "store") and not _has_keyword(call, "mask"):
                reasons.append(f"tl.store at line {call.lineno} must specify a mask")

    unique_reasons = tuple(dict.fromkeys(reasons))
    return GateResult(not unique_reasons, unique_reasons)


def _is_jit_decorator(node: ast.expr) -> bool:
    return isinstance(node, ast.Attribute) and node.attr == "jit" and isinstance(node.value, ast.Name) and node.value.id == "triton"


def _is_tl_call(node: ast.Call, name: str) -> bool:
    return isinstance(node.func, ast.Attribute) and node.func.attr == name and isinstance(node.func.value, ast.Name) and node.func.value.id == "tl"


def _has_keyword(call: ast.Call, name: str) -> bool:
    return any(keyword.arg == name for keyword in call.keywords)
