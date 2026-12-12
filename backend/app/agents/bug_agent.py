from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import Case
from app.integrations.git_adapter import LocalGitPRAdapter
from app.knowledge.service import KnowledgeService
from app.llm.gateway import LLMGateway
from app.memory.manager import WorkingMemoryPacket
from app.observability.tracing import finish_span, langsmith_span
from app.orchestrator.sse_broker import sse_broker
from app.prompts.templates import render_prompt
from app.schemas.agents import (
    BugRetryDecision,
    BugStepDecision,
    EscalationPacket,
    PatchProposal,
)
from app.tools.runtime import ToolRuntime

settings = get_settings()


class BugAgent:
    def __init__(
        self,
        llm: LLMGateway | None = None,
        tools: ToolRuntime | None = None,
        knowledge: KnowledgeService | None = None,
    ) -> None:
        self.llm = llm or LLMGateway()
        self.knowledge = knowledge or KnowledgeService(self.llm)
        self.tools = tools or ToolRuntime(self.knowledge)
        self.git = LocalGitPRAdapter()
        self.repo = Path(settings.sandbox_repo_path).resolve()

    def _list_existing_tests(self) -> list[str]:
        tests_dir = self.repo / "tests"
        if not tests_dir.is_dir():
            return []
        return sorted(str(p.relative_to(self.repo)) for p in tests_dir.glob("test_*.py"))

    @staticmethod
    def _apply_edits_to_text(original: str, edits: list[Any]) -> tuple[str, list[str]]:
        updated = original
        errors: list[str] = []
        for edit in edits:
            if edit.search not in updated:
                errors.append(
                    f"Search snippet not found verbatim in {edit.path}: {edit.search[:120]!r}"
                )
                continue
            updated = updated.replace(edit.search, edit.replace, 1)
        return updated, errors

    async def investigate(
        self,
        db: AsyncSession,
        case: Case,
        *,
        packet: WorkingMemoryPacket,
        kb_hits: list[dict[str, Any]] | None = None,
        sandbox_session: AsyncSession | None = None,
        trace_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        async with langsmith_span(
            "agent.AGT-BUG",
            run_type="chain",
            inputs={"case_key": case.case_key, "description": case.description},
            tags=["agent:AGT-BUG", "prompt:PRM-BUG-001"],
            metadata={"case_id": str(case.id), "trace_id": str(trace_id) if trace_id else None},
        ) as span:
            tool_history: list[dict[str, Any]] = []
            verified_files: dict[str, str] = {}
            max_diag_steps = 6
            last_decision: BugStepDecision | None = None

            working_mem_dict = {
                "case_key": case.case_key,
                "facts": packet.case_facts,
                "rolling_summary": packet.rolling_summary,
                "recent_turns": packet.recent_turns,
                "prior_patch_attempts": packet.prior_patch_attempts,
            }

            # Phase 1: Diagnostic tool investigation loop
            for step in range(1, max_diag_steps + 1):
                sys_p, usr_p, tmpl = render_prompt(
                    "PRM-BUG-001",
                    description=case.description,
                    working_memory_json=working_mem_dict,
                    kb_matches_json=kb_hits or [],
                    tool_results_json=tool_history[-8:],
                    step_num=step,
                    max_steps=max_diag_steps,
                )
                decision = await self.llm.generate_structured(
                    BugStepDecision,
                    usr_p,
                    system_prompt=sys_p,
                    tier=tmpl.tier,
                    trace_id=trace_id,
                    case_id=case.id,
                    agent_id="AGT-BUG",
                    prompt_id=tmpl.prompt_id,
                    db=db,
                )
                last_decision = decision

                if decision.action == "RECLASSIFY":
                    result = {
                        "status": "RECLASSIFY",
                        "reclassification_trigger": decision.reclassification_trigger or decision.reasoning,
                        "root_cause": decision.root_cause_hypothesis or decision.reasoning,
                        "evidence": [e.model_dump() for e in decision.evidence_refs],
                        "tool_history": tool_history,
                    }
                    finish_span(span, outputs=result)
                    return result

                if decision.action == "ESCALATE":
                    packet_out = await self._build_escalation_packet(
                        db,
                        case=case,
                        investigation={"decision": decision.model_dump()},
                        attempts=[],
                        evidence=tool_history,
                        trace_id=trace_id,
                    )
                    result = {
                        "status": "ESCALATED",
                        "root_cause": packet_out.suspected_root_cause,
                        "evidence": [e.model_dump() for e in packet_out.verified_evidence],
                        "escalation_packet": packet_out.model_dump(mode="json"),
                        "attempts": [],
                    }
                    finish_span(span, outputs=result)
                    return result

                if decision.action == "PROPOSE_PATCH":
                    if not verified_files:
                        tool_history.append(
                            {
                                "tool": "system_guard",
                                "success": False,
                                "note": "You must call repo_read on at least one sandbox file before proposing a patch.",
                            }
                        )
                        continue
                    break

                if decision.action == "CALL_TOOL" and decision.tool_call is not None:
                    tc = decision.tool_call
                    await sse_broker.publish(
                        str(case.id),
                        "tool.called",
                        {"agent_id": "AGT-BUG", "tool": tc.tool_name, "args": tc.args},
                    )
                    try:
                        tres = await self.tools.execute(
                            "AGT-BUG",
                            tc.tool_name,
                            tc.args,
                            sandbox_session=sandbox_session,
                            db=db,
                        )
                        payload_preview = dict(tres.payload)
                        if tc.tool_name == "repo_read" and tres.success:
                            rel_p = tres.payload.get("path") or tc.args.get("path", "")
                            if rel_p and "content" in tres.payload:
                                verified_files[rel_p] = tres.payload["content"]
                                payload_preview["content"] = tres.payload["content"][:2500]
                        elif tc.tool_name == "run_tests" and "output" in payload_preview:
                            payload_preview["output"] = str(payload_preview["output"])[:1500]
                        entry = {
                            "step": step,
                            "tool": tc.tool_name,
                            "args": tc.args,
                            "success": tres.success,
                            "summary": tres.summary,
                            "payload": payload_preview,
                        }
                    except Exception as exc:
                        entry = {
                            "step": step,
                            "tool": tc.tool_name,
                            "args": tc.args,
                            "success": False,
                            "error": str(exc),
                        }
                    tool_history.append(entry)
                    await sse_broker.publish(
                        str(case.id),
                        "tool.result",
                        {
                            "agent_id": "AGT-BUG",
                            "tool": tc.tool_name,
                            "success": entry["success"],
                        },
                    )

            if not verified_files:
                packet_out = await self._build_escalation_packet(
                    db,
                    case=case,
                    investigation={"note": "No sandbox files were read during diagnostic loop"},
                    attempts=[],
                    evidence=tool_history,
                    trace_id=trace_id,
                )
                result = {
                    "status": "ESCALATED",
                    "root_cause": packet_out.suspected_root_cause,
                    "escalation_packet": packet_out.model_dump(mode="json"),
                    "attempts": [],
                }
                finish_span(span, outputs=result)
                return result

            # Phase 2: Generate PatchProposal grounded strictly in verified files
            existing_tests = self._list_existing_tests()
            sys_p2, usr_p2, tmpl2 = render_prompt(
                "PRM-BUG-002",
                description=case.description,
                expected_behavior=(last_decision.expected_behavior if last_decision else "")
                or "Match documented specification and business rules.",
                actual_behavior=(last_decision.actual_behavior if last_decision else "")
                or case.description,
                verified_code_json=verified_files,
                runtime_evidence_json={"kb_hits": kb_hits or [], "tool_results": tool_history[-8:]},
                existing_tests_json=existing_tests,
            )
            patch = await self.llm.generate_structured(
                PatchProposal,
                usr_p2,
                system_prompt=sys_p2,
                tier=tmpl2.tier,
                trace_id=trace_id,
                case_id=case.id,
                agent_id="AGT-BUG",
                prompt_id=tmpl2.prompt_id,
                db=db,
            )

            # Phase 3: Apply -> Test -> Rollback & Reflect loop
            branch_name = f"fix/{case.case_key.lower()}"
            self.git.checkout_fix_branch(branch_name)
            max_attempts = max(1, int(settings.max_patch_attempts))
            attempts: list[dict[str, Any]] = []
            current_patch = patch

            for attempt_num in range(1, max_attempts + 1):
                apply_errors: list[str] = []
                modified_paths: list[str] = []

                try:
                    if not current_patch.edits:
                        apply_errors.append("PatchProposal contained zero file edits.")

                    # Group edits by file path so multiple edits to the same file apply sequentially
                    edits_by_path: dict[str, list[Any]] = {}
                    for ed in current_patch.edits:
                        if ed.path.startswith("tests/") or "/tests/" in ed.path:
                            raise PermissionError(
                                f"Refusing to modify test file {ed.path}; tests cannot be weakened."
                            )
                        edits_by_path.setdefault(ed.path, []).append(ed)

                    for rel_path, file_edits in edits_by_path.items():
                        read_res = await self.tools.execute(
                            "AGT-BUG", "repo_read", {"path": rel_path}, db=db
                        )
                        if not read_res.success:
                            apply_errors.append(f"Target file not found: {rel_path}")
                            continue
                        orig_text = read_res.payload["content"]
                        verified_files[rel_path] = orig_text
                        new_text, errs = self._apply_edits_to_text(orig_text, file_edits)
                        if errs:
                            apply_errors.extend(errs)
                            continue
                        if new_text == orig_text:
                            apply_errors.append(f"Edits produced no diff in {rel_path}")
                            continue
                        await self.tools.execute(
                            "AGT-BUG",
                            "apply_patch_sandbox",
                            {"path": rel_path, "content": new_text},
                            db=db,
                        )
                        modified_paths.append(rel_path)

                    if apply_errors or not modified_paths:
                        test_code = 1
                        test_output = "\n".join(apply_errors) or "No edits applied."
                    else:
                        test_target = current_patch.test_path or "tests"
                        tres = await self.tools.execute(
                            "AGT-BUG", "run_tests", {"path": test_target}, db=db
                        )
                        test_code = int(tres.payload.get("exit_code", 1))
                        test_output = str(tres.payload.get("output", ""))

                        # Also run compliance test so compliance rules can never regress
                        if test_code == 0 and test_target != "tests" and (self.repo / "tests" / "test_dialer_compliance.py").is_file():
                            comp = await self.tools.execute(
                                "AGT-BUG",
                                "run_tests",
                                {"path": "tests/test_dialer_compliance.py"},
                                db=db,
                            )
                            if int(comp.payload.get("exit_code", 1)) != 0:
                                test_code = int(comp.payload.get("exit_code", 1))
                                test_output += "\n" + str(comp.payload.get("output", ""))

                    if test_code == 0:
                        diff_stat = self.git.diff_stat()
                        diff_text = self.git.diff_text()
                        attempts.append(
                            {
                                "attempt": attempt_num,
                                "exit_code": 0,
                                "hypothesis": current_patch.hypothesis,
                                "diff_summary": diff_stat[:1000],
                            }
                        )
                        result = {
                            "status": "TESTS_PASSED",
                            "branch": branch_name,
                            "attempts": attempts,
                            "test_exit_code": 0,
                            "diff": diff_stat,
                            "diff_text": diff_text,
                            "root_cause": current_patch.root_cause,
                            "evidence": current_patch.evidence_summary or [f"Modified {', '.join(modified_paths)}"],
                        }
                        finish_span(span, outputs=result)
                        return result

                    diff_snapshot = self.git.diff_text()
                except Exception as exc:
                    test_code = 1
                    test_output = f"Patch execution error: {exc}"
                    diff_snapshot = ""
                finally:
                    # Rollback cleanly on any failure or exception
                    if attempts and attempts[-1].get("exit_code") == 0:
                        pass
                # If we reached here without returning TESTS_PASSED, revert sandbox cleanly
                await self.tools.execute("AGT-BUG", "revert_sandbox_changes", {}, db=db)

                attempts.append(
                    {
                        "attempt": attempt_num,
                        "exit_code": test_code,
                        "hypothesis": current_patch.hypothesis,
                        "diff_summary": diff_snapshot[:1000],
                        "test_output": test_output[:2000],
                    }
                )

                # Refresh clean file contents before reflection
                for rel_path in list(verified_files.keys()):
                    rr = await self.tools.execute("AGT-BUG", "repo_read", {"path": rel_path}, db=db)
                    if rr.success:
                        verified_files[rel_path] = rr.payload["content"]

                remaining = max_attempts - attempt_num
                if remaining <= 0:
                    break

                sys_p3, usr_p3, tmpl3 = render_prompt(
                    "PRM-BUG-003",
                    remaining_attempts=remaining,
                    prior_attempts_json=attempts,
                    latest_test_output=test_output[:4000],
                    verified_code_json=verified_files,
                )
                retry_dec = await self.llm.generate_structured(
                    BugRetryDecision,
                    usr_p3,
                    system_prompt=sys_p3,
                    tier=tmpl3.tier,
                    trace_id=trace_id,
                    case_id=case.id,
                    agent_id="AGT-BUG",
                    prompt_id=tmpl3.prompt_id,
                    db=db,
                )
                if retry_dec.decision == "ESCALATE" or retry_dec.revised_patch is None:
                    break
                current_patch = retry_dec.revised_patch

            # Phase 4: Build EscalationPacket after exhausted/aborted retries
            packet_out = await self._build_escalation_packet(
                db,
                case=case,
                investigation={"hypothesis": current_patch.root_cause},
                attempts=attempts,
                evidence=tool_history,
                trace_id=trace_id,
            )
            result = {
                "status": "ESCALATED",
                "attempts": attempts,
                "root_cause": packet_out.suspected_root_cause,
                "evidence": [e.model_dump() for e in packet_out.verified_evidence],
                "escalation_packet": packet_out.model_dump(mode="json"),
            }
            finish_span(span, outputs=result)
            return result

    async def _build_escalation_packet(
        self,
        db: AsyncSession,
        *,
        case: Case,
        investigation: dict[str, Any],
        attempts: list[dict[str, Any]],
        evidence: list[dict[str, Any]],
        trace_id: uuid.UUID | None,
    ) -> EscalationPacket:
        sys_p4, usr_p4, tmpl4 = render_prompt(
            "PRM-BUG-004",
            description=case.description,
            investigation_json=investigation,
            patch_attempts_json=attempts,
            evidence_json=evidence[-6:],
        )
        return await self.llm.generate_structured(
            EscalationPacket,
            usr_p4,
            system_prompt=sys_p4,
            tier=tmpl4.tier,
            trace_id=trace_id,
            case_id=case.id,
            agent_id="AGT-BUG",
            prompt_id=tmpl4.prompt_id,
            db=db,
        )
