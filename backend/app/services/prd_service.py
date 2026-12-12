import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import PRD, PRDConflict, PRDDecision, PRDVersion


class PRDService:
    async def get_or_create_prd(self, db: AsyncSession, case_id: uuid.UUID) -> PRD:
        prd = await db.scalar(select(PRD).where(PRD.case_id == case_id))
        if prd:
            return prd
        prd = PRD(case_id=case_id, status="DRAFT")
        db.add(prd)
        await db.flush()
        return prd

    async def add_version(
        self, db: AsyncSession, prd: PRD, content: dict[str, Any]
    ) -> PRDVersion:
        prd.version += 1
        ver = PRDVersion(prd_id=prd.id, version_number=prd.version, content_json=content)
        db.add(ver)
        await db.flush()
        return ver

    async def upsert_decision(
        self, db: AsyncSession, prd_id: uuid.UUID, key: str, statement: str
    ) -> PRDDecision | PRDConflict | None:
        existing = await db.scalar(
            select(PRDDecision).where(
                PRDDecision.prd_id == prd_id,
                PRDDecision.decision_key == key,
                PRDDecision.status == "ACTIVE",
            )
        )
        if existing and existing.statement != statement:
            conflict = PRDConflict(
                prd_id=prd_id,
                decision_key=key,
                stakeholder_a_statement=existing.statement,
                stakeholder_b_statement=statement,
            )
            db.add(conflict)
            return conflict
        if existing:
            return existing
        dec = PRDDecision(prd_id=prd_id, decision_key=key, statement=statement)
        db.add(dec)
        return dec

    async def resolve_conflict(
        self,
        db: AsyncSession,
        conflict_id,
        *,
        final_statement: str,
        strategy: str,
    ) -> PRDConflict | None:
        conflict = await db.get(PRDConflict, conflict_id)
        if conflict is None:
            return None
        conflict.resolution_status = strategy
        await self.upsert_decision(db, conflict.prd_id, conflict.decision_key, final_statement)
        return conflict