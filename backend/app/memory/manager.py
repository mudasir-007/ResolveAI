from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    Case,
    Conversation,
    Investigation,
    Message,
    PRD,
    PatchAttempt,
    PRDConflict,
    PRDDecision,
)
from app.llm.gateway import LLMGateway
from app.prompts.templates import render_prompt
from app.schemas.agents import MemoryCompactionOutput


@dataclass
class WorkingMemoryPacket:
    case_facts: dict[str, Any] = field(default_factory=dict)
    recent_turns: list[dict[str, str]] = field(default_factory=list)
    questions_asked: list[str] = field(default_factory=list)
    rolling_summary: str = ""
    active_prd_decisions: list[dict[str, str]] = field(default_factory=list)
    open_conflicts: list[dict[str, str]] = field(default_factory=list)
    latest_investigation: dict[str, Any] | None = None
    prior_patch_attempts: list[dict[str, Any]] = field(default_factory=list)


class ContextMemoryManager:
    def __init__(self, llm: LLMGateway | None = None) -> None:
        self.llm = llm or LLMGateway()

    async def build_packet(
        self, db: AsyncSession, case: Case, conversation_id: UUID, limit: int = 10
    ) -> WorkingMemoryPacket:
        conv = await db.get(Conversation, conversation_id)
        msgs = list(
            (
                await db.scalars(
                    select(Message)
                    .where(Message.conversation_id == conversation_id)
                    .order_by(Message.seq_num.desc())
                    .limit(limit)
                )
            ).all()
        )
        recent = [
            {"role": m.sender_type, "agent_id": m.agent_id or "", "content": m.content[:1000]}
            for m in reversed(msgs)
        ]

        decisions: list[dict[str, str]] = []
        conflicts: list[dict[str, str]] = []
        prd = await db.scalar(select(PRD).where(PRD.case_id == case.id))
        if prd is not None:
            dec_rows = (
                await db.scalars(
                    select(PRDDecision).where(
                        PRDDecision.prd_id == prd.id, PRDDecision.status == "ACTIVE"
                    )
                )
            ).all()
            decisions = [
                {"decision_key": d.decision_key, "statement": d.statement} for d in dec_rows
            ]
            conf_rows = (
                await db.scalars(
                    select(PRDConflict).where(
                        PRDConflict.prd_id == prd.id, PRDConflict.resolution_status == "OPEN"
                    )
                )
            ).all()
            conflicts = [
                {
                    "decision_key": c.decision_key,
                    "a": c.stakeholder_a_statement,
                    "b": c.stakeholder_b_statement,
                }
                for c in conf_rows
            ]

        inv_dict: dict[str, Any] | None = None
        attempts: list[dict[str, Any]] = []
        inv = await db.scalar(
            select(Investigation)
            .where(Investigation.case_id == case.id)
            .order_by(Investigation.id.desc())
            .limit(1)
        )
        if inv is not None:
            inv_dict = {
                "id": str(inv.id),
                "status": inv.status,
                "summary": inv.summary,
                "root_cause": inv.root_cause,
            }
            att_rows = (
                await db.scalars(
                    select(PatchAttempt)
                    .where(PatchAttempt.investigation_id == inv.id)
                    .order_by(PatchAttempt.attempt_number)
                )
            ).all()
            attempts = [
                {
                    "attempt": a.attempt_number,
                    "status": a.status,
                    "exit_code": a.test_exit_code,
                    "diff_summary": a.diff_summary[:500],
                }
                for a in att_rows
            ]

        return WorkingMemoryPacket(
            case_facts=dict(case.extracted_facts_json or {}),
            recent_turns=recent,
            questions_asked=list(case.questions_asked_json or []),
            rolling_summary=conv.rolling_summary if conv else "",
            active_prd_decisions=decisions,
            open_conflicts=conflicts,
            latest_investigation=inv_dict,
            prior_patch_attempts=attempts,
        )

    async def maybe_compact(
        self,
        db: AsyncSession,
        case: Case,
        conv: Conversation,
        *,
        trace_id: UUID | None = None,
        window: int = 10,
    ) -> None:
        all_msgs = list(
            (
                await db.scalars(
                    select(Message)
                    .where(Message.conversation_id == conv.id)
                    .order_by(Message.seq_num)
                )
            ).all()
        )
        if len(all_msgs) <= window:
            return
        older = all_msgs[:-window]
        formatted = [
            f"#{m.seq_num} [{m.sender_type}{'/' + m.agent_id if m.agent_id else ''}]: {m.content[:600]}"
            for m in older[-10:]
        ]
        sys_p, usr_p, tmpl = render_prompt(
            "PRM-INTAKE-002",
            prior_summary=conv.rolling_summary or "(none)",
            prior_facts_json=case.extracted_facts_json or {},
            messages_to_compact=formatted,
        )
        out = await self.llm.generate_structured(
            MemoryCompactionOutput,
            usr_p,
            system_prompt=sys_p,
            tier=tmpl.tier,
            trace_id=trace_id,
            case_id=case.id,
            agent_id="MEMORY",
            prompt_id=tmpl.prompt_id,
            db=db,
        )
        conv.rolling_summary = out.updated_summary
        if out.merged_facts:
            merged = dict(case.extracted_facts_json or {})
            merged.update(out.merged_facts)
            case.extracted_facts_json = merged
