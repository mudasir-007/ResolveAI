from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import Case, HumanFeedback, KnowledgeItem
from app.knowledge.reembed import verify_embedding_dimension
from app.knowledge.service import KnowledgeService
from app.llm.gateway import LLMGateway
from app.observability.tracing import finish_span, langsmith_span
from app.prompts.templates import render_prompt
from app.schemas.agents import KnowledgeDistillationOutput


class KnowledgeAgent:
    def __init__(
        self,
        llm: LLMGateway | None = None,
        knowledge: KnowledgeService | None = None,
    ) -> None:
        self.llm = llm or LLMGateway()
        self.knowledge = knowledge or KnowledgeService(self.llm)

    async def _distill_and_persist(
        self,
        db: AsyncSession,
        *,
        event_type: str,
        external_id: str,
        source_payload: dict[str, Any],
        default_authority: str,
        case_id: uuid.UUID | None = None,
        trace_id: uuid.UUID | None = None,
    ) -> KnowledgeItem:
        settings = get_settings()
        await verify_embedding_dimension(db, settings.embedding_dim)
        query_text = " ".join(str(v) for v in source_payload.values() if v)[:400]
        similar = await self.knowledge.hybrid_search(
            db, query_text, limit=5, include_outdated=True, trace_id=trace_id
        )

        async with langsmith_span(
            "agent.AGT-KNOWLEDGE",
            run_type="chain",
            inputs={"event_type": event_type, "external_id": external_id},
            tags=["agent:AGT-KNOWLEDGE", "prompt:PRM-KNOWLEDGE-001"],
            metadata={"case_id": str(case_id) if case_id else None},
        ) as span:
            sys_p, usr_p, tmpl = render_prompt(
                "PRM-KNOWLEDGE-001",
                event_type=event_type,
                source_payload_json=source_payload,
                existing_similar_items_json=similar,
            )
            distilled = await self.llm.generate_structured(
                KnowledgeDistillationOutput,
                usr_p,
                system_prompt=sys_p,
                tier=tmpl.tier,
                trace_id=trace_id,
                case_id=case_id,
                agent_id="AGT-KNOWLEDGE",
                prompt_id=tmpl.prompt_id,
                db=db,
            )

            authority = distilled.authority or default_authority
            if event_type == "FEEDBACK_SUBMITTED":
                authority = "HUMAN_CORRECTION"

            # Mark superseded predecessor docs as OUTDATED
            for sup_ext in distilled.supersedes_external_ids:
                old_item = await db.scalar(
                    select(KnowledgeItem).where(KnowledgeItem.external_id == sup_ext)
                )
                if old_item is not None and old_item.external_id != external_id:
                    old_item.status = "OUTDATED"
                    old_item.superseded_by_external_id = external_id

            # Flag conflicting items if review is required
            item_status = "ACTIVE"
            if distilled.conflicting_external_ids and distilled.requires_admin_review:
                item_status = "CONFLICTING"
                for conf_ext in distilled.conflicting_external_ids:
                    conf_item = await db.scalar(
                        select(KnowledgeItem).where(KnowledgeItem.external_id == conf_ext)
                    )
                    if conf_item is not None and conf_item.status == "ACTIVE":
                        conf_item.status = "CONFLICTING"

            emb_res = await self.llm.embed_with_meta(
                [f"{distilled.title}\n{distilled.body}"],
                trace_id=trace_id,
                case_id=case_id,
                db=db,
            )
            item = KnowledgeItem(
                external_id=external_id,
                title=distilled.title[:255],
                body=distilled.body,
                authority=authority,
                status=item_status,
                embedding=emb_res.embeddings[0],
                embedding_model=emb_res.model,
                embedding_dim=settings.embedding_dim,
            )
            db.add(item)
            finish_span(
                span,
                outputs={
                    "external_id": external_id,
                    "authority": authority,
                    "status": item_status,
                    "supersedes": distilled.supersedes_external_ids,
                    "conflicts": distilled.conflicting_external_ids,
                },
            )
            return item

    async def distill_feedback(
        self,
        db: AsyncSession,
        feedback: HumanFeedback,
        *,
        trace_id: uuid.UUID | None = None,
    ) -> KnowledgeItem:
        return await self._distill_and_persist(
            db,
            event_type="FEEDBACK_SUBMITTED",
            external_id=f"HUMAN-CORR-{feedback.id}",
            source_payload={
                "feedback_id": str(feedback.id),
                "target_type": feedback.target_type,
                "is_correct": feedback.is_correct,
                "correction_note": feedback.correction_note,
            },
            default_authority="HUMAN_CORRECTION",
            case_id=feedback.case_id,
            trace_id=trace_id,
        )

    async def distill_closed_case(
        self,
        db: AsyncSession,
        case: Case,
        *,
        resolution_notes: str = "",
        trace_id: uuid.UUID | None = None,
    ) -> KnowledgeItem:
        existing = await db.scalar(
            select(KnowledgeItem).where(KnowledgeItem.external_id == f"CASE-{case.case_key}")
        )
        if existing is not None:
            return existing
        default_auth = (
            "RESOLVED_BUG" if case.current_category == "BUG" else "HISTORICAL_PRD"
        )
        return await self._distill_and_persist(
            db,
            event_type="CASE_CLOSED",
            external_id=f"CASE-{case.case_key}",
            source_payload={
                "case_key": case.case_key,
                "title": case.title,
                "category": case.current_category,
                "description": case.description,
                "facts": case.extracted_facts_json,
                "resolution_notes": resolution_notes,
            },
            default_authority=default_auth,
            case_id=case.id,
            trace_id=trace_id,
        )
