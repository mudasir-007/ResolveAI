from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.agents.bug_agent import BugAgent
from app.agents.classify_agent import ClassifyAgent
from app.agents.intake_agent import IntakeAgent
from app.agents.pm_agent import PMAgent
from app.config import get_settings
from app.db.models import (
    ApprovalRequest,
    AuditEvent,
    Case,
    CaseClassification,
    Conversation,
    Investigation,
    LLMUsageLog,
    PRD,
    PRDConflict,
    PRDDecision,
    PRDVersion,
    PatchAttempt,
    Ticket,
    User,
    WorkflowCheckpoint,
)
from app.db.session import SandboxROSession
from app.knowledge.service import KnowledgeService
from app.llm.gateway import LLMGateway
from app.memory.manager import ContextMemoryManager
from app.observability.tracing import finish_span, langsmith_span
from app.orchestrator.sse_broker import sse_broker
from app.services import case_service
from app.services.prd_service import PRDService
from app.tools.runtime import ToolRuntime

settings = get_settings()
logger = structlog.get_logger(__name__)


class OrchestratorEngine:
    def __init__(self) -> None:
        self.llm = LLMGateway()
        self.knowledge = KnowledgeService(self.llm)
        self.tools = ToolRuntime(self.knowledge)
        self.intake = IntakeAgent(self.llm)
        self.classify = ClassifyAgent(self.llm)
        self.bug = BugAgent(self.llm, self.tools, self.knowledge)
        self.pm = PMAgent(self.llm, self.tools, self.knowledge)
        self.prd_service = PRDService()
        self.memory = ContextMemoryManager(self.llm)

    async def _audit(
        self, db: AsyncSession, case_id: uuid.UUID, action: str, trace_id: uuid.UUID, payload: dict
    ) -> None:
        db.add(
            AuditEvent(
                case_id=case_id,
                action=action,
                actor="orchestrator",
                payload_json=payload,
                trace_id=trace_id,
            )
        )

    async def _checkpoint(
        self,
        db: AsyncSession,
        case_id: uuid.UUID,
        step_name: str,
        state: dict[str, Any],
    ) -> None:
        db.add(WorkflowCheckpoint(case_id=case_id, step_name=step_name, state_json=state))

    async def _sync_case_usage_totals(self, db: AsyncSession, case: Case) -> None:
        await db.flush()
        row = (
            await db.execute(
                select(
                    func.coalesce(func.sum(LLMUsageLog.tokens_in + LLMUsageLog.tokens_out), 0),
                    func.coalesce(func.sum(LLMUsageLog.cost_usd), 0),
                ).where(LLMUsageLog.case_id == case.id)
            )
        ).one()
        case.token_budget_used = int(row[0] or 0)
        case.cost_usd_total = float(Decimal(str(row[1] or 0)))

    async def commit_case_update(
        self, db: AsyncSession, case: Case, expected_version: int, **fields: Any
    ) -> None:
        for k, v in fields.items():
            setattr(case, k, v)
        case.version = expected_version + 1
        await db.flush()

    async def _handle_prd_turn(
        self,
        db: AsyncSession,
        case: Case,
        conv: Conversation,
        user: User,
        user_message: str | None,
        packet,
        kb_hits: list[dict[str, Any]],
        trace_id: uuid.UUID,
    ) -> dict[str, Any]:
        prd = await self.prd_service.get_or_create_prd(db, case.id)
        latest_ver = await db.scalar(
            select(PRDVersion)
            .where(PRDVersion.prd_id == prd.id)
            .order_by(PRDVersion.version_number.desc())
            .limit(1)
        )
        current_prd_json = latest_ver.content_json if latest_ver else None

        # Multi-stakeholder conflict check when an active PRD or decisions already exist
        if user_message and (current_prd_json is not None or packet.active_prd_decisions):
            conflict_check = await self.pm.check_conflicts(
                db,
                case_id=case.id,
                new_message=user_message,
                speaker_role=user.role,
                active_decisions=packet.active_prd_decisions,
                current_prd=current_prd_json,
                recent_messages=packet.recent_turns,
                trace_id=trace_id,
            )
            if conflict_check.has_conflict and conflict_check.conflicts:
                created_conflicts: list[dict[str, Any]] = []
                for item in conflict_check.conflicts:
                    conflict_row = PRDConflict(
                        prd_id=prd.id,
                        decision_key=item.decision_key,
                        stakeholder_a_statement=item.existing_statement,
                        stakeholder_b_statement=item.conflicting_statement,
                    )
                    db.add(conflict_row)
                    await db.flush()
                    created_conflicts.append(
                        {
                            "conflict_id": str(conflict_row.id),
                            "decision_key": item.decision_key,
                            "existing": item.existing_statement,
                            "conflicting": item.conflicting_statement,
                        }
                    )
                    await sse_broker.publish(
                        str(case.id),
                        "conflict.detected",
                        {"decision_key": item.decision_key, "conflict_id": str(conflict_row.id)},
                    )
                case.status = "CONFLICT_RESOLUTION"
                msg = conflict_check.mediation_summary or (
                    "Stakeholder conflict detected against agreed PRD decisions. "
                    "Please resolve via conflict mediation before updating the PRD."
                )
                await case_service.append_message(
                    db, conv, sender_type="AGENT", content=msg, agent_id="AGT-PM", trace_id=trace_id
                )
                await self._audit(
                    db, case.id, "prd.conflict_detected", trace_id, {"conflicts": created_conflicts}
                )
                await self._checkpoint(
                    db, case.id, "pm_conflict", {"conflicts": created_conflicts}
                )
                await sse_broker.publish(str(case.id), "turn.completed", {"case_status": case.status})
                return {
                    "status": case.status,
                    "message": msg,
                    "agent_id": "AGT-PM",
                    "conflict_id": created_conflicts[0]["conflict_id"],
                    "conflicts": created_conflicts,
                }

            for new_dec in conflict_check.new_decisions:
                outcome = await self.prd_service.upsert_decision(
                    db, prd.id, new_dec.decision_key, new_dec.statement
                )
                if isinstance(outcome, PRDConflict):
                    await db.flush()
                    case.status = "CONFLICT_RESOLUTION"
                    await sse_broker.publish(
                        str(case.id),
                        "conflict.detected",
                        {"decision_key": new_dec.decision_key, "conflict_id": str(outcome.id)},
                    )
                    msg = (
                        f"Conflict detected on agreed decision `{new_dec.decision_key}`: "
                        "existing decision preserved pending PM resolution."
                    )
                    await case_service.append_message(
                        db, conv, sender_type="AGENT", content=msg, agent_id="AGT-PM", trace_id=trace_id
                    )
                    await sse_broker.publish(str(case.id), "turn.completed", {"case_status": case.status})
                    return {
                        "status": case.status,
                        "message": msg,
                        "agent_id": "AGT-PM",
                        "conflict_id": str(outcome.id),
                    }

        # Run PM discovery when initial feature/enhancement request lacks concrete metrics/scope
        if current_prd_json is None and user_message is None:
            discovery = await self.pm.run_discovery(
                db, case, packet=packet, kb_hits=kb_hits, trace_id=trace_id
            )
            if discovery.needs_discovery:
                case.status = "WAITING_USER_INPUT"
                msg = discovery.user_reply_markdown or discovery.challenge
                await case_service.append_message(
                    db, conv, sender_type="AGENT", content=msg, agent_id="AGT-PM", trace_id=trace_id
                )
                await self._audit(
                    db, case.id, "pm.discovery", trace_id, discovery.model_dump(mode="json")
                )
                await self._checkpoint(db, case.id, "pm_discovery", {"questions": discovery.questions})
                await sse_broker.publish(str(case.id), "turn.completed", {"case_status": case.status})
                return {
                    "status": case.status,
                    "message": msg,
                    "agent_id": "AGT-PM",
                    "discovery": discovery.model_dump(mode="json"),
                }

        # Refresh active decisions before drafting/evolving PRD
        dec_rows = (
            await db.scalars(
                select(PRDDecision).where(
                    PRDDecision.prd_id == prd.id, PRDDecision.status == "ACTIVE"
                )
            )
        ).all()
        active_decisions = [
            {"decision_key": d.decision_key, "statement": d.statement} for d in dec_rows
        ]
        draft = await self.pm.draft_prd(
            db,
            case,
            packet=packet,
            current_prd=current_prd_json,
            active_decisions=active_decisions,
            kb_hits=kb_hits,
            trace_id=trace_id,
        )
        ver = await self.prd_service.add_version(db, prd, draft)

        conflict_found: PRDConflict | None = None
        for d in draft.get("decisions", []):
            key = str(d.get("decision_key", "")).strip()
            stmt_text = str(d.get("statement", "")).strip()
            if not key or not stmt_text:
                continue
            outcome = await self.prd_service.upsert_decision(db, prd.id, key, stmt_text)
            if isinstance(outcome, PRDConflict):
                await db.flush()
                conflict_found = outcome
                case.status = "CONFLICT_RESOLUTION"
                await sse_broker.publish(
                    str(case.id),
                    "conflict.detected",
                    {"decision_key": key, "conflict_id": str(outcome.id)},
                )

        if conflict_found is not None:
            msg = (
                f"PRD v{ver.version_number} surfaced a conflict on decision "
                f"`{conflict_found.decision_key}` pending PM resolution."
            )
            await case_service.append_message(
                db, conv, sender_type="AGENT", content=msg, agent_id="AGT-PM", trace_id=trace_id
            )
            await sse_broker.publish(str(case.id), "turn.completed", {"case_status": case.status})
            return {
                "status": case.status,
                "message": msg,
                "agent_id": "AGT-PM",
                "conflict_id": str(conflict_found.id),
                "prd": draft,
            }

        case.status = "DRAFTING_PRD"
        existing_appr = await db.scalar(
            select(ApprovalRequest).where(
                ApprovalRequest.case_id == case.id,
                ApprovalRequest.action_type == "APPROVE_PRD",
                ApprovalRequest.status == "PENDING",
            )
        )
        if existing_appr is None:
            appr = ApprovalRequest(
                case_id=case.id,
                action_type="APPROVE_PRD",
                required_role="PRODUCT_MANAGER",
                context_json={"prd_id": str(prd.id), "version": ver.version_number},
            )
            db.add(appr)
            await db.flush()
            await sse_broker.publish(
                str(case.id),
                "approval.requested",
                {"approval_id": str(appr.id), "action_type": "APPROVE_PRD"},
            )

        msg = f"Draft PRD v{ver.version_number} generated ({draft.get('title', 'PRD')}) with versioned decisions."
        await case_service.append_message(
            db, conv, sender_type="AGENT", content=msg, agent_id="AGT-PM", trace_id=trace_id
        )
        await self._checkpoint(
            db, case.id, "pm_draft", {"prd_id": str(prd.id), "version": ver.version_number}
        )
        await sse_broker.publish(str(case.id), "turn.completed", {"case_status": case.status})
        return {"status": case.status, "message": msg, "agent_id": "AGT-PM", "prd": draft}

    async def handle_turn(
        self,
        db: AsyncSession,
        case: Case,
        conv: Conversation,
        user: User,
        user_message: str | None,
        trace_id: uuid.UUID,
    ) -> dict[str, Any]:
        expected_version = case.version
        async with langsmith_span(
            "resolveai.case_turn",
            run_type="chain",
            inputs={
                "case_key": case.case_key,
                "case_status": case.status,
                "category": case.current_category,
                "user_role": user.role,
                "user_message": user_message or case.description,
            },
            tags=[f"env:{settings.app_env}", f"role:{user.role}", f"category:{case.current_category}"],
            metadata={"case_id": str(case.id), "trace_id": str(trace_id)},
        ) as root_span:
            if user_message:
                await case_service.append_message(
                    db,
                    conv,
                    sender_type="USER",
                    content=user_message,
                    user_id=user.id,
                    trace_id=trace_id,
                )

            if float(case.cost_usd_total or 0) >= settings.max_case_cost_usd:
                case.status = "ESCALATED"
                msg = "Case LLM cost budget reached; escalating to human operator."
                await case_service.append_message(
                    db, conv, sender_type="SYSTEM", content=msg, trace_id=trace_id
                )
                await self._audit(
                    db,
                    case.id,
                    "budget.exceeded",
                    trace_id,
                    {"cost_usd_total": float(case.cost_usd_total or 0)},
                )
                finish_span(root_span, outputs={"status": case.status, "message": msg})
                return {"status": case.status, "message": msg, "agent_id": "SYSTEM"}

            await self.memory.maybe_compact(db, case, conv, trace_id=trace_id)
            packet = await self.memory.build_packet(db, case, conv.id)
            query_text = f"{case.description} {user_message or ''}".strip()
            kb_hits = await self.knowledge.hybrid_search(
                db, query_text, limit=5, trace_id=trace_id
            )

            # Active PRD / multi-stakeholder conversation continuation
            if case.current_category in {"NEW_FEATURE", "ENHANCEMENT"} and case.status in {
                "DRAFTING_PRD",
                "CONFLICT_RESOLUTION",
                "WAITING_USER_INPUT",
            }:
                await sse_broker.publish(str(case.id), "agent.started", {"agent_id": "AGT-PM"})
                res = await self._handle_prd_turn(
                    db, case, conv, user, user_message, packet, kb_hits, trace_id
                )
                await self._sync_case_usage_totals(db, case)
                await self.commit_case_update(db, case, expected_version)
                finish_span(root_span, outputs=res)
                return res

            # Step 1: Intake (AGT-INTAKE)
            if case.current_category == "UNCLASSIFIED" and case.status in {
                "GATHERING_CONTEXT",
                "NEW",
                "WAITING_USER_INPUT",
            }:
                await sse_broker.publish(str(case.id), "agent.started", {"agent_id": "AGT-INTAKE"})
                intake = await self.intake.run(
                    case.description,
                    case.extracted_facts_json or {},
                    packet=packet,
                    kb_matches=kb_hits,
                    latest_user_message=user_message or case.description,
                    case_id=case.id,
                    trace_id=trace_id,
                    db=db,
                )
                merged_facts = dict(case.extracted_facts_json or {})
                merged_facts.update(intake.extracted_facts or {})
                case.extracted_facts_json = merged_facts

                asked = list(case.questions_asked_json or [])
                for q in intake.questions_asked:
                    if q and q not in asked:
                        asked.append(q)
                case.questions_asked_json = asked
                case.information_sufficiency_score = max(
                    float(case.information_sufficiency_score or 0.0),
                    float(intake.information_sufficiency_score or 0.0),
                )
                await self._checkpoint(
                    db,
                    case.id,
                    "intake",
                    {
                        "sufficiency": case.information_sufficiency_score,
                        "needs_more_info": intake.needs_more_info,
                    },
                )

                if intake.needs_more_info:
                    case.status = "WAITING_USER_INPUT"
                    await case_service.append_message(
                        db,
                        conv,
                        sender_type="AGENT",
                        content=intake.assistant_message,
                        agent_id="AGT-INTAKE",
                        trace_id=trace_id,
                    )
                    await self._audit(
                        db,
                        case.id,
                        "intake.questions",
                        trace_id,
                        {"questions": intake.questions_asked},
                    )
                    await self._sync_case_usage_totals(db, case)
                    await self.commit_case_update(db, case, expected_version)
                    await sse_broker.publish(
                        str(case.id), "turn.completed", {"case_status": case.status}
                    )
                    res = {
                        "status": case.status,
                        "message": intake.assistant_message,
                        "agent_id": "AGT-INTAKE",
                    }
                    finish_span(root_span, outputs=res)
                    return res

            # Step 2: Classification (AGT-CLASSIFY)
            await sse_broker.publish(str(case.id), "agent.started", {"agent_id": "AGT-CLASSIFY"})
            prior_rows = list(
                (
                    await db.scalars(
                        select(CaseClassification).where(CaseClassification.case_id == case.id)
                    )
                ).all()
            )
            prior_history = [
                {
                    "category": c.category,
                    "confidence": c.confidence,
                    "rationale": c.rationale,
                    "source": c.source,
                }
                for c in prior_rows
            ]
            similar_cases = await self.knowledge.find_similar_cases(
                db, query_text, exclude_case_id=case.id, limit=5
            )
            repo_preview = await self.tools.execute(
                "AGT-CLASSIFY", "repo_search", {"pattern": ""}, db=db
            )

            prev_cat = case.current_category
            clf = await self.classify.run(
                query_text,
                case.extracted_facts_json or {},
                prior_classifications=prior_history,
                new_evidence=repo_preview.payload,
                kb_matches=kb_hits,
                similar_cases=similar_cases,
                trigger_reason="NEW_USER_INFO" if user_message else "INITIAL",
                case_id=case.id,
                trace_id=trace_id,
                db=db,
            )
            case.current_category = clf.category
            case.classification_confidence = clf.confidence
            db.add(
                CaseClassification(
                    case_id=case.id,
                    category=clf.category,
                    confidence=clf.confidence,
                    rationale=clf.rationale,
                    source="AGT-CLASSIFY",
                )
            )
            await sse_broker.publish(
                str(case.id),
                "classification.updated",
                {"from": prev_cat, "to": clf.category, "reason": clf.rationale},
            )
            await self._checkpoint(
                db,
                case.id,
                "classify",
                {"category": clf.category, "confidence": clf.confidence},
            )

            # Step 3: Route dynamically based on AI classification
            if clf.category == "DUPLICATE":
                case.status = "REJECTED_OR_DUPLICATE"
                msg = clf.user_explanation_markdown or (
                    f"Classified as DUPLICATE ({clf.duplicate_of_case_id or 'existing case'}): {clf.rationale}"
                )
                await case_service.append_message(
                    db, conv, sender_type="AGENT", content=msg, agent_id="AGT-CLASSIFY", trace_id=trace_id
                )
                await self._sync_case_usage_totals(db, case)
                await self.commit_case_update(db, case, expected_version)
                await sse_broker.publish(str(case.id), "turn.completed", {"case_status": case.status})
                res = {"status": case.status, "message": msg, "agent_id": "AGT-CLASSIFY"}
                finish_span(root_span, outputs=res)
                return res

            if clf.category == "CONFIG_OR_OPERATIONAL":
                case.status = "REJECTED_OR_DUPLICATE"
                msg = clf.user_explanation_markdown or clf.rationale
                await case_service.append_message(
                    db, conv, sender_type="AGENT", content=msg, agent_id="AGT-CLASSIFY", trace_id=trace_id
                )
                await self._audit(
                    db,
                    case.id,
                    "case.policy_or_config",
                    trace_id,
                    {"sub_type": clf.sub_type, "evidence": [e.model_dump() for e in clf.evidence_refs]},
                )
                await self._sync_case_usage_totals(db, case)
                await self.commit_case_update(db, case, expected_version)
                await sse_broker.publish(str(case.id), "turn.completed", {"case_status": case.status})
                res = {
                    "status": case.status,
                    "message": msg,
                    "agent_id": "AGT-CLASSIFY",
                    "reclassified": clf.is_reclassification,
                }
                finish_span(root_span, outputs=res)
                return res

            if clf.category == "BUG":
                inv = Investigation(
                    case_id=case.id, status="INVESTIGATING", summary="Autonomous investigation started"
                )
                db.add(inv)
                await db.flush()
                await sse_broker.publish(str(case.id), "agent.started", {"agent_id": "AGT-BUG"})

                sandbox_db = None
                try:
                    async with SandboxROSession() as s_db:
                        await s_db.execute(select(1))
                        sandbox_db = s_db
                        result = await self.bug.investigate(
                            db,
                            case,
                            packet=packet,
                            kb_hits=kb_hits,
                            sandbox_session=sandbox_db,
                            trace_id=trace_id,
                        )
                except Exception as exc:
                    if sandbox_db is not None:
                        raise
                    logger.warning("orchestrator.sandbox_ro_unavailable", error=str(exc))
                    result = await self.bug.investigate(
                        db,
                        case,
                        packet=packet,
                        kb_hits=kb_hits,
                        sandbox_session=None,
                        trace_id=trace_id,
                    )

                if result.get("status") == "RECLASSIFY":
                    inv.status = "RECLASSIFIED"
                    inv.root_cause = result.get("root_cause")
                    inv.summary = str(result.get("reclassification_trigger", ""))[:2000]

                    re_clf = await self.classify.run(
                        query_text,
                        case.extracted_facts_json or {},
                        prior_classifications=[
                            *prior_history,
                            {
                                "category": clf.category,
                                "confidence": clf.confidence,
                                "rationale": clf.rationale,
                                "source": "AGT-CLASSIFY",
                            },
                        ],
                        new_evidence=result,
                        kb_matches=kb_hits,
                        similar_cases=similar_cases,
                        trigger_reason="INVESTIGATION_CONTRADICTION",
                        case_id=case.id,
                        trace_id=trace_id,
                        db=db,
                    )
                    prev = case.current_category
                    case.current_category = re_clf.category
                    case.classification_confidence = re_clf.confidence
                    db.add(
                        CaseClassification(
                            case_id=case.id,
                            category=re_clf.category,
                            confidence=re_clf.confidence,
                            rationale=re_clf.rationale,
                            source="AGT-BUG",
                        )
                    )
                    await sse_broker.publish(
                        str(case.id),
                        "classification.updated",
                        {"from": prev, "to": re_clf.category, "reason": re_clf.rationale},
                    )
                    if re_clf.category == "CONFIG_OR_OPERATIONAL":
                        case.status = "REJECTED_OR_DUPLICATE"
                        msg = re_clf.user_explanation_markdown or re_clf.rationale
                        await case_service.append_message(
                            db, conv, sender_type="AGENT", content=msg, agent_id="AGT-BUG", trace_id=trace_id
                        )
                        await self._sync_case_usage_totals(db, case)
                        await self.commit_case_update(db, case, expected_version)
                        await sse_broker.publish(
                            str(case.id), "turn.completed", {"case_status": case.status}
                        )
                        res = {
                            "status": case.status,
                            "message": msg,
                            "agent_id": "AGT-BUG",
                            "reclassified": True,
                        }
                        finish_span(root_span, outputs=res)
                        return res

                for att in result.get("attempts", []):
                    db.add(
                        PatchAttempt(
                            investigation_id=inv.id,
                            attempt_number=int(att["attempt"]),
                            status="PASSED" if att.get("exit_code") == 0 else "ROLLED_BACK",
                            diff_summary=str(att.get("diff_summary", ""))[:2000],
                            test_exit_code=att.get("exit_code"),
                        )
                    )

                inv.root_cause = result.get("root_cause") or inv.root_cause
                inv.summary = str(result.get("evidence", result.get("status", "")))[:2000]
                inv.status = result.get("status", "COMPLETED")

                if result.get("status") == "TESTS_PASSED":
                    case.status = "WAITING_APPROVAL"
                    appr = ApprovalRequest(
                        case_id=case.id,
                        action_type="CREATE_PR",
                        required_role="ENGINEER",
                        context_json=result,
                    )
                    db.add(appr)
                    await db.flush()
                    await sse_broker.publish(
                        str(case.id),
                        "approval.requested",
                        {"approval_id": str(appr.id), "action_type": "CREATE_PR"},
                    )
                    msg = (
                        f"Root cause identified ({inv.root_cause}) and sandbox tests pass. "
                        "Awaiting engineer approval to open PR."
                    )
                else:
                    case.status = "ESCALATED"
                    db.add(
                        Ticket(
                            case_id=case.id,
                            title=f"Escalation: {case.title[:180]}",
                            status="OPEN",
                            ticket_type="ESCALATION",
                        )
                    )
                    pkt = result.get("escalation_packet") or {}
                    msg = pkt.get("summary") or (
                        "Automated patch attempts could not resolve the issue cleanly; escalated to engineering with diagnostics."
                    )

                await case_service.append_message(
                    db, conv, sender_type="AGENT", content=msg, agent_id="AGT-BUG", trace_id=trace_id
                )
                await self._checkpoint(db, case.id, "bug_investigation", {"status": case.status})
                await self._sync_case_usage_totals(db, case)
                await self.commit_case_update(db, case, expected_version)
                await sse_broker.publish(str(case.id), "turn.completed", {"case_status": case.status})
                res = {
                    "status": case.status,
                    "message": msg,
                    "agent_id": "AGT-BUG",
                    "investigation": result,
                }
                finish_span(root_span, outputs=res)
                return res

            # NEW_FEATURE or ENHANCEMENT -> AGT-PM
            await sse_broker.publish(str(case.id), "agent.started", {"agent_id": "AGT-PM"})
            res = await self._handle_prd_turn(
                db, case, conv, user, user_message, packet, kb_hits, trace_id
            )
            await self._sync_case_usage_totals(db, case)
            await self.commit_case_update(db, case, expected_version)
            finish_span(root_span, outputs=res)
            return res
