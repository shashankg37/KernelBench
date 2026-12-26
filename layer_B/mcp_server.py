"""Six typed MCP tools. Write tools operate on approved local versions."""
from typing import Annotated
from pydantic import Field
from mcp.server.fastmcp import FastMCP
from .api import get_service

mcp = FastMCP("AGNES Layer B")

@mcp.tool()
def list_failed_traces(limit: Annotated[int, Field(ge=1, le=1000)] = 100,
                       slow_seconds: Annotated[float | None, Field(ge=0)] = None) -> list[dict]:
    s = get_service()
    if s.lf:
        s.sync_traces(limit)
    if slow_seconds is not None:
        return s.traces(slow=slow_seconds)[:limit]
    return s.traces(failed=True)[:limit]

@mcp.tool()
def get_trace_tree(trace_id: str) -> dict:
    return get_service().store.get("Trace", trace_id)

@mcp.tool()
def cluster_failures() -> list[dict]:
    return get_service().clusters()

@mcp.tool()
def get_prompt_versions(agent_id: str) -> dict:
    s = get_service()
    local = [v for v in s.store.list("ConfigVersion") if v["agent_id"] == agent_id]
    try:
        remote = s.lf.versions("layer-b-" + agent_id) if s.lf else None
        status = "ok" if s.lf else "local"
    except Exception:
        remote, status = None, "unavailable"
    return {"local": local, "langfuse": remote, "status": status}

@mcp.tool()
def write_prompt_version(version_id: str) -> dict:
    # Never accepts arbitrary configuration or approves a patch.
    return get_service().sync_version(version_id)

@mcp.tool()
def write_scores(version_id: str) -> dict:
    s = get_service()
    v = s.store.get("ConfigVersion", version_id)
    if v["status"] != "approved":
        raise ValueError("Approved version required")
    scores = [x for x in s.store.list("Score") if x["version_id"] == version_id]
    return {"scores": scores, "sync": s.sync_version(version_id)["sync"]}

if __name__ == "__main__":
    mcp.run(transport="stdio")

