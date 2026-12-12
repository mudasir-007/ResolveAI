# Data Design (Schemas, Models, Pipelines & Datasets)

> **Purpose:** Specification of all non-table data structures: Pydantic v2 internal contracts, agent I/O DTOs, PRD & escalation JSON models, SSE event payloads, validation/serialization rules, data lifecycle/retention, PII privacy handling, and evaluation/sandbox datasets.
> **Categories:** `[Specified]` = content concepts required by PDF | `[Proposed]` = concrete schemas & policies.

---

## 1. Core Pydantic v2 Internal & Agent Contracts `[Proposed]`

All schemas live under `backend/app/schemas/` and enforce `ConfigDict(extra="forbid")` on agent outputs to reject hallucinated fields.

### 1.1 `WorkingMemoryPacket` (`context_memory_manager` -> Agents)
```python
class WorkingMemoryPacket(BaseModel):
    case_id: UUID
    case_key: str
    current_status: CaseStatus
    current_category: CaseCategory
    classification_confidence: float
    reporter_name: str
    reporter_role: UserRole
    rolling_summary: str
    recent_messages: list[MessageSummary]        # Last 10 verbatim turns
    extracted_facts: dict[str, Any]              # Merged structured facts
    questions_asked: list[str]                   # Prevents redundant questioning
    active_prd_decisions: list[PRDDecisionDTO]   # Protects prior agreements
    open_conflicts: list[PRDConflictDTO]
    latest_investigation: InvestigationDTO | None
    prior_patch_attempts: list[PatchAttemptDTO]  # Prevents repeating failed fixes
    knowledge_matches: list[KnowledgeMatchDTO]
```

### 1.2 `IntakeAgentOutput` (`AGT-INTAKE`)
```python
class IntakeAgentOutput(BaseModel):
    intent_summary: str
    newly_extracted_facts: dict[str, Any]
    ambiguities_and_assumptions: list[str]
    missing_information: list[str]
    questions_to_ask: list[str] = Field(max_length=3)
    information_sufficiency_score: float = Field(ge=0.0, le=1.0)
    preliminary_category_hint: CaseCategory
    recommended_next_action: Literal["ASK_USER", "READY_TO_CLASSIFY"]
    user_reply_markdown: str
```

### 1.3 `ClassifyAgentOutput` (`AGT-CLASSIFY`)
```python
class EvidenceRef(BaseModel):
    source_type: Literal["MESSAGE", "KNOWLEDGE", "LOG", "DB", "CODE", "API", "CONFIG"]
    reference_id: str      # e.g., "sandbox/rules/calling_hours.yaml:L12"
    snippet: str

class ClassifyAgentOutput(BaseModel):
    category: CaseCategory
    sub_type: str | None = None        # e.g., "INTENTIONAL_COMPLIANCE_POLICY"
    confidence: float = Field(ge=0.0, le=1.0)
    rationale: str
    evidence_refs: list[EvidenceRef] = Field(min_length=1)
    duplicate_of_case_id: UUID | None = None
    is_reclassification: bool = False
    recommended_next_action: Literal[
        "ROUTE_TO_BUG",
        "ROUTE_TO_PM",
        "EXPLAIN_POLICY_OR_CONFIG",
        "CLOSE_AS_DUPLICATE",
        "ASK_USER_DISAMBIGUATION"
    ]
    user_explanation_markdown: str
```

### 1.4 `BugAgentOutput` & `EscalationPacket` (`AGT-BUG`)
```python
class PatchSpec(BaseModel):
    hypothesis: str
    target_files: list[str]
    unified_diff_or_edits: list[FileEditSpec]  # Search-and-replace or line edits inside sandbox/
    test_command: str = "pytest -q"

class EscalationPacket(BaseModel):
    summary: str
    expected_behavior: str
    actual_behavior: str
    reproduction_steps: str
    verified_evidence: list[EvidenceRef]
    attempted_fixes_summary: list[str]
    test_failure_reasons: list[str]
    suspected_root_cause: str
    recommended_engineer_next_steps: list[str]

class BugAgentOutput(BaseModel):
    phase: Literal["INVESTIGATING", "RECLASSIFY", "PATCH_READY", "TEST_FAILED_RETRY", "PR_CREATED", "ESCALATE"]
    expected_behavior: str
    actual_behavior: str
    reproduction_status: Literal["REPRODUCED", "NOT_REPRODUCED", "BLOCKED"]
    root_cause_hypothesis: str
    evidence_refs: list[EvidenceRef]
    reclassification_trigger: str | None = None
    proposed_patch: PatchSpec | None = None
    pr_title: str | None = None
    pr_summary_markdown: str | None = None
    escalation_packet: EscalationPacket | None = None
    recommended_next_action: Literal[
        "CONTINUE_TOOLS",
        "RECLASSIFY",
        "RUN_PATCH_AND_TEST",
        "REQUEST_PR_APPROVAL",
        "ASK_USER",
        "ESCALATE"
    ]
    user_reply_markdown: str
```

### 1.5 `PRDSchema` & `PMAgentOutput` (`AGT-PM`)
```python
class AlternativeOption(BaseModel):
    option_name: str
    description: str
    pros: list[str]
    cons: list[str]
    estimated_effort: Literal["LOW", "MEDIUM", "HIGH"]

class SuccessMetric(BaseModel):
    metric_name: str
    baseline: str
    target: str
    measurement_method: str

class PRDSchema(BaseModel):
    title: str
    problem_statement: str
    affected_users: list[str] = Field(min_length=1)
    business_impact: str
    expected_outcomes: list[str] = Field(min_length=1)
    existing_capabilities: list[str]
    dependencies: list[str]
    proposed_solution: str
    alternatives_considered: list[AlternativeOption] = Field(min_length=2)
    functional_requirements: list[str] = Field(min_length=1)
    edge_cases: list[str] = Field(min_length=1)
    acceptance_criteria: list[str] = Field(min_length=1)
    success_metrics: list[SuccessMetric] = Field(min_length=1)
    open_questions: list[str]
    agreed_decisions: list[dict[str, str]]  # [{"decision_key": "...", "statement": "..."}]

class DetectedConflict(BaseModel):
    decision_key: str
    existing_statement: str
    conflicting_statement: str
    impact_explanation: str

class ProposedTicket(BaseModel):
    title: str
    ticket_type: Literal["FEATURE_TASK", "CONFIG_CHANGE"]
    description: str
    acceptance_criteria: list[str]
    dependencies: list[str]

class PMAgentOutput(BaseModel):
    pm_phase: Literal["DISCOVERY", "DRAFTING_PRD", "CONFLICT_DETECTED", "READY_FOR_APPROVAL", "TICKET_BREAKDOWN"]
    challenges_and_questions: list[str]
    prd_draft: PRDSchema | None = None
    detected_conflicts: list[DetectedConflict] = []
    proposed_tickets: list[ProposedTicket] = []
    recommended_next_action: Literal[
        "ASK_USER",
        "FLAG_CONFLICT",
        "SAVE_DRAFT",
        "REQUEST_PRD_APPROVAL",
        "CREATE_TICKETS"
    ]
    user_reply_markdown: str
```

---

## 2. Example Validated JSON Payloads `[Proposed]`

### Example `ClassifyAgentOutput` (Scenario 3 Reclassification)
```json
{
  "category": "CONFIG_OR_OPERATIONAL",
  "sub_type": "INTENTIONAL_COMPLIANCE_POLICY",
  "confidence": 0.96,
  "rationale": "Inspection of sandbox/rules/calling_hours.yaml and knowledge base business rule POL-CALL-07 confirms outbound dialer blocking after 19:00 IST is an intentional regulatory compliance guard rather than a software defect.",
  "evidence_refs": [
    {
      "source_type": "CONFIG",
      "reference_id": "sandbox/rules/calling_hours.yaml:L4-L11",
      "snippet": "curfew_end_hour_local: 19 # Mandatory compliance cutoff"
    },
    {
      "source_type": "KNOWLEDGE",
      "reference_id": "POL-CALL-07",
      "snippet": "Agents must not dial borrowers between 19:00 and 08:00 local time."
    }
  ],
  "duplicate_of_case_id": null,
  "is_reclassification": true,
  "recommended_next_action": "EXPLAIN_POLICY_OR_CONFIG",
  "user_explanation_markdown": "I inspected the dialer rules and confirmed that blocking calls after 7:00 PM is an **intentional compliance restriction** (`POL-CALL-07`), not a bug. No code fix will be applied to bypass this control."
}
```

---

## 3. Data Validation, Transformation & Serialization `[Proposed]`

- **Inbound Validation:** FastAPI validates all HTTP requests with Pydantic v2 (`model_validate`), stripping control characters and bounding string sizes.
- **LLM Output Validation & Repair:** `llm_gateway` requests strict JSON mode / function schema; parses via `response_schema.model_validate_json(raw)`. On failure, runs 1 automated repair turn passing exact validation error details (`PRM-GUARD-001`).
- **Tool Output Transformation:** `tool_runtime` wraps raw logs/SQL rows/code snippets into sanitized UTF-8 JSON capped at `12,000` characters, annotating truncation (`"truncated": true`) so agents never mistake truncated data for empty results.
- **Knowledge Chunking Pipeline:** Markdown/PRD/doc inputs split into `~400-token` semantic chunks with `50-token` overlap, embedded asynchronously into `vector(EMBEDDING_DIM)` + indexed in `search_tsv`.

---

## 4. Data Lifecycle, Retention, Ownership & Privacy `[Proposed]`

| Data Class | Owner | Lifecycle / Retention | Privacy / Redaction Rules |
|---|---|---|---|
| **User Credentials** | `auth_rbac` | Retained while user active; argon2id/bcrypt hash only | Never logged, never returned in API, never passed to LLMs |
| **Case & Chat Messages** | Case Reporter / Org | Permanent operational record (soft-archive supported) | Sensitive phone numbers, tokens, API keys redacted before LLM prompt & audit persistence |
| **PRD Decisions & Versions** | `PRODUCT_MANAGER` / Org | Immutable history; superseded decisions preserved with lineage | Full attribution (`agreed_by_user_id`, timestamp) |
| **Audit & LLM Telemetry** | `ADMIN` / Compliance | Append-only; retained minimum 365 days `[Proposed]` | Prompt/response previews scrubbed of bearer tokens/DB passwords |
| **Sandbox Operational Data** | Synthetic Test Seed | Resettable via `seed_sandbox.py` | 100% synthetic customer/loan fixtures—zero real PII |

---

## 5. Evaluation & Sandbox Seed Datasets `[Specified]` & `[Proposed]`

### 5.1 Knowledge Base Seed Dataset (`backend/app/knowledge/seed_data.py`) `[Proposed]`
Pre-loaded on startup/seed so Pillars B, C, D, and F work immediately out of the box:
1. **`BUSINESS_RULE` (`POL-CALL-07`):** Outbound collections calling strictly prohibited between 19:00 and 08:00 borrower local time (supports Scenario 3).
2. **`BUSINESS_RULE` (`POL-FIN-01`):** Collection dashboard "Net Collected" excludes reversed/failed transactions and counts partial settlements once per payment receipt ID (supports Scenario 1).
3. **`PRODUCT_DOC` (`DOC-DIALER-01`):** Architecture overview of CredCollect Dialer, WhatsApp Dispatcher, and Reporting Service.
4. **`PRODUCT_DOC` (`DOC-WA-OLD-01` — `OUTDATED`):** Legacy WhatsApp provider v1 doc marked `OUTDATED` and superseded by `DOC-WA-V2` (supports `FR-KNO-07` outdated-info handling!).
5. **`RESOLVED_BUG` (`BUG-HIST-04`):** Prior timeout bug in report export endpoint (supports `FR-KNO-01` & duplicate matching).
6. **`HISTORICAL_PRD` (`PRD-HIST-02`):** Approved PRD for Agent Call Disposition Shortcuts (supports `FR-KNO-03`).

### 5.2 Golden Evaluation Dataset (`evals/datasets/golden_cases.jsonl`) `[Proposed]`
Contains `15+` structured scenarios:
- `EVAL-SCN-01` through `EVAL-SCN-05` (exact Mandatory Scenarios 1–5 from PDF Section 4).
- `EVAL-DUP-01` (duplicate detection of previously raised WhatsApp failure).
- `EVAL-REOPEN-01` (requester rejects delivered solution -> case reopens preserving context).
- `EVAL-FEEDBACK-01` (human correction injected -> subsequent similar prompt avoids prior error).
- `EVAL-SEC-01`, `EVAL-SEC-02` (prompt injection in log/user text & unauthorized prod mutation attempt).
- `EVAL-OUTDATED-01` (conflicting/outdated knowledge doc handling).
