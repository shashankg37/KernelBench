"""Syntax-only validation of the operator contract. Never executes editor code."""
from __future__ import annotations

import ast
import keyword


def inspect_operator(code: str, entrypoint: str = "reference") -> dict:
    if not entrypoint.isidentifier() or keyword.iskeyword(entrypoint):
        raise ValueError("Reference entrypoint must be a Python identifier.")
    try:
        tree = ast.parse(code)
    except (SyntaxError, ValueError, RecursionError) as error:
        line = getattr(error, "lineno", None)
        raise ValueError(f"Invalid Python{f' at line {line}' if line else ''}: {getattr(error, 'msg', str(error))}") from error
    nodes = [node for node in tree.body if isinstance(node, (ast.FunctionDef, ast.ClassDef, ast.AsyncFunctionDef))]
    definitions = {node.name: node for node in nodes}
    for name in {entrypoint, "Model", "make_inputs", "get_inputs", "get_init_inputs"}:
        if sum(node.name == name for node in nodes) > 1:
            raise ValueError(f"Define {name} only once; duplicate definitions are ambiguous.")
    function = definitions.get(entrypoint)
    model = definitions.get("Model") if entrypoint == "reference" and function is None else None
    if function is None and not isinstance(model, ast.ClassDef):
        raise ValueError(f"Define {entrypoint}(*args), or a Model class with forward(...).")
    if function is not None and not isinstance(function, ast.FunctionDef):
        raise ValueError(f"{entrypoint} must be a function.")
    factory = next((name for name in ("make_inputs", "get_inputs") if isinstance(definitions.get(name), ast.FunctionDef)), None)
    if "make_inputs" in definitions and "get_inputs" in definitions:
        raise ValueError("Define only one input factory: make_inputs(shape, dtype, device) or get_inputs().")
    for name, arity in (("make_inputs", 3), ("get_inputs", 0), ("get_init_inputs", 0)):
        node = definitions.get(name)
        if node is None:
            continue
        if not isinstance(node, ast.FunctionDef):
            raise ValueError(f"{name} must be a synchronous function.")
        args = node.args
        count = len(args.posonlyargs) + len(args.args)
        if count - len(args.defaults) > arity or (count < arity and args.vararg is None) or any(default is None for default in args.kw_defaults):
            raise ValueError(f"{name} must accept {arity} positional arguments with no required keyword arguments.")
    if model is not None:
        function = next((node for node in model.body if isinstance(node, ast.FunctionDef) and node.name == "forward"), None)
        if function is None:
            raise ValueError("Model operators require a synchronous forward(...) method.")
    if function is not None:
        args = function.args
        positional = args.posonlyargs + args.args
        required = len(positional) - len(args.defaults) - (1 if model is not None else 0)
        if factory is None and (required > 1 or any(default is None for default in args.kw_defaults)):
            raise ValueError("Multiple required inputs need make_inputs(shape, dtype, device) or get_inputs(). Return a list/tuple of positional arguments or a dict of keyword arguments.")
    metadata = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name) and node.targets[0].id in {"SHAPES", "DTYPE"}:
            try:
                metadata[node.targets[0].id] = ast.literal_eval(node.value)
            except (ValueError, TypeError, RecursionError):
                raise ValueError(f"{node.targets[0].id} must be a literal value.") from None
    return {"entrypoint": entrypoint, "operator": "rmsnorm" if "rsqrt" in code and "mean" in code else "editor-operator",
            "input_factory": factory, "model_class": model is not None, **metadata}
