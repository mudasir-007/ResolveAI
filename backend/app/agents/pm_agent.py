from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Case
from app.knowledge.service import KnowledgeService
from app.llm.gateway import LLMGateway
from app.memory.manager import WorkingMemoryPacket
from app.observability.tracing import finish_span, langsmith_span
from app.prompts.templates import render_prompt
from app.schemas.agents import (
    PMConflictCheckOutput,
    PMDiscoveryOutput,
    PRDDraftOutput,
    TicketBreakdownOutput,
)
from app.tools.runtime import ToolRuntime


class PMAgent:
    def __init__(
        self,
        llm: LLMGateway | None = None,
        tools: ToolRuntime | None = None,
        knowledge: KnowledgeService | None = None,
    ) -> None:
        self.llm = llm or LLMGateway()
        self.knowledge = knowledge or KnowledgeService(self.llm)
        self.tools = tools or ToolRuntime(self.knowledge)

    async def _inspect_code_capabilities(self, db: AsyncSession, query: str) -> dict[str, Any]:
        try:
            res = await self.tools.execute(
                "AGT-PM", "repo_search", {"pattern": ""}, db=db
            )
            return res.payload
        except Exception as exc:
            return {"error": str(exc)}

    async def run_discovery(
        self,
        db: AsyncSession,
        case: Case,
        *,
        packet: WorkingMemoryPacket,
        kb_hits: list[dict[str, Any]] | None = None,
        trace_id: uuid.UUID | None = None,
    ) -> PMDiscoveryOutput:
        async with langsmith_span(
            "agent.AGT-PM.discovery",
            run_type="chain",
            inputs={"case_key": case.case_key, "description": case.description},
            tags=["agent:AGT-PM", "prompt:PRM-PM-001"],
            metadata={"case_id": str(case.id)},
        ) as span:
            code_summary = await self._inspect_code_capabilities(db, case.description)
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-PM-001",
                working_memory_json={
                    "description": case.description,
                    "facts": packet.case_facts,
                    "recent_turns": packet.recent_turns,
                    "questions_asked": packet.questions_asked,
                },
                existing_capabilities_kb=kb_hits or [],
                code_capabilities_summary=code_summary,
            )
            out = await self.llm.generate_structured(
                PMDiscoveryOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tmpl.tier,
                trace_id=trace_id,
                case_id=case.id,
                agent_id="AGT-PM",
                prompt_id=tmpl.prompt_id,
                db=db,
            )
            finish_span(span, outputs=out.model_dump(mode="json"))
            return out

    async def check_conflicts(
        self,
        db: AsyncSession,
        *,
        case_id: uuid.UUID,
        new_message: str,
        speaker_role: str,
        active_decisions: list[dict[str, str]],
        current_prd: dict[str, Any] | None,
        recent_messages: list[dict[str, str]],
        trace_id: uuid.UUID | None = None,
    ) -> PMConflictCheckOutput:
        async with langsmith_span(
            "agent.AGT-PM.conflict_check",
            run_type="chain",
            inputs={"speaker_role": speaker_role, "active_decisions_count": len(active_decisions)},
            tags=["agent:AGT-PM", "prompt:PRM-PM-003"],
            metadata={"case_id": str(case_id)},
        ) as span:
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-PM-003",
                speaker_name_role=speaker_role,
                new_stakeholder_message=new_message,
                active_decisions_json=active_decisions,
                current_prd_json=current_prd or {},
                recent_messages_json=recent_messages,
            )
            out = await self.llm.generate_structured(
                PMConflictCheckOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tmpl.tier,
                trace_id=trace_id,
                case_id=case_id,
                agent_id="AGT-PM",
                prompt_id=tmpl.prompt_id,
                db=db,
            )
            finish_span(span, outputs=out.model_dump(mode="json"))
            return out

    async def draft_prd(
        self,
        db: AsyncSession,
        case: Case,
        *,
        packet: WorkingMemoryPacket,
        current_prd: dict[str, Any] | None = None,
        active_decisions: list[dict[str, str]] | None = None,
        kb_hits: list[dict[str, Any]] | None = None,
        trace_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        async with langsmith_span(
            "agent.AGT-PM.draft_prd",
            run_type="chain",
            inputs={"case_key": case.case_key, "has_current_prd": current_prd is not None},
            tags=["agent:AGT-PM", "prompt:PRM-PM-002"],
            metadata={"case_id": str(case.id)},
        ) as span:
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-PM-002",
                working_memory_json={
                    "description": case.description,
                    "facts": packet.case_facts,
                    "rolling_summary": packet.rolling_summary,
                    "recent_turns": packet.recent_turns,
                },
                current_prd_json=current_prd or {},
                active_decisions_json=active_decisions if active_decisions is not None else packet.active_prd_decisions,
                kb_historical_prds=kb_hits or [],
            )
            prd_out = await self.llm.generate_structured(
                PRDDraftOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tmpl.tier,
                trace_id=trace_id,
                case_id=case.id,
                agent_id="AGT-PM",
                prompt_id=tmpl.prompt_id,
                db=db,
            )
            dumped = prd_out.model_dump(mode="json")
            finish_span(span, outputs=dumped)
            return dumped

    async def decompose_tickets(
        self,
        db: AsyncSession,
        *,
        case_id: uuid.UUID,
        approved_prd: dict[str, Any],
        active_decisions: list[dict[str, str]],
        trace_id: uuid.UUID | None = None,
    ) -> TicketBreakdownOutput:
        async with langsmith_span(
            "agent.AGT-PM.decompose_tickets",
            run_type="chain",
            inputs={"prd_title": approved_prd.get("title", "")},
            tags=["agent:AGT-PM", "prompt:PRM-PM-004"],
            metadata={"case_id": str(case_id)},
        ) as span:
            code_summary = await self._inspect_code_capabilities(db, approved_prd.get("title", ""))
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-PM-004",
                approved_prd_json=approved_prd,
                active_decisions_json=active_decisions,
                repo_architecture_summary=code_summary,
            )
            out = await self.llm.generate_structured(
                TicketBreakdownOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tmpl.tier,
                trace_id=trace_id,
                case_id=case_id,
                agent_id="AGT-PM",
                prompt_id=tmpl.prompt_id,
                db=db,
            )
            finish_span(span, outputs=out.model_dump(mode="json"))
            return out
