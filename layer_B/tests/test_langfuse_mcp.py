"""Capability, pagination and response-boundary checks for the MCP reader."""
import asyncio
import json
from types import SimpleNamespace

import pytest
from mcp.types import CallToolResult, TextContent, Tool

from layer_B.langfuse_mcp import LangfuseMCP


SCHEMA = {"type": "object", "properties": {
    "traceId": {"type": "string"}, "fromStartTime": {"type": "string"}, "toStartTime": {"type": "string"},
    "limit": {"type": "integer", "maximum": 20}, "cursor": {"type": "string"},
    "projectId": {"type": "string"}, "fields": {"type": "array", "items": {"type": "string"}}},
    "required": ["traceId", "fromStartTime", "toStartTime", "projectId", "limit"], "additionalProperties": False}
QUERIES = [{"trace_id": "trace-a", "from_time": "2026-12-01T00:00:00Z", "to_time": "2026-12-01T01:00:00Z"}]


class Session:
    def __init__(self, pages, *, tool_name="listObservations", schema=None):
        self.pages, self.calls, self.discovery = pages, [], []
        self.tool = Tool(name=tool_name, inputSchema=schema if schema is not None else SCHEMA)

    async def list_tools(self, cursor=None):
        self.discovery.append(cursor)
        if cursor is None:
            return SimpleNamespace(tools=[Tool(name="writePrompt", inputSchema={"type": "object"})], nextCursor="tools-next")
        return SimpleNamespace(tools=[self.tool], nextCursor=None)

    async def call_tool(self, name, arguments):
        self.calls.append((name, arguments))
        return self.pages[len(self.calls) - 1]


def reply(data, cursor=None, *, text=False):
    payload = {"data": data, "meta": {"cursor": cursor} if cursor else {}}
    return CallToolResult(content=[TextContent(type="text", text=json.dumps(payload))] if text else [],
                          structuredContent=None if text else payload)


def test_discovery_org_project_text_result_empty_pages_and_deduplication():
    row = {"id": "observation-a", "traceId": "trace-a"}
    session = Session([reply([], "next"), reply([row], "last", text=True), reply([row])])
    client = LangfuseMCP("https://example.test/mcp", "secret", project_id="project")
    result = asyncio.run(client.read_session(session, QUERIES, 5))
    assert session.discovery == [None, "tools-next"]
    assert [name for name, _ in session.calls] == ["listObservations"] * 3
    assert session.calls[0][1]["projectId"] == "project"
    assert session.calls[0][1]["limit"] == 20
    assert result["traces"][0]["observations"] == [row]
    assert result["traces"][0]["complete"]


def test_pagination_budget_reports_partial_coverage():
    session = Session([reply([{ "id": "observation-a", "traceId": "trace-a"}], "next")])
    result = asyncio.run(LangfuseMCP("https://example.test", "secret", "project").read_session(session, QUERIES, 1))
    assert not result["traces"][0]["complete"]
    assert result["traces"][0]["pages"] == 1


@pytest.mark.parametrize("case", ["missing_tool", "schema_drift", "remote_error", "wrong_trace", "repeated_cursor", "malformed"])
def test_unsupported_or_invalid_mcp_data_is_rejected(case):
    schema, name = SCHEMA, "listObservations"
    pages = [reply([])]
    if case == "missing_tool":
        name = "unrecognizedTraceTool"
    elif case == "schema_drift":
        schema = {"type": "object", "properties": {"unknownRequiredInput": {"type": "string"}}}
    elif case == "remote_error":
        pages = [CallToolResult(isError=True, content=[TextContent(type="text", text="password=untrusted")])]
    elif case == "wrong_trace":
        pages = [reply([{"id": "observation-a", "traceId": "unrelated"}])]
    elif case == "repeated_cursor":
        pages = [reply([], "same"), reply([], "same")]
    else:
        pages = [CallToolResult(content=[TextContent(type="text", text="not JSON")])]
    session = Session(pages, tool_name=name, schema=schema)
    with pytest.raises(ValueError):
        asyncio.run(LangfuseMCP("https://example.test", "secret", "project").read_session(session, QUERIES, 5))
    if case in ("schema_drift", "missing_tool"):
        assert not session.calls


def test_project_mcp_environment_configuration(monkeypatch):
    monkeypatch.delenv("LAYER_B_LANGFUSE_MCP_URL", raising=False)
    monkeypatch.setenv("LANGFUSE_HOST", "https://langfuse.test/")
    monkeypatch.setenv("LANGFUSE_SECRET_KEY", "private-key")
    monkeypatch.setenv("LAYER_B_LANGFUSE_PROJECT_ID", "project-a")
    client = LangfuseMCP.from_env()
    assert client.url == "https://langfuse.test/api/public/mcp"
    assert client.secret == "private-key" and client.project_id == "project-a"
    monkeypatch.delenv("LANGFUSE_SECRET_KEY")
    with pytest.raises(ValueError, match="Configure"):
        LangfuseMCP.from_env()
