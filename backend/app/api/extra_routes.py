from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.knowledge_agent import KnowledgeAgent
from app.db.models import (
    AuditEvent,
    Case,
    CaseClassification,
    EvalResult,
    EvalRun,
    HumanFeedback,
    Investigation,
    KnowledgeItem,
    LLMUsageLog,
    PatchAttempt,
    PRD,
    PRDConflict,
    PRDDecision,
    PRDVersion,
    Ticket,
    User,
)
from app.db.session import SandboxROSession, get_db
from app.knowledge.service import KnowledgeService
from app.llm.errors import (
    EmbeddingDimensionMismatchError,
    LLMAllProvidersFailedError,
    LLMConfigurationError,
)
from app.observability.tracing import record_langsmith_feedback
from app.security.auth import get_current_user, hash_password
from app.security.rbac import require_roles
from app.services.followup_service import FollowupService
from app.services.prd_service import PRDService
from app.api.deps import new_trace_id

router = APIRouter(prefix="/api/v1")
knowledge = KnowledgeService()
prd_service = PRDService()
followup = FollowupService()
knowledge_agent = KnowledgeAgent()


class ReclassifyRequest(BaseModel):
    new_category: str
    reason: str
    record_as_feedback: bool = False


class ValidateResolutionRequest(BaseModel):
    is_resolved: bool
    feedback_notes: str = ""


class ResolveConflictRequest(BaseModel):
    resolution_strategy: str = "RESOLVED_COMPROMISE"
    final_decision_statement: str
    rationale: str = ""


class FeedbackRequest(BaseModel):
    case_id: uuid.UUID | None = None
    target_type: str
    is_correct: bool
    correction_note: str = ""
    langsmith_run_id: str | None = None


class TicketUpdate(BaseModel):
    status: str
    blocker_reason: str | None = None
    resolution_notes: str | None = None


class CreateStaffUserRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=6, max_length=128)
    role: str


@router.get("/users")
async def list_users(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict:
    require_roles(user, {"ADMIN"})
    rows = (await db.scalars(select(User).where(User.is_active.is_(True)))).all()
    return {
        "items": [
            {"id": str(u.id), "email": u.email, "full_name": u.full_name, "role": u.role}
            for u in rows
        ],
        "total": len(rows),
        "limit": 100,
        "offset": 0,
    }


@router.post("/users", status_code=201)
async def create_staff_user(
    body: CreateStaffUserRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Only the single ADMIN account can create PRODUCT_MANAGER or ENGINEER accounts."""
    require_roles(user, {"ADMIN"})
    normalized_role = body.role.strip().upper()
    if normalized_role == "ADMIN":
        raise HTTPException(
            status_code=403,
            detail="Only one Admin account is permitted. Admin can create PRODUCT_MANAGER or ENGINEER accounts only.",
        )
    if normalized_role not in {"PRODUCT_MANAGER", "ENGINEER"}:
        raise HTTPException(
            status_code=422,
            detail="Role must be PRODUCT_MANAGER or ENGINEER.",
        )
    normalized_email = body.email.strip().lower()
    if "@" not in normalized_email or "." not in normalized_email.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid email address.")
    existing = await db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="A user with this email already exists.")
    created = User(
        email=normalized_email,
        full_name=body.full_name.strip(),
        password_hash=hash_password(body.password),
        role=normalized_role,
        is_active=True,
    )
    db.add(created)
    await db.flush()
    db.add(
        AuditEvent(
            trace_id=new_trace_id(),
            actor=f"ADMIN:{user.id}",
            action="ADMIN_CREATED_USER",
            payload_json={"email": normalized_email, "role": normalized_role},
        )
    )
    await db.commit()
    return {
        "id": str(created.id),
        "email": created.email,
        "full_name": created.full_name,
        "role": created.role,
    }


@router.post("/cases/{case_id}/reclassify")
async def reclassify_case(
    case_id: uuid.UUID,
    body: ReclassifyRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    require_roles(user, {"PRODUCT_MANAGER", "ENGINEER", "ADMIN"})
    case = await db.get(Case, case_id)
    if case is None:
        raise HTTPException(404, "case not found")
    prev = case.current_category
    case.current_category = body.new_category
    db.add(
        CaseClassification(
            case_id=case_id,
            category=body.new_category,
            confidence=1.0,
            rationale=body.reason,
            source="HUMAN",
        )
    )
    if body.record_as_feedback and body.reason.strip():
        trace_id = new_trace_id()
        fb = HumanFeedback(
            case_id=case_id,
            target_type="CLASSIFICATION",
            is_correct=False,
            correction_note=f"Reclassified from {prev} to {body.new_category}: {body.reason}",
        )
        db.add(fb)
        await db.flush()
        await knowledge_agent.distill_feedback(db, fb, trace_id=trace_id)
    await db.commit()
    return {"case_id": str(case_id), "from": prev, "to": body.new_category}


@router.post("/cases/{case_id}/validate-resolution")
async def validate_resolution(
    case_id: uuid.UUID,
    body: ValidateResolutionRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    case = await db.get(Case, case_id)
    if case is None:
        raise HTTPException(404, "case not found")
    trace_id = new_trace_id()
    try:
        msg = await followup.validate_resolution(
            db, case, is_resolved=body.is_resolved, notes=body.feedback_notes, trace_id=trace_id
        )
    except (LLMAllProvidersFailedError, LLMConfigurationError, EmbeddingDimensionMismatchError) as exc:
        await db.rollback()
        raise HTTPException(503, detail={"code": "AI_PROVIDER_UNAVAILABLE", "message": str(exc)}) from exc
    await db.commit()
    return {"case_id": str(case_id), "status": case.status, "message": msg}


@router.get("/cases/{case_id}/prd")
async def get_case_prd(
    case_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    prd = await db.scalar(select(PRD).where(PRD.case_id == case_id))
    if prd is None:
        raise HTTPException(404, "prd not found")
    versions = (
        await db.scalars(
            select(PRDVersion).where(PRDVersion.prd_id == prd.id).order_by(PRDVersion.version_number)
        )
    ).all()
    decisions = (
        await db.scalars(select(PRDDecision).where(PRDDecision.prd_id == prd.id))
    ).all()
    conflicts = (
        await db.scalars(select(PRDConflict).where(PRDConflict.prd_id == prd.id))
    ).all()
    return {
        "prd_id": str(prd.id),
        "status": prd.status,
        "versions": [v.content_json for v in versions],
        "decisions": [
            {"key": d.decision_key, "statement": d.statement, "status": d.status} for d in decisions
        ],
        "conflicts": [
            {
                "id": str(c.id),
                "decision_key": c.decision_key,
                "status": c.resolution_status,
                "a": c.stakeholder_a_statement,
                "b": c.stakeholder_b_statement,
            }
            for c in conflicts
        ],
    }


@router.post("/prds/{prd_id}/conflicts/{conflict_id}/resolve")
async def resolve_prd_conflict(
    prd_id: uuid.UUID,
    conflict_id: uuid.UUID,
    body: ResolveConflictRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    require_roles(user, {"PRODUCT_MANAGER", "ADMIN"})
    prd = await db.get(PRD, prd_id)
    if prd is None:
        raise HTTPException(404, "prd not found")
    conflict = await prd_service.resolve_conflict(
        db,
        conflict_id,
        final_statement=body.final_decision_statement,
        strategy=body.resolution_strategy,
    )
    if conflict is None:
        raise HTTPException(404, "conflict not found")
    case = await db.scalar(select(Case).where(Case.id == prd.case_id))
    if case and case.status == "CONFLICT_RESOLUTION":
        case.status = "DRAFTING_PRD"
    await db.commit()
    return {"conflict_id": str(conflict_id), "status": conflict.resolution_status}


@router.get("/cases/{case_id}/investigations")
async def list_investigations(
    case_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    invs = (await db.scalars(select(Investigation).where(Investigation.case_id == case_id))).all()
    out = []
    for inv in invs:
        patches = (
            await db.scalars(
                select(PatchAttempt).where(PatchAttempt.investigation_id == inv.id)
            )
        ).all()
        out.append(
            {
                "id": str(inv.id),
                "status": inv.status,
                "summary": inv.summary,
                "root_cause": inv.root_cause,
                "patch_attempts": [
                    {"attempt": p.attempt_number, "status": p.status, "exit_code": p.test_exit_code}
                    for p in patches
                ],
            }
        )
    return {"items": out}


@router.get("/tickets")
async def list_tickets(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    rows = (await db.scalars(select(Ticket).order_by(Ticket.id.desc()).limit(100))).all()
    return {
        "items": [
            {
                "id": str(t.id),
                "case_id": str(t.case_id),
                "title": t.title,
                "status": t.status,
                "type": t.ticket_type,
            }
            for t in rows
        ],
        "total": len(rows),
        "limit": 100,
        "offset": 0,
    }


@router.patch("/tickets/{ticket_id}")
async def update_ticket(
    ticket_id: uuid.UUID,
    body: TicketUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    require_roles(user, {"ENGINEER", "PRODUCT_MANAGER", "ADMIN"})
    ticket = await db.get(Ticket, ticket_id)
    if ticket is None:
        raise HTTPException(404, "not found")
    ticket.status = body.status
    case = await db.get(Case, ticket.case_id)
    if body.status == "DELIVERED" and case:
        case.status = "VALIDATING_RESOLUTION"
    await db.commit()
    return {"id": str(ticket_id), "status": ticket.status}


@router.post("/followups/run-cycle")
async def run_followup_cycle(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    require_roles(user, {"ADMIN", "PRODUCT_MANAGER", "ENGINEER"})
    trace_id = new_trace_id()
    try:
        result = await followup.run_cycle(db, trace_id=trace_id)
    except (LLMAllProvidersFailedError, LLMConfigurationError) as exc:
        await db.rollback()
        raise HTTPException(503, detail={"code": "AI_PROVIDER_UNAVAILABLE", "message": str(exc)}) from exc
    await db.commit()
    return result


@router.get("/knowledge")
async def search_knowledge(
    q: str = Query(""),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    trace_id = new_trace_id()
    try:
        matches = await knowledge.hybrid_search(db, q, trace_id=trace_id)
    except (LLMAllProvidersFailedError, LLMConfigurationError, EmbeddingDimensionMismatchError) as exc:
        raise HTTPException(503, detail={"code": "AI_PROVIDER_UNAVAILABLE", "message": str(exc)}) from exc
    return {"items": matches, "total": len(matches)}


@router.patch("/knowledge/{item_id}/status")
async def patch_knowledge_status(
    item_id: uuid.UUID,
    body: dict[str, str],
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    require_roles(user, {"ADMIN", "PRODUCT_MANAGER", "ENGINEER"})
    item = await db.get(KnowledgeItem, item_id)
    if item is None:
        raise HTTPException(404, "not found")
    item.status = body.get("status", item.status)
    await db.commit()
    return {"id": str(item_id), "status": item.status}


@router.post("/knowledge")
async def ingest_knowledge(
    body: dict[str, Any],
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    require_roles(user, {"PRODUCT_MANAGER", "ENGINEER", "ADMIN"})
    trace_id = new_trace_id()
    try:
        item = await knowledge.ingest_item(
            db,
            external_id=body.get("external_id", f"DOC-{uuid.uuid4().hex[:8]}"),
            title=body["title"],
            body=body["body"],
            authority=body.get("authority", "DOCUMENTATION"),
            status=body.get("status", "ACTIVE"),
            trace_id=trace_id,
        )
    except (LLMAllProvidersFailedError, LLMConfigurationError, EmbeddingDimensionMismatchError) as exc:
        await db.rollback()
        raise HTTPException(503, detail={"code": "AI_PROVIDER_UNAVAILABLE", "message": str(exc)}) from exc
    await db.commit()
    return {"id": str(item.id), "embedding_dim": item.embedding_dim, "embedding_model": item.embedding_model}


@router.post("/feedback")
async def post_feedback(
    body: FeedbackRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    trace_id = new_trace_id()
    fb = HumanFeedback(
        case_id=body.case_id,
        target_type=body.target_type,
        is_correct=body.is_correct,
        correction_note=body.correction_note,
    )
    db.add(fb)
    await db.flush()
    try:
        item = await knowledge_agent.distill_feedback(db, fb, trace_id=trace_id)
    except (LLMAllProvidersFailedError, LLMConfigurationError, EmbeddingDimensionMismatchError) as exc:
        await db.rollback()
        raise HTTPException(503, detail={"code": "AI_PROVIDER_UNAVAILABLE", "message": str(exc)}) from exc
    if body.langsmith_run_id:
        record_langsmith_feedback(
            run_id=body.langsmith_run_id,
            key=f"feedback_{body.target_type.lower()}",
            score=1.0 if body.is_correct else 0.0,
            comment=body.correction_note,
        )
    await db.commit()
    return {"feedback_id": str(fb.id), "knowledge_id": str(item.id)}


@router.get("/audit-events")
async def audit_events(
    case_id: uuid.UUID | None = None,
    limit: int = 50,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    require_roles(user, {"ENGINEER", "PRODUCT_MANAGER", "ADMIN"})
    stmt = select(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(limit)
    if case_id:
        stmt = stmt.where(AuditEvent.case_id == case_id)
    rows = (await db.scalars(stmt)).all()
    return {
        "items": [
            {
                "action": r.action,
                "actor": r.actor,
                "trace_id": str(r.trace_id),
                "payload": r.payload_json,
            }
            for r in rows
        ]
    }


@router.get("/metrics/summary")
async def metrics_summary(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    require_roles(user, {"ADMIN", "PRODUCT_MANAGER", "ENGINEER"})
    case_count = await db.scalar(select(func.count()).select_from(Case))
    usage_row = (
        await db.execute(
            select(
                func.count(LLMUsageLog.id),
                func.coalesce(func.sum(LLMUsageLog.tokens_in), 0),
                func.coalesce(func.sum(LLMUsageLog.tokens_out), 0),
                func.coalesce(func.sum(LLMUsageLog.cost_usd), 0),
            )
        )
    ).one()
    return {
        "cases_total": case_count or 0,
        "llm_calls_total": int(usage_row[0] or 0),
        "tokens_in_total": int(usage_row[1] or 0),
        "tokens_out_total": int(usage_row[2] or 0),
        "cost_usd_total": float(usage_row[3] or 0),
        "note": "see /metrics for Prometheus series",
    }


@router.get("/evals/runs/{run_id}")
async def get_eval_run(
    run_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    run = await db.get(EvalRun, run_id)
    if run is None:
        raise HTTPException(404, "not found")
    results = (
        await db.scalars(select(EvalResult).where(EvalResult.eval_run_id == run_id))
    ).all()
    return {
        "run_id": str(run.id),
        "suite_name": run.suite_name,
        "status": run.status,
        "summary": run.summary_json,
        "results": [
            {"case_key": r.case_key, "passed": r.passed, "score": r.score, "details": r.details_json}
            for r in results
        ],
    }