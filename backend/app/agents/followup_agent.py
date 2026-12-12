from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Case
from app.llm.gateway import LLMGateway
from app.observability.tracing import finish_span, langsmith_span
from app.prompts.templates import render_prompt
from app.schemas.agents import FollowupDecisionOutput, ResolutionValidationOutput


class FollowupAgent:
    def __init__(self, llm: LLMGateway | None = None) -> None:
        self.llm = llm or LLMGateway()

    async def evaluate_followup(
        self,
        db: AsyncSession,
        *,
        case: Case,
        trigger_type: str,
        ticket_state: list[dict[str, Any]],
        approval_state: list[dict[str, Any]],
        recent_messages: list[dict[str, Any]],
        trace_id: uuid.UUID | None = None,
    ) -> FollowupDecisionOutput:
        async with langsmith_span(
            "agent.AGT-FOLLOWUP.nudge",
            run_type="chain",
            inputs={"case_key": case.case_key, "trigger_type": trigger_type},
            tags=["agent:AGT-FOLLOWUP", "prompt:PRM-FOLLOWUP-001"],
            metadata={"case_id": str(case.id)},
        ) as span:
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-FOLLOWUP-001",
                trigger_type=trigger_type,
                case_info_json={
                    "case_key": case.case_key,
                    "title": case.title,
                    "status": case.status,
                    "category": case.current_category,
                },
                ticket_state_json=ticket_state,
                approval_state_json=approval_state,
                recent_messages_json=recent_messages,
            )
            out = await self.llm.generate_structured(
                FollowupDecisionOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tmpl.tier,
                trace_id=trace_id,
                case_id=case.id,
                agent_id="AGT-FOLLOWUP",
                prompt_id=tmpl.prompt_id,
                db=db,
            )
            finish_span(span, outputs=out.model_dump(mode="json"))
            return out

    async def validate_resolution(
        self,
        db: AsyncSession,
        *,
        case: Case,
        is_resolved: bool,
        notes: str,
        delivered_ticket_notes: list[dict[str, Any]],
        verification_probe_result: dict[str, Any],
        trace_id: uuid.UUID | None = None,
    ) -> ResolutionValidationOutput:
        async with langsmith_span(
            "agent.AGT-FOLLOWUP.validate",
            run_type="chain",
            inputs={"case_key": case.case_key, "is_resolved": is_resolved},
            tags=["agent:AGT-FOLLOWUP", "prompt:PRM-FOLLOWUP-002"],
            metadata={"case_id": str(case.id)},
        ) as span:
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-FOLLOWUP-002",
                original_problem=case.description,
                delivered_ticket_notes=delivered_ticket_notes,
                verification_probe_result=verification_probe_result,
                is_resolved=str(is_resolved).lower(),
                requester_validation_reply=notes or ("Confirmed resolved" if is_resolved else "Issue persists"),
            )
            out = await self.llm.generate_structured(
                ResolutionValidationOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tmpl.tier,
                trace_id=trace_id,
                case_id=case.id,
                agent_id="AGT-FOLLOWUP",
                prompt_id=tmpl.prompt_id,
                db=db,
            )
            finish_span(span, outputs=out.model_dump(mode="json"))
            return out
