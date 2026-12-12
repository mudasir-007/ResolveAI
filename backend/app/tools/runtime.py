from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.integrations.git_adapter import LocalGitPRAdapter
from app.integrations.sandbox_adapter import CredCollectSandboxAdapter
from app.knowledge.service import KnowledgeService
from app.observability.metrics import resolveai_tool_executions_total
from app.observability.tracing import finish_span, langsmith_span
from app.security.guards import assert_sandbox_path, assert_select_only_sql
from app.security.redactor import redact_data

settings = get_settings()

AGENT_TOOL_MATRIX: dict[str, set[str]] = {
    "AGT-BUG": {
        "repo_read",
        "repo_search",
        "apply_patch_sandbox",
        "run_tests",
        "revert_sandbox_changes",
        "api_probe",
        "log_search",
        "db_query_readonly",
        "knowledge_search",
    },
    "AGT-PM": {"repo_search", "repo_read", "knowledge_search", "api_probe"},
    "AGT-INTAKE": {"knowledge_search"},
    "AGT-CLASSIFY": {"knowledge_search", "repo_search", "repo_read", "api_probe"},
    "AGT-FOLLOWUP": {"knowledge_search", "api_probe", "run_tests"},
}

_SEARCHABLE_SUFFIXES = {".py", ".yaml", ".yml", ".json", ".md", ".toml"}


@dataclass
class ToolResult:
    success: bool
    summary: str
    payload: dict[str, Any]


class ToolRuntime:
    def __init__(self, knowledge: KnowledgeService | None = None) -> None:
        self.root = Path(settings.sandbox_repo_path).resolve()
        self.git = LocalGitPRAdapter()
        self.sandbox = CredCollectSandboxAdapter()
        self.knowledge = knowledge or KnowledgeService()

    def _check_agent(self, agent_id: str, tool_name: str) -> None:
        allowed = AGENT_TOOL_MATRIX.get(agent_id, set())
        if tool_name not in allowed:
            raise PermissionError(f"agent {agent_id} cannot invoke {tool_name}")

    async def execute(
        self,
        agent_id: str,
        tool_name: str,
        args: dict[str, Any],
        *,
        sandbox_session: AsyncSession | None = None,
        db: AsyncSession | None = None,
    ) -> ToolResult:
        self._check_agent(agent_id, tool_name)
        async with langsmith_span(
            f"tool.{tool_name}",
            run_type="tool",
            inputs={"agent_id": agent_id, "args": redact_data(args)},
            tags=[f"agent:{agent_id}", f"tool:{tool_name}"],
        ) as span:
            res = await self._execute_inner(
                agent_id,
                tool_name,
                args,
                sandbox_session=sandbox_session,
                db=db,
            )
            try:
                resolveai_tool_executions_total.labels(
                    tool_name=tool_name, agent_id=agent_id, success=str(res.success).lower()
                ).inc()
            except Exception:
                pass
            finish_span(span, outputs={"success": res.success, "summary": res.summary, "payload": redact_data(res.payload)})
            return res

    async def _execute_inner(
        self,
        agent_id: str,
        tool_name: str,
        args: dict[str, Any],
        *,
        sandbox_session: AsyncSession | None = None,
        db: AsyncSession | None = None,
    ) -> ToolResult:
        if tool_name == "repo_read":
            rel = args["path"]
            path = assert_sandbox_path(self.root, rel)
            if not path.is_file():
                return ToolResult(False, "file not found", {"path": rel})
            return ToolResult(
                True,
                "read file",
                {"path": rel, "content": path.read_text(encoding="utf-8")[:20000]},
            )

        if tool_name == "repo_search":
            needle = args.get("pattern", "").lower()
            hits: list[dict[str, Any]] = []
            for p in sorted(self.root.rglob("*")):
                if not p.is_file() or p.suffix.lower() not in _SEARCHABLE_SUFFIXES:
                    continue
                if any(part in {".git", "build", "__pycache__", ".pytest_cache"} for part in p.parts):
                    continue
                try:
                    txt = p.read_text(encoding="utf-8")
                except OSError:
                    continue
                if not needle or needle in txt.lower():
                    rel_path = str(p.relative_to(self.root))
                    matching_lines = [
                        f"L{idx}: {line.strip()[:160]}"
                        for idx, line in enumerate(txt.splitlines(), start=1)
                        if not needle or needle in line.lower()
                    ][:5]
                    hits.append({"path": rel_path, "lines": matching_lines})
            return ToolResult(
                True,
                "search complete",
                {"matches": [h["path"] for h in hits[:30]], "details": hits[:15]},
            )

        if tool_name == "apply_patch_sandbox":
            rel = args["path"]
            content = args["content"]
            path = assert_sandbox_path(self.root, rel)
            if rel.startswith("rules/") or "/rules/" in rel or rel.startswith(".git"):
                raise PermissionError("Cannot modify compliance rules or git metadata directly")
            if not path.parent.exists():
                return ToolResult(False, "parent directory missing", {"path": rel})
            self.git.apply_text_patch(rel, content)
            return ToolResult(True, "patch applied", {"path": rel})

        if tool_name == "run_tests":
            target = args.get("path", "tests")
            code, output = self.git.run_tests_detailed(target)
            return ToolResult(
                code == 0,
                "tests passed" if code == 0 else "tests failed",
                {"exit_code": code, "output": output[:8000]},
            )

        if tool_name == "revert_sandbox_changes":
            self.git.revert_all()
            return ToolResult(True, "reverted", {})

        if tool_name == "api_probe":
            endpoint = args.get("endpoint", "health")
            try:
                if "dashboard" in endpoint:
                    data = await self.sandbox.dashboard_summary()
                elif endpoint in {"health", "sandbox/health"}:
                    data = await self.sandbox.health()
                else:
                    data = await self.sandbox.get_endpoint(endpoint)
                return ToolResult(True, "api probe ok", {"endpoint": endpoint, "data": data})
            except Exception as exc:
                return ToolResult(
                    False, "api probe failed", {"endpoint": endpoint, "error": str(exc)}
                )

        if tool_name == "log_search":
            log_path = self.root / "logs" / "sandbox.jsonl"
            if not log_path.is_file():
                return ToolResult(True, "no logs", {"lines": []})
            q = args.get("query", "").lower()
            lines = []
            for line in log_path.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                if not q or q in line.lower():
                    try:
                        lines.append(json.loads(line))
                    except json.JSONDecodeError:
                        lines.append({"raw": line})
            return ToolResult(True, "log search", {"lines": lines[-50:]})

        if tool_name == "db_query_readonly":
            sql = args.get("sql", "")
            assert_select_only_sql(sql)
            if sandbox_session is None:
                return ToolResult(False, "no sandbox session", {})
            try:
                rows = (await sandbox_session.execute(text(sql))).mappings().all()
                return ToolResult(
                    True,
                    "query ok",
                    {"rows": [{k: str(v) if not isinstance(v, (int, float, bool, type(None))) else v for k, v in dict(r).items()} for r in rows[:100]]},
                )
            except Exception as exc:
                return ToolResult(False, "query error", {"error": str(exc)})

        if tool_name == "knowledge_search":
            if db is None:
                return ToolResult(False, "no db session for knowledge search", {"matches": []})
            q = str(args.get("query", ""))
            limit = int(args.get("limit", 5))
            matches = await self.knowledge.hybrid_search(db, q, limit=limit)
            return ToolResult(True, "knowledge search ok", {"matches": matches})

        return ToolResult(False, f"unknown tool {tool_name}", {})
