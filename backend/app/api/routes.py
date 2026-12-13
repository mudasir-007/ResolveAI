import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.knowledge_agent import KnowledgeAgent
from app.agents.pm_agent import PMAgent
from app.api.deps import new_trace_id
from app.config import get_settings
from app.db.models import (
    ApprovalRequest,
    AuditEvent,
    Case,
    CaseClassification,
    Conversation,
    EvalResult,
    EvalRun,
    HumanFeedback,
    Message,
    PRD,
    PRDDecision,
    PRDVersion,
    Ticket,
    User,
)
from app.db.session import get_db
from app.integrations.git_adapter import LocalGitPRAdapter
from app.integrations.sandbox_adapter import CredCollectSandboxAdapter
from app.knowledge.reembed import verify_embedding_dimension
from app.llm.circuit_breaker import get_breaker
from app.llm.errors import (
    EmbeddingDimensionMismatchError,
    LLMAllProvidersFailedError,
    LLMConfigurationError,
)
from app.observability.tracing import record_langsmith_feedback
from app.orchestrator.engine import OrchestratorEngine
from app.orchestrator.sse_broker import sse_broker
from app.security.auth import create_access_token, get_current_user, hash_password, verify_password
from app.security.rbac import require_roles
from app.services import case_service
from app.services.prd_service import PRDService

router = APIRouter(prefix="/api/v1")
settings = get_settings()
engine = OrchestratorEngine()
prd_service = PRDService()
pm_agent = PMAgent()
knowledge_agent = KnowledgeAgent()


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterReporterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=6, max_length=128)
    full_name: str = Field(min_length=2, max_length=150)


class CreateCaseRequest(BaseModel):
    title: str | None = None
    description: str = Field(min_length=5, max_length=10000)
    channel: str = "web_ui"


class PostMessageRequest(BaseModel):
    content: str = Field(min_length=1, max_length=10000)


@router.get("/health")
async def health(db: AsyncSession = Depends(get_db)) -> dict:
    trace_id = new_trace_id()
    checks: dict[str, Any] = {}
    try:
        await db.execute(select(1))
        await verify_embedding_dimension(db, settings.embedding_dim)
        checks["database"] = {"status": "ok", "embedding_dim": settings.embedding_dim}
    except EmbeddingDimensionMismatchError as exc:
        checks["database"] = {"status": "error", "message": str(exc)}
    except Exception as exc:
        checks["database"] = {"status": "error", "message": str(exc)}
    sandbox = CredCollectSandboxAdapter()
    try:
        await sandbox.health()
        checks["sandbox"] = {"status": "ok"}
    except Exception as exc:
        checks["sandbox"] = {"status": "error", "message": str(exc)}
    providers = [p.strip().lower() for p in settings.llm_provider_order.split(",") if p.strip()]
    checks["llm_providers"] = {
        p: {
            "circuit_state": get_breaker(p).state,
            "configured": bool(
                (p == "groq" and settings.groq_api_key)
                or (p == "gemini" and settings.gemini_api_key)
                or (p == "openai" and settings.openai_api_key)
            ),
        }
        for p in providers
    }
    ok = checks["database"].get("status") == "ok" and checks["sandbox"].get("status") == "ok"
    return {
        "status": "ok" if ok else "degraded",
        "version": "0.1.0",
        "checks": checks,
        "trace_id": str(trace_id),
    }


@router.post("/auth/login")
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)) -> dict:
    normalized_email = body.email.strip().lower()
    user = await db.scalar(
        select(User).where(User.email == normalized_email, User.is_active.is_(True))
    )
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    token = create_access_token(str(user.id), {"role": user.role, "email": user.email})
    return {"access_token": token, "token_type": "bearer"}


@router.post("/auth/register", status_code=201)
async def register_reporter(body: RegisterReporterRequest, db: AsyncSession = Depends(get_db)) -> dict:
    """Allow self-service registration exclusively for REPORTER accounts."""
    normalized_email = body.email.strip().lower()
    if "@" not in normalized_email or "." not in normalized_email.split("@")[-1]:
        raise HTTPException(status_code=422, detail="Please enter a valid email address.")
    existing = await db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    new_user = User(
        email=normalized_email,
        full_name=body.full_name.strip(),
        password_hash=hash_password(body.password),
        role="REPORTER",
        is_active=True,
    )
    db.add(new_user)
    await db.flush()
    db.add(
        AuditEvent(
            trace_id=new_trace_id(),
            actor=f"USER:{new_user.id}",
            action="REPORTER_REGISTERED",
            payload_json={"email": normalized_email, "role": "REPORTER"},
        )
    )
    await db.commit()
    token = create_access_token(str(new_user.id), {"role": new_user.role, "email": new_user.email})
    return {"access_token": token, "token_type": "bearer"}


@router.get("/auth/me")
async def me(user: User = Depends(get_current_user)) -> dict:
    return {"id": str(user.id), "email": user.email, "role": user.role, "full_name": user.full_name}


@router.get("/cases")
async def list_cases(
    limit: int = Query(20, le=100),
    offset: int = 0,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    stmt = select(Case).order_by(Case.updated_at.desc()).offset(offset).limit(limit)
    if user.role == "REPORTER":
        stmt = stmt.where(Case.reporter_id == user.id)
    rows = (await db.scalars(stmt)).all()
    total = len(rows)
    return {
        "items": [
            {
                "case_id": str(c.id),
                "case_key": c.case_key,
                "title": c.title,
                "status": c.status,
                "current_category": c.current_category,
                "updated_at": c.updated_at.isoformat() if c.updated_at else None,
            }
            for c in rows
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.post("/cases", status_code=201)
async def create_case(
    body: CreateCaseRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    trace_id = new_trace_id()
    case, conv = await case_service.create_case_shell(db, user, body.title or "", body.description)
    await case_service.append_message(
        db, conv, sender_type="USER", content=body.description, user_id=user.id, trace_id=trace_id
    )
    try:
        result = await engine.handle_turn(db, case, conv, user, None, trace_id)
    except (LLMAllProvidersFailedError, LLMConfigurationError, EmbeddingDimensionMismatchError) as exc:
        await db.rollback()
        raise HTTPException(
            status_code=503,
            detail={"code": "AI_PROVIDER_UNAVAILABLE", "message": str(exc), "trace_id": str(trace_id)},
        ) from exc
    await db.commit()
    return {
        "case_id": str(case.id),
        "conversation_id": str(conv.id),
        "status": case.status,
        "current_category": case.current_category,
        "classification_confidence": case.classification_confidence,
        "initial_response": {
            "content": result.get("message", ""),
            "agent_id": result.get("agent_id", "AGT-INTAKE"),
        },
        "stream_url": f"/api/v1/cases/{case.id}/stream",
        "trace_id": str(trace_id),
    }


@router.get("/cases/{case_id}")
async def get_case(
    case_id: uuid.UUID, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    case = await db.get(Case, case_id)
    if case is None:
        raise HTTPException(404, "case not found")
    conv = await db.scalar(select(Conversation).where(Conversation.case_id == case_id))
    messages = []
    if conv:
        messages = (
            await db.scalars(
                select(Message).where(Message.conversation_id == conv.id).order_by(Message.seq_num)
            )
        ).all()
    classifications = (
        await db.scalars(
            select(CaseClassification).where(CaseClassification.case_id == case_id)
        )
    ).all()
    return {
        "case": {
            "id": str(case.id),
            "case_key": case.case_key,
            "status": case.status,
            "current_category": case.current_category,
            "description": case.description,
        },
        "messages": [
            {"content": m.content, "sender_type": m.sender_type, "agent_id": m.agent_id}
            for m in messages
        ],
        "classification_history": [
            {"category": c.category, "confidence": c.confidence, "rationale": c.rationale}
            for c in classifications
        ],
    }


@router.post("/cases/{case_id}/messages")
async def post_message(
    case_id: uuid.UUID,
    body: PostMessageRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    trace_id = new_trace_id()
    case = await db.get(Case, case_id)
    if case is None:
        raise HTTPException(404, "case not found")
    conv = await db.scalar(select(Conversation).where(Conversation.case_id == case_id))
    if conv is None:
        raise HTTPException(500, "conversation missing")
    try:
        result = await engine.handle_turn(db, case, conv, user, body.content, trace_id)
    except (LLMAllProvidersFailedError, LLMConfigurationError, EmbeddingDimensionMismatchError) as exc:
        await db.rollback()
        raise HTTPException(
            status_code=503,
            detail={"code": "AI_PROVIDER_UNAVAILABLE", "message": str(exc), "trace_id": str(trace_id)},
        ) from exc

    await db.commit()
    return {"case_id": str(case_id), "status": case.status, **result, "trace_id": str(trace_id)}


@router.get("/cases/{case_id}/stream")
async def stream_case(
    case_id: uuid.UUID, user: User = Depends(get_current_user)
) -> StreamingResponse:
    async def gen():
        async for chunk in sse_broker.stream(str(case_id)):
            yield chunk

    return StreamingResponse(gen(), media_type="text/event-stream")


@router.get("/approvals")
async def list_approvals(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    rows = (await db.scalars(select(ApprovalRequest).order_by(ApprovalRequest.id.desc()))).all()
    return {
        "items": [
            {
                "id": str(a.id),
                "case_id": str(a.case_id),
                "action_type": a.action_type,
                "status": a.status,
            }
            for a in rows
        ]
    }


class ApprovalDecision(BaseModel):
    decision: str
    comment: str = ""


@router.post("/approvals/{approval_id}/decide")
async def decide_approval(
    approval_id: uuid.UUID,
    body: ApprovalDecision,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    require_roles(user, {"ENGINEER", "PRODUCT_MANAGER", "ADMIN"})
    appr = await db.get(ApprovalRequest, approval_id)
    if appr is None:
        raise HTTPException(404, "not found")
    if appr.required_role and user.role not in {appr.required_role, "ADMIN"}:
        raise HTTPException(403, f"Role {user.role} cannot decide {appr.action_type}")
    if appr.status != "PENDING":
        raise HTTPException(409, "already decided")

    trace_id = new_trace_id()
    appr.status = "APPROVED" if body.decision.upper() == "APPROVED" else "REJECTED"
    case = await db.get(Case, appr.case_id)

    if case and appr.status == "APPROVED":
        if appr.action_type == "APPROVE_PRD":
            prd = await db.scalar(select(PRD).where(PRD.case_id == case.id))
            if prd is not None:
                prd.status = "APPROVED"
                ver = await db.scalar(
                    select(PRDVersion)
                    .where(PRDVersion.prd_id == prd.id)
                    .order_by(PRDVersion.version_number.desc())
                    .limit(1)
                )
                decs = (
                    await db.scalars(
                        select(PRDDecision).where(
                            PRDDecision.prd_id == prd.id, PRDDecision.status == "ACTIVE"
                        )
                    )
                ).all()
                breakdown = await pm_agent.decompose_tickets(
                    db,
                    case_id=case.id,
                    approved_prd=ver.content_json if ver else {"title": case.title},
                    active_decisions=[
                        {"decision_key": d.decision_key, "statement": d.statement} for d in decs
                    ],
                    trace_id=trace_id,
                )
                for t in breakdown.tickets:
                    db.add(
                        Ticket(
                            case_id=case.id,
                            title=t.title[:255],
                            status="OPEN",
                            ticket_type=t.ticket_type,
                        )
                    )
                case.status = "TICKET_CREATED"
        else:
            try:
                git = LocalGitPRAdapter()
                if git.diff_stat().strip():
                    git.commit(f"Fix {case.case_key}: approved sandbox patch")
            except Exception:
                pass
            case.status = "TICKET_CREATED"
            db.add(Ticket(case_id=case.id, title=f"PR created for {case.case_key}", status="OPEN"))
    elif case and appr.status == "REJECTED" and body.comment.strip():
        fb = HumanFeedback(
            case_id=case.id,
            target_type=appr.action_type,
            is_correct=False,
            correction_note=body.comment.strip(),
        )
        db.add(fb)
        await db.flush()
        await knowledge_agent.distill_feedback(db, fb, trace_id=trace_id)

    record_langsmith_feedback(
        run_id=(appr.context_json or {}).get("langsmith_run_id"),
        key=f"approval_{appr.action_type.lower()}",
        score=1.0 if appr.status == "APPROVED" else 0.0,
        comment=body.comment,
    )
    await db.commit()
    return {"approval_id": str(approval_id), "status": appr.status}


@router.get("/evals/runs")
async def list_eval_runs(
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)
) -> dict:
    rows = (await db.scalars(select(EvalRun).order_by(EvalRun.started_at.desc()).limit(50))).all()
    return {
        "items": [
            {
                "run_id": str(r.id),
                "suite_name": r.suite_name,
                "status": r.status,
                "summary": r.summary_json,
            }
            for r in rows
        ]
    }


@router.post("/evals/run", status_code=202)
async def run_evals(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> dict:
    require_roles(user, {"ADMIN", "ENGINEER"})
    import json
    import subprocess
    from pathlib import Path

    repo = Path(__file__).resolve().parents[3]
    proc = subprocess.run(
        ["python3", str(repo / "evals" / "run_evals.py"), "--suite", "mandatory_scenarios"],
        capture_output=True,
        text=True,
        cwd=str(repo),
    )
    summary = {"pass_rate": 0.0, "stdout": proc.stdout[-2000:]}
    if (repo / "evals" / "last_report.json").is_file():
        summary = json.loads((repo / "evals" / "last_report.json").read_text(encoding="utf-8"))
    run = EvalRun(
        suite_name="mandatory_scenarios",
        status="COMPLETED" if proc.returncode == 0 else "FAILED",
        summary_json=summary,
    )
    db.add(run)
    await db.flush()

    for row in summary.get("results", []):
        db.add(
            EvalResult(
                eval_run_id=run.id,
                case_key=row.get("id", "unknown"),
                passed=bool(row.get("passed")),
                score=float(row.get("score", 0)),
                details_json=row,
            )
        )
    await db.commit()
    return {"eval_run_id": str(run.id), "status": run.status, "summary": summary}
