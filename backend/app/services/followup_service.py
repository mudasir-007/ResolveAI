from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.followup_agent import FollowupAgent
from app.agents.knowledge_agent import KnowledgeAgent
from app.db.models import (
    ApprovalRequest,
    AuditEvent,
    Case,
    Conversation,
    FollowupTask,
    Message,
    Ticket,
)
from app.services import case_service
from app.tools.runtime import ToolRuntime


class FollowupService:
    def __init__(
        self,
        agent: FollowupAgent | None = None,
        knowledge_agent: KnowledgeAgent | None = None,
        tools: ToolRuntime | None = None,
    ) -> None:
        self.agent = agent or FollowupAgent()
        self.knowledge_agent = knowledge_agent or KnowledgeAgent()
        self.tools = tools or ToolRuntime()

    async def validate_resolution(
        self,
        db: AsyncSession,
        case: Case,
        *,
        is_resolved: bool,
        notes: str,
        trace_id: uuid.UUID | None = None,
    ) -> str:
        tid = trace_id or uuid.uuid4()
        tickets = list(
            (await db.scalars(select(Ticket).where(Ticket.case_id == case.id))).all()
        )
        delivered_notes = [
            {"id": str(t.id), "title": t.title, "status": t.status, "type": t.ticket_type}
            for t in tickets
        ]
        probe: dict[str, Any] = {"ran": False}
        if case.current_category == "BUG":
            try:
                api_res = await self.tools.execute("AGT-FOLLOWUP", "api_probe", {"endpoint": "health"}, db=db)
                probe = {"ran": True, "api_health": api_res.payload}
            except Exception as exc:
                probe = {"ran": True, "error": str(exc)}

        decision = await self.agent.validate_resolution(
            db,
            case=case,
            is_resolved=is_resolved,
            notes=notes,
            delivered_ticket_notes=delivered_notes,
            verification_probe_result=probe,
            trace_id=tid,
        )

        if not is_resolved or decision.recommended_case_status == "REOPENED":
            case.status = "REOPENED"
            case.closed_at = None
            db.add(
                FollowupTask(
                    case_id=case.id,
                    status="PENDING",
                    due_at=datetime.now(timezone.utc),
                )
            )
            action = "resolution.reopened"
        else:
            case.status = "RESOLVED_CLOSED"
            case.closed_at = datetime.now(timezone.utc)
            await self.knowledge_agent.distill_closed_case(
                db, case, resolution_notes=notes, trace_id=tid
            )
            action = "resolution.closed"

        conv = await db.scalar(select(Conversation).where(Conversation.case_id == case.id))
        if conv is not None:
            await case_service.append_message(
                db,
                conv,
                sender_type="AGENT",
                content=decision.assistant_message,
                agent_id="AGT-FOLLOWUP",
                trace_id=tid,
            )
        db.add(
            AuditEvent(
                case_id=case.id,
                action=action,
                actor="AGT-FOLLOWUP",
                payload_json=decision.model_dump(mode="json"),
                trace_id=tid,
            )
        )
        return decision.assistant_message

    async def run_cycle(
        self,
        db: AsyncSession,
        *,
        trace_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        tid = trace_id or uuid.uuid4()
        pending = list(
            (
                await db.scalars(
                    select(FollowupTask).where(FollowupTask.status == "PENDING").limit(50)
                )
            ).all()
        )
        nudges: list[dict[str, Any]] = []
        for task in pending:
            case = await db.get(Case, task.case_id)
            if case is None:
                task.status = "DONE"
                continue
            tickets = list(
                (await db.scalars(select(Ticket).where(Ticket.case_id == task.case_id))).all()
            )
            approvals = list(
                (
                    await db.scalars(
                        select(ApprovalRequest).where(ApprovalRequest.case_id == task.case_id)
                    )
                ).all()
            )
            conv = await db.scalar(select(Conversation).where(Conversation.case_id == case.id))
            recent: list[dict[str, Any]] = []
            if conv is not None:
                msgs = list(
                    (
                        await db.scalars(
                            select(Message)
                            .where(Message.conversation_id == conv.id)
                            .order_by(Message.seq_num.desc())
                            .limit(5)
                        )
                    ).all()
                )
                recent = [
                    {"role": m.sender_type, "content": m.content[:400]}
                    for m in reversed(msgs)
                ]

            ticket_state = [
                {"id": str(t.id), "title": t.title, "status": t.status, "type": t.ticket_type}
                for t in tickets
            ]
            approval_state = [
                {
                    "id": str(a.id),
                    "action_type": a.action_type,
                    "status": a.status,
                    "required_role": a.required_role,
                }
                for a in approvals
            ]
            trigger = (
                "APPROVAL_PENDING"
                if any(a.status == "PENDING" for a in approvals)
                else "TICKET_STALLED"
            )
            decision = await self.agent.evaluate_followup(
                db,
                case=case,
                trigger_type=trigger,
                ticket_state=ticket_state,
                approval_state=approval_state,
                recent_messages=recent,
                trace_id=tid,
            )
            if decision.followup_needed and conv is not None:
                await case_service.append_message(
                    db,
                    conv,
                    sender_type="AGENT",
                    content=decision.channel_message,
                    agent_id="AGT-FOLLOWUP",
                    trace_id=tid,
                )
                nudges.append({"case_id": str(case.id), "message": decision.channel_message})

            stalled = [t for t in tickets if t.status in {"OPEN", "BLOCKED"}]
            if stalled and case.status not in {"RESOLVED_CLOSED", "ESCALATED"}:
                case.status = "FOLLOWUP_PENDING"
            task.status = "DONE"
            db.add(
                AuditEvent(
                    case_id=case.id,
                    action="followup.evaluated",
                    actor="AGT-FOLLOWUP",
                    payload_json=decision.model_dump(mode="json"),
                    trace_id=tid,
                )
            )
        await db.flush()
        return {"processed": len(pending), "nudges": nudges}
