from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.llm.gateway import LLMGateway
from app.memory.manager import WorkingMemoryPacket
from app.observability.tracing import finish_span, langsmith_span
from app.prompts.templates import render_prompt
from app.schemas.agents import IntakeOutput


class IntakeAgent:
    def __init__(self, llm: LLMGateway) -> None:
        self.llm = llm

    async def run(
        self,
        description: str,
        prior_facts: dict,
        *,
        packet: WorkingMemoryPacket | None = None,
        kb_matches: list[dict] | None = None,
        latest_user_message: str | None = None,
        case_id: UUID | None = None,
        trace_id: UUID | None = None,
        db: AsyncSession | None = None,
    ) -> IntakeOutput:
        async with langsmith_span(
            "agent.AGT-INTAKE",
            run_type="chain",
            inputs={
                "description": description,
                "latest_user_message": latest_user_message,
                "prior_facts": prior_facts,
            },
            tags=["agent:AGT-INTAKE", "prompt:PRM-INTAKE-001"],
            metadata={"case_id": str(case_id) if case_id else None},
        ) as span:
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-INTAKE-001",
                rolling_summary=packet.rolling_summary if packet else "",
                known_facts_json=prior_facts or (packet.case_facts if packet else {}),
                questions_asked_json=packet.questions_asked if packet else [],
                knowledge_matches_json=kb_matches or [],
                recent_messages=packet.recent_turns if packet else [],
                latest_user_message=latest_user_message or description,
            )
            out = await self.llm.generate_structured(
                IntakeOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tmpl.tier,
                trace_id=trace_id,
                case_id=case_id,
                agent_id="AGT-INTAKE",
                prompt_id=tmpl.prompt_id,
                db=db,
            )
            out.needs_more_info = bool(
                out.needs_more_info or out.information_sufficiency_score < 0.75
            )
            finish_span(span, outputs=out.model_dump(mode="json"))
            return out
