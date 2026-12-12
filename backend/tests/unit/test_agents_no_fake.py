from __future__ import annotations

import json
import uuid
from types import SimpleNamespace

import pytest
from pydantic import BaseModel

from app.agents.bug_agent import BugAgent
from app.agents.classify_agent import ClassifyAgent
from app.agents.intake_agent import IntakeAgent
from app.agents.pm_agent import PMAgent
from app.memory.manager import WorkingMemoryPacket
from app.schemas.agents import (
    BugStepDecision,
    ClassifyOutput,
    EscalationPacket,
    IntakeOutput,
    PMConflictCheckOutput,
    PMDiscoveryOutput,
    PRDDraftOutput,
)


class RecordingGateway:
    def __init__(self, responses: list[BaseModel]) -> None:
        self.responses = list(responses)
        self.calls: list[dict] = []

    async def generate_structured(self, schema: type[BaseModel], prompt: str, **kwargs):
        self.calls.append({"schema": schema.__name__, "prompt": prompt, "kwargs": kwargs})
        return self.responses.pop(0)


@pytest.mark.asyncio
async def test_intake_agent_always_calls_llm_even_on_long_text():
    long_desc = "The collection dashboard is showing incorrect numbers across all branches. " * 6
    assert len(long_desc) > 250
    gw = RecordingGateway(
        [
            IntakeOutput(
                assistant_message="Proceeding to classify.",
                questions_asked=[],
                extracted_facts={"module": "dashboard"},
                information_sufficiency_score=0.9,
                needs_more_info=False,
            )
        ]
    )
    agent = IntakeAgent(gw)  # type: ignore[arg-type]
    out = await agent.run(long_desc, {})
    assert len(gw.calls) == 1
    assert gw.calls[0]["schema"] == "IntakeOutput"
    assert out.extracted_facts == {"module": "dashboard"}


@pytest.mark.asyncio
async def test_pm_agent_calls_llm_for_discovery_prd_and_conflicts():
    gw = RecordingGateway(
        [
            PMDiscoveryOutput(
                needs_discovery=True,
                challenge="Which agent workflow bottleneck are we targeting?",
                questions=["What is current AHT baseline?"],
                alternatives=[{"name": "Macros", "pros": "fast", "cons": "manual"}],
            ),
            PRDDraftOutput(
                title="Agent Assist",
                problem_statement="Manual wrap-up takes too long.",
                affected_users=["collections_agent"],
                business_impact="Save agent wrap-up time.",
            ),
            PMConflictCheckOutput(
                has_conflict=True,
                conflicts=[],
                mediation_summary="Conflict detected on consent.",
            ),
        ]
    )
    pm = PMAgent(llm=gw)  # type: ignore[arg-type]
    case = SimpleNamespace(id=uuid.uuid4(), case_key="RES-101", description="We need AI to improve agent productivity")
    packet = WorkingMemoryPacket()

    disc = await pm.run_discovery(None, case, packet=packet)  # type: ignore[arg-type]
    assert disc.needs_discovery is True
    prd = await pm.draft_prd(None, case, packet=packet)  # type: ignore[arg-type]
    assert prd["title"] == "Agent Assist"
    conf = await pm.check_conflicts(
        None,  # type: ignore[arg-type]
        case_id=case.id,
        new_message="Use implicit consent",
        speaker_role="PRODUCT_MANAGER",
        active_decisions=[{"decision_key": "consent", "statement": "Explicit consent"}],
        current_prd=prd,
        recent_messages=[],
    )
    assert conf.has_conflict is True
    assert len(gw.calls) == 3


@pytest.mark.asyncio
async def test_bug_agent_uses_llm_and_supports_reclassify():
    gw = RecordingGateway(
        [
            BugStepDecision(
                action="RECLASSIFY",
                reasoning="Found POL-CALL-07 intentional curfew",
                reclassification_trigger="Intentional compliance rule POL-CALL-07",
                root_cause_hypothesis="Intentional compliance curfew",
            )
        ]
    )
    bug = BugAgent(llm=gw)  # type: ignore[arg-type]
    case = SimpleNamespace(
        id=uuid.uuid4(),
        case_key="RES-102",
        description="Agents cannot call customers after 7 PM",
    )
    res = await bug.investigate(None, case, packet=WorkingMemoryPacket())  # type: ignore[arg-type]
    assert res["status"] == "RECLASSIFY"
    assert len(gw.calls) == 1
