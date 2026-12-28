"""Read-only Langfuse project MCP client using the official Streamable HTTP SDK."""
from __future__ import annotations

import asyncio
import json
import os
from datetime import timedelta

import httpx
from jsonschema import validate
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from .integrations import IntegrationError


class LangfuseMCP:
    def __init__(self, url, secret, project_id=None, transport=None, timeout=30):
        self.url, self.secret, self.project_id = url, secret, project_id
        self.transport, self.timeout = transport, timeout

    @classmethod
    def from_env(cls):
        host = (os.getenv("LANGFUSE_HOST") or os.getenv("LANGFUSE_BASE_URL", "")).rstrip("/")
        url = os.getenv("LAYER_B_LANGFUSE_MCP_URL") or (host + "/api/public/mcp" if host else "")
        secret = os.getenv("LANGFUSE_SECRET_KEY", "")
        if not url or not secret:
            raise ValueError("Configure Langfuse project MCP URL/host and LANGFUSE_SECRET_KEY")
        parsed = httpx.URL(url)
        if parsed.scheme not in ("https", "http") or not parsed.host or parsed.userinfo:
            raise ValueError("Invalid Langfuse MCP endpoint")
        return cls(url, secret, os.getenv("LAYER_B_LANGFUSE_PROJECT_ID"))

    def read_traces(self, traces, max_pages=10):
        try:
            async def bounded_read():
                return await asyncio.wait_for(self._read(traces, max_pages), timeout=300)
            return asyncio.run(bounded_read())
        except Exception:
            # HTTP/SDK errors can contain request headers or untrusted remote text.
            raise IntegrationError("Langfuse MCP trace read failed") from None

    async def _read(self, traces, max_pages):
        async with httpx.AsyncClient(headers={"Authorization": "Bearer " + self.secret},
                timeout=self.timeout, transport=self.transport) as http:
            async with streamable_http_client(self.url, http_client=http) as (reader, writer, _):
                async with ClientSession(reader, writer, read_timeout_seconds=timedelta(seconds=self.timeout)) as session:
                    await session.initialize()
                    return await self.read_session(session, traces, max_pages)

    async def read_session(self, session, traces, max_pages):
        """Rediscover tools for every analysis, including paginated capability lists."""
        tools, cursor, seen = {}, None, set()
        for _ in range(100):
            page = await session.list_tools(cursor=cursor)
            tools.update({tool.name: tool for tool in page.tools})
            cursor = page.nextCursor
            if not cursor:
                break
            if cursor in seen:
                raise ValueError("Repeated tools cursor")
            seen.add(cursor)
        else:
            raise ValueError("Tool discovery limit exceeded")
        tool = tools.get("listObservations")
        if tool is None:
            raise ValueError("Langfuse project MCP lacks listObservations")
        schema = tool.inputSchema
        properties = schema.get("properties", {})
        if not {"traceId", "fromStartTime", "toStartTime"} <= properties.keys():
            raise ValueError("Unsupported observation query schema")
        results = []
        for trace in traces:
            base = {"traceId": trace["trace_id"], "fromStartTime": trace["from_time"],
                    "toStartTime": trace["to_time"]}
            if "limit" in properties:
                base["limit"] = min(50, properties["limit"].get("maximum", 50))
            if "fields" in properties:
                base["fields"] = ["*"]
            if "expandMetadataKeys" in properties:
                base["expandMetadataKeys"] = ["steps", "config_version_id", "evaluation_id", "dataset_id", "case_id"]
            if self.project_id and "projectId" in properties:
                base["projectId"] = self.project_id
            observations, cursor, seen = {}, None, set()
            complete, pages = False, 0
            for _ in range(max_pages):
                arguments = {**base, **({"cursor": cursor} if cursor else {})}
                validate(arguments, schema)
                reply = await session.call_tool("listObservations", arguments=arguments)
                pages += 1
                if reply.isError:
                    raise ValueError("Observation read failed")
                payload = self.payload(reply)
                rows = payload.get("data", payload.get("observations"))
                if not isinstance(rows, list):
                    raise ValueError("Missing observation data")
                for row in rows:
                    if not isinstance(row, dict) or not row.get("id") or row.get("traceId") != trace["trace_id"]:
                        raise ValueError("Observation identity mismatch")
                    observations[row["id"]] = row
                meta = payload.get("meta") or {}
                cursor = meta.get("cursor") or meta.get("nextCursor") or payload.get("nextCursor")
                if not cursor:
                    complete = True
                    break
                if not isinstance(cursor, str) or cursor in seen or "cursor" not in properties:
                    raise ValueError("Invalid observation cursor")
                seen.add(cursor)
            results.append({"trace_id": trace["trace_id"], "observations": list(observations.values()),
                            "complete": complete, "pages": pages})
        return {"tool": "listObservations", "traces": results}

    @staticmethod
    def payload(reply):
        if reply.structuredContent is not None:
            value = reply.structuredContent
        else:
            blocks = [block.text for block in reply.content if block.type == "text"]
            if len(blocks) != 1:
                raise ValueError("Unsupported MCP response")
            value = json.loads(blocks[0])
        if not isinstance(value, dict):
            raise ValueError("Unsupported MCP payload")
        return value
