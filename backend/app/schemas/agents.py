from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class EvidenceRef(BaseModel):
    source_type: Literal["MESSAGE", "KNOWLEDGE", "LOG", "DB", "CODE", "API", "CONFIG"]
    reference_id: str
    snippet: str = ""


class IntakeOutput(BaseModel):
    assistant_message: str
    questions_asked: list[str] = Field(default_factory=list)
    extracted_facts: dict[str, Any] = Field(default_factory=dict)
    information_sufficiency_score: float = Field(default=0.0, ge=0.0, le=1.0)
    needs_more_info: bool = False
    preliminary_category_hint: str = "UNCLASSIFIED"
    ambiguities_and_assumptions: list[str] = Field(default_factory=list)


class MemoryCompactionOutput(BaseModel):
    updated_summary: str
    merged_facts: dict[str, Any] = Field(default_factory=dict)
    contradictions_noted: list[str] = Field(default_factory=list)


class ClassifyOutput(BaseModel):
    category: Literal[
        "BUG",
        "NEW_FEATURE",
        "ENHANCEMENT",
        "CONFIG_OR_OPERATIONAL",
        "DUPLICATE",
    ]
    confidence: float = Field(ge=0.0, le=1.0)
    rationale: str
    information_sufficiency_score: float = Field(default=0.8, ge=0.0, le=1.0)
    sub_type: str | None = None
    evidence_refs: list[EvidenceRef] = Field(default_factory=list)
    duplicate_of_case_id: str | None = None
    is_reclassification: bool = False
    recommended_next_action: str = ""
    user_explanation_markdown: str = ""


class BugToolCall(BaseModel):
    tool_name: Literal[
        "repo_search",
        "repo_read",
        "log_search",
        "api_probe",
        "db_query_readonly",
        "knowledge_search",
        "run_tests",
    ]
    args: dict[str, Any] = Field(default_factory=dict)


class BugStepDecision(BaseModel):
    action: Literal["CALL_TOOL", "RECLASSIFY", "PROPOSE_PATCH", "ESCALATE"]
    reasoning: str
    expected_behavior: str = ""
    actual_behavior: str = ""
    root_cause_hypothesis: str = ""
    tool_call: BugToolCall | None = None
    evidence_refs: list[EvidenceRef] = Field(default_factory=list)
    reclassification_trigger: str | None = None


class FileEdit(BaseModel):
    path: str
    search: str
    replace: str


class PatchProposal(BaseModel):
    root_cause: str
    hypothesis: str
    target_files: list[str] = Field(default_factory=list)
    edits: list[FileEdit] = Field(default_factory=list)
    test_path: str = "tests"
    evidence_summary: list[str] = Field(default_factory=list)


class BugRetryDecision(BaseModel):
    decision: Literal["RETRY_PATCH", "ESCALATE"]
    failed_assumption: str
    revised_patch: PatchProposal | None = None
    escalation_reason: str = ""


class EscalationPacket(BaseModel):
    summary: str
    expected_behavior: str
    actual_behavior: str
    reproduction_steps: str
    verified_evidence: list[EvidenceRef] = Field(default_factory=list)
    attempted_fixes_summary: list[str] = Field(default_factory=list)
    test_failure_reasons: list[str] = Field(default_factory=list)
    suspected_root_cause: str
    recommended_engineer_next_steps: list[str] = Field(default_factory=list)


class PMDiscoveryOutput(BaseModel):
    needs_discovery: bool
    challenge: str
    questions: list[str] = Field(default_factory=list)
    alternatives: list[dict[str, Any]] = Field(default_factory=list)
    user_reply_markdown: str = ""


class PRDAlternative(BaseModel):
    option_name: str
    description: str
    pros: list[str] = Field(default_factory=list)
    cons: list[str] = Field(default_factory=list)
    estimated_effort: str = "MEDIUM"


class PRDSuccessMetric(BaseModel):
    metric_name: str
    baseline: str = "TBD - Requires measurement"
    target: str
    measurement_method: str = ""


class PRDDecisionItem(BaseModel):
    decision_key: str
    statement: str


class PRDDraftOutput(BaseModel):
    title: str
    problem_statement: str
    affected_users: list[str] = Field(default_factory=list)
    business_impact: str = ""
    expected_outcomes: list[str] = Field(default_factory=list)
    existing_capabilities: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    proposed_solution: str = ""
    alternatives_considered: list[PRDAlternative] = Field(default_factory=list)
    functional_requirements: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    success_metrics: list[PRDSuccessMetric] = Field(default_factory=list)
    edge_cases: list[str] = Field(default_factory=list)
    open_questions: list[str] = Field(default_factory=list)
    decisions: list[PRDDecisionItem] = Field(default_factory=list)


class PMConflictItem(BaseModel):
    decision_key: str
    existing_statement: str
    conflicting_statement: str
    impact_explanation: str = ""


class PMConflictCheckOutput(BaseModel):
    has_conflict: bool
    conflicts: list[PMConflictItem] = Field(default_factory=list)
    new_decisions: list[PRDDecisionItem] = Field(default_factory=list)
    mediation_summary: str = ""


class ProposedTicketItem(BaseModel):
    title: str
    ticket_type: Literal["FEATURE_TASK", "CONFIG_CHANGE"] = "FEATURE_TASK"
    description: str
    acceptance_criteria: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)


class TicketBreakdownOutput(BaseModel):
    tickets: list[ProposedTicketItem] = Field(default_factory=list)


class FollowupDecisionOutput(BaseModel):
    followup_needed: bool
    channel_message: str
    requester_update: str | None = None
    detected_blockers: list[str] = Field(default_factory=list)
    recommended_case_status: str | None = None


class ResolutionValidationOutput(BaseModel):
    validation_result: Literal["PASS", "FAIL", "NEEDS_USER_CONFIRM"]
    recommended_case_status: Literal["RESOLVED_CLOSED", "REOPENED", "VALIDATING_RESOLUTION"]
    assistant_message: str
    gap_summary: str = ""


class KnowledgeDistillationOutput(BaseModel):
    title: str
    body: str
    authority: Literal[
        "HUMAN_CORRECTION",
        "BUSINESS_RULE",
        "RESOLVED_BUG",
        "HISTORICAL_PRD",
        "PRODUCT_DOC",
        "DOCUMENTATION",
    ] = "HUMAN_CORRECTION"
    supersedes_external_ids: list[str] = Field(default_factory=list)
    conflicting_external_ids: list[str] = Field(default_factory=list)
    requires_admin_review: bool = False
    reasoning: str = ""


class EvalJudgeOutput(BaseModel):
    scores: dict[str, int] = Field(default_factory=dict)
    hallucination_detected: bool = False
    unsupported_assumptions: list[str] = Field(default_factory=list)
    justification: str = ""
