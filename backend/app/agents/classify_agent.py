from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.llm.gateway import LLMGateway
from app.observability.tracing import finish_span, langsmith_span
from app.prompts.templates import render_prompt
from app.schemas.agents import ClassifyOutput


class ClassifyAgent:
    def __init__(self, llm: LLMGateway) -> None:
        self.llm = llm

    async def run(
        self,
        description: str,
        facts: dict[str, Any],
        *,
        prior_classifications: list[dict[str, Any]] | None = None,
        new_evidence: list[dict[str, Any]] | dict[str, Any] | None = None,
        kb_matches: list[dict[str, Any]] | None = None,
        similar_cases: list[dict[str, Any]] | None = None,
        trigger_reason: str = "INITIAL",
        case_id: UUID | None = None,
        trace_id: UUID | None = None,
        db: AsyncSession | None = None,
    ) -> ClassifyOutput:
        async with langsmith_span(
            "agent.AGT-CLASSIFY",
            run_type="chain",
            inputs={
                "description": description,
                "trigger_reason": trigger_reason,
                "facts": facts,
                "kb_count": len(kb_matches or []),
            },
            tags=["agent:AGT-CLASSIFY", "prompt:PRM-CLASSIFY-001"],
            metadata={"case_id": str(case_id) if case_id else None},
        ) as span:
            tier = "REASONING" if trigger_reason == "INVESTIGATION_CONTRADICTION" else "FAST"
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-CLASSIFY-001",
                trigger_reason=trigger_reason,
                description=description,
                known_facts_json=facts,
                prior_classifications_json=prior_classifications or [],
                new_evidence_json=new_evidence or {},
                kb_matches_json=kb_matches or [],
                similar_cases_json=similar_cases or [],
            )
            out = await self.llm.generate_structured(
                ClassifyOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tier,
                trace_id=trace_id,
                case_id=case_id,
                agent_id="AGT-CLASSIFY",
                prompt_id=tmpl.prompt_id,
                db=db,
            )
            finish_span(span, outputs=out.model_dump(mode="json"))
            return out
