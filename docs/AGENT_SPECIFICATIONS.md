# Agent Specifications

> **Purpose:** Complete 21-point behavioral and technical contract for every AI agent in **ResolveAI** (`[Proposed]`), plus multi-agent orchestration rules, conflict handling, termination conditions, and clear boundaries separating AI agents from deterministic software modules.
> **Categories:** `[Specified]` = behavioral mandate from PDF | `[Proposed]` = concrete agent design & contract.

---

## 1. AI Agents vs. Ordinary Software Modules `[Proposed]`

To enforce reliability, auditability, and security (`[Specified]` PDF Sec 3), probabilistic LLM reasoning is cleanly isolated from deterministic infrastructure:

- **AI Agents (`AGT-*`):** Bounded, stateless-per-call reasoning units invoked with a typed `WorkingMemoryPacket`, allowed tool list, and strict Pydantic output schema (`LLMRequest` via `llm_gateway`). Agents **cannot** write directly to databases, bypass RBAC, or change workflow state directly—they return typed structured proposals/actions that `orchestrator_engine` validates and commits.
- **Ordinary Software Modules (non-AI):** `api_gateway`, `auth_rbac`, `orchestrator_engine`, `context_memory_manager`, `knowledge_service`, `tool_runtime`, `prd_manager_service`, `ownership_scheduler`, `llm_gateway`, `audit_observability`, `integration_adapters`, `eval_runner`. (See [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md).)

---

## 2. Multi-Agent Orchestration Strategy `[Proposed]`

### 2.1 Dynamic Execution Topology & Order
Instead of a rigid flowchart (`[Specified]` no hardcoded questionnaires or fixed scripts), `orchestrator_engine` evaluates the live `CaseState` after each turn or tool observation:

```mermaid
flowchart LR
    ORCH["orchestrator_engine (Software)"] -->|"Turn 1 / Missing Info"| INTAKE["AGT-INTAKE"]
    INTAKE -->|"Sufficiency >= 0.75"| CLASSIFY["AGT-CLASSIFY"]
    CLASSIFY -->|"BUG"| BUG["AGT-BUG"]
    CLASSIFY -->|"NEW_FEATURE / ENHANCEMENT"| PM["AGT-PM"]
    CLASSIFY -->|"CONFIG_OR_OPERATIONAL"| PM_OR_CFG["Explain / Config Ticket"]
    CLASSIFY -->|"DUPLICATE"| DUP["Link Case & Notify"]
    BUG -->|"Contradicting Evidence e.g. Compliance Rule"| CLASSIFY
    BUG -->|"Resolved / Escalated"| FOLLOW["AGT-FOLLOWUP"]
    PM -->|"Approved PRD + Tickets"| FOLLOW
    FOLLOW -->|"Validated Closed / Feedback"| KNOW["AGT-KNOWLEDGE"]
```

- **Sequential vs. Parallel Execution:**
  - **Sequential:** Core turn flow (`AGT-INTAKE` -> `AGT-CLASSIFY` -> `AGT-BUG` or `AGT-PM`) runs sequentially per case so each step benefits from newly gathered facts and avoids contradictory writes.
  - **Parallel Tool Calls Inside an Agent Turn:** `AGT-BUG` and `AGT-PM` may invoke read-only tools in parallel within a single reasoning step (e.g., querying `log_search`, `db_query_readonly`, and `knowledge_search` concurrently via `asyncio.gather` inside `tool_runtime`).
  - **Async Background Agents:** `AGT-FOLLOWUP` (triggered by `ownership_scheduler`) and `AGT-KNOWLEDGE` (triggered post-closure or on `human_feedback`) execute asynchronously outside the foreground user turn.

### 2.2 Shared State, Context Passing & Inter-Agent Communication
- **Shared State:** Persisted in PostgreSQL tables (`cases`, `conversations`, `messages`, `case_classifications`, `investigations`, `prds`, `prd_decisions`, `prd_conflicts`, `tickets`, `approval_requests`, `workflow_checkpoints`).
- **Context Passing:** `context_memory_manager` builds a fresh `WorkingMemoryPacket` containing: case metadata, rolling summary, last 10 turns, cumulative `extracted_facts`, `questions_asked`, active `prd_decisions`, latest `investigation`, and top-K retrieved `knowledge_items`.
- **Inter-Agent Communication:** Agents never call each other directly over unstructured chat. An agent emits structured `recommended_next_action` + `handoff_payload` (e.g. `reclassification_trigger` from `AGT-BUG` -> `orchestrator_engine` -> `AGT-CLASSIFY`), which is validated and logged as an `audit_events` transition.

### 2.3 Conflict Resolution, Termination & Human Intervention
- **Conflict Resolution:**
  - *Stakeholder requirement contradiction (Scenario 4):* `AGT-PM` + `prd_manager_service` block silent overwrite of `prd_decisions`, create a `prd_conflicts` row, pause in `CONFLICT_RESOLUTION`, and require explicit stakeholder/PM mediation.
  - *Classification vs. Reality contradiction (Scenario 3):* `AGT-BUG` discovery of an intentional compliance rule triggers `AGT-CLASSIFY` to append a reclassification row with evidence.
- **Termination Conditions:**
  - Foreground turn terminates when `recommended_next_action` is `WAIT_USER_INPUT`, `WAIT_APPROVAL`, `WAIT_CONFLICT_RESOLUTION`, `ESCALATE`, or `COMPLETE`, OR when `steps >= MAX_CASE_STEPS_PER_TURN (8)` `[Proposed]` or `case.cost_usd_total >= MAX_CASE_COST_USD ($2.00)` `[Proposed]`.
  - Case lifecycle terminates only at `RESOLVED_CLOSED` (after post-delivery validation) or `REJECTED_OR_DUPLICATE`.
- **Mandatory Human Intervention (`HITL`):**
  1. Merging or approving any code PR (`CREATE_PR` / `MERGE_PR` -> `ENGINEER`).
  2. Approving a PRD prior to engineering ticket breakdown (`APPROVE_PRD` -> `PRODUCT_MANAGER`).
  3. Resolving stakeholder conflicts (`RESOLVE_CONFLICT` -> `PRODUCT_MANAGER` / `ADMIN`).
  4. Any configuration change or production escalation (`CONFIG_CHANGE` / `ESCALATE_PROD` -> `ENGINEER` / `ADMIN`).

---

## 3. Individual Agent Specifications (21-Point Contracts)

### Agent 1: `AGT-INTAKE` — Intelligent Requirement Gathering Agent

| # | Attribute | Specification |
|---|---|---|
| 1 | **Agent ID & Name** | `AGT-INTAKE` — Intelligent Requirement Gathering Agent |
| 2 | **Purpose** | `[Specified]` (Sec 2.A) Convert vague, incomplete natural-language reports into structured, unambiguous technical and business context without rigid questionnaires. |
| 3 | **Responsibilities** | Extract user intent & facts; spot ambiguities/assumptions; query historical knowledge/duplicates; ask focused non-redundant follow-up questions; score information sufficiency. |
| 4 | **Explicit Boundaries** | Must NOT write code, modify PRDs directly, finalize classification unilaterally (only passes preliminary hint), or follow static canned question lists. |
| 5 | **Input Schema** | `IntakeAgentInput` (`case_id`, `latest_message`, `speaker_role`, `working_memory: WorkingMemoryPacket`, `kb_candidates: list[KnowledgeMatch]`). See [DATA_DESIGN.md](DATA_DESIGN.md). |
| 6 | **Output Schema** | `IntakeAgentOutput` (`intent_summary`, `newly_extracted_facts`, `ambiguities_and_assumptions`, `missing_information`, `questions_to_ask` max 3, `information_sufficiency_score: float`, `preliminary_category_hint`, `recommended_next_action`, `user_reply_markdown`). |
| 7 | **Internal Processing Steps** | 1. Parse latest turn against `known_facts` & `questions_asked`. 2. Call `knowledge_search` / `case_similarity_search` for duplicates/domain rules. 3. Challenge vague terms (e.g., "incorrect numbers" -> which metric, date range, tenant/region, expected vs actual?). 4. Compute sufficiency (`0.0–1.0`). 5. Emit targeted questions OR signal `READY_TO_CLASSIFY`. |
| 8 | **Tools Available** | `knowledge_search` (read), `case_similarity_search` (read). |
| 9 | **Tools Not Allowed** | `apply_patch_sandbox`, `run_tests`, `create_pr`, `db_query_readonly`, `create_ticket`, `save_prd_version`. |
| 10 | **System Prompt Reqs** | `PRM-INTAKE-001`, `PRM-INTAKE-002` ([PROMPT_LIBRARY.md](PROMPT_LIBRARY.md)): forbid repeating `questions_asked`; enforce max 3 high-leverage questions/turn; explicitly challenge hidden solution assumptions. |
| 11 | **Context & Memory** | Needs `conversations` rolling summary, last 10 messages, cumulative `extracted_facts_json`, and `questions_asked_json`. |
| 12 | **State Variables** | `information_sufficiency_score`, `intake_turns_count`, `known_facts`, `asked_questions`. |
| 13 | **Decision-Making Logic** | If `sufficiency >= 0.75` (`[Proposed]`) and `blocking_missing_info == []` (or `intake_turns_count >= 4` with high-confidence path), hand off to `AGT-CLASSIFY`. Otherwise emit `ASK_USER` (`WAITING_USER_INPUT`). |
| 14 | **Conditions for Success** | Extracts accurate structured facts; asks contextual, non-redundant questions; achieves `sufficiency >= 0.75` in $\le 3$ turns for typical reports. |
| 15 | **Failure Conditions** | Repeats previously answered questions; asks a rigid boilerplate checklist; accepts vague buzzwords ("need AI") unchallenged; invalid JSON output. |
| 16 | **Retry & Fallback** | Schema failure triggers `llm_gateway` 1-shot repair (`PRM-GUARD-001`); on second failure, falls back to safe clarifying question asking for expected vs actual behavior + logs incident. |
| 17 | **Agent Dependencies** | Feeds `AGT-CLASSIFY`; may be re-invoked by `AGT-BUG` or `AGT-PM` if new domain gaps emerge later. |
| 18 | **Communication Protocol** | Returns `IntakeAgentOutput` to `orchestrator_engine`; user-facing text streamed via SSE `message.delta`. |
| 19 | **Validation Reqs** | Pydantic validation; post-check ensuring `questions_to_ask` strings do not duplicate `questions_asked` keys. |
| 20 | **Logging & Observability** | Emits `audit_events` (`INTAKE_TURN_COMPLETED`), logs `sufficiency_score`, missing fields, and `llm_usage_logs`. |
| 21 | **Evaluation Metrics** | Non-redundancy rate ($\ge 95\%$), ambiguity detection rate, turns-to-sufficiency, schema compliance ($100\%$). |

---

### Agent 2: `AGT-CLASSIFY` — Dynamic Classification & Re-evaluation Agent

| # | Attribute | Specification |
|---|---|---|
| 1 | **Agent ID & Name** | `AGT-CLASSIFY` — Dynamic Classification & Re-evaluation Agent |
| 2 | **Purpose** | `[Specified]` (Sec 2.B) Independently classify requests into 1 of 5 canonical categories with clear justification, and reclassify whenever new evidence contradicts prior classification. |
| 3 | **Responsibilities** | Compare request against business rules, product docs, open cases (duplicates), and light read-only probes (e.g., checking config/compliance rule before calling something a bug); justify choice; track confidence. |
| 4 | **Explicit Boundaries** | Read-only verification only; cannot patch code, draft full PRDs, or delete prior classification records (history is append-only). |
| 5 | **Input Schema** | `ClassifyAgentInput` (`case_id`, `working_memory`, `prior_classifications`, `new_evidence`, `trigger_reason: Literal["INITIAL","NEW_USER_INFO","INVESTIGATION_CONTRADICTION","HUMAN_OVERRIDE"]`). |
| 6 | **Output Schema** | `ClassifyAgentOutput` (`category: CaseCategory`, `sub_type: str | None`, `confidence: float`, `rationale: str`, `evidence_refs: list[EvidenceRef]`, `duplicate_of_case_id: UUID | None`, `is_reclassification: bool`, `recommended_next_action`). |
| 7 | **Internal Processing Steps** | 1. Retrieve `BUSINESS_RULE`, `PRODUCT_DOC`, `HUMAN_CORRECTION`, and similar open/closed cases via `knowledge_search` / `case_similarity_search`. 2. Optionally run read-only `repo_search` / `config_inspect` when ambiguity exists between `BUG` vs `CONFIG_OR_OPERATIONAL` (Scenario 3!). 3. Score 5 categories. 4. Output category + explicit explanation. |
| 8 | **Tools Available** | `knowledge_search`, `case_similarity_search`, `repo_search` (read-only), `api_probe` (GET-only). |
| 9 | **Tools Not Allowed** | `apply_patch_sandbox`, `run_tests`, `create_pr`, `save_prd_version`, `create_ticket`. |
| 10 | **System Prompt Reqs** | `PRM-CLASSIFY-001`: must distinguish `BUG` (broken intended behavior) vs `CONFIG_OR_OPERATIONAL` (misconfiguration OR intentional compliance/business rule!) vs `ENHANCEMENT` vs `NEW_FEATURE` vs `DUPLICATE`; must explain rationale cleanly. |
| 11 | **Context & Memory** | Needs `extracted_facts`, `prior_classifications[]`, `new_evidence` from `AGT-BUG`/`AGT-PM`, and top-K KB rules. |
| 12 | **State Variables** | `current_category`, `classification_confidence`, `classification_history[]`. |
| 13 | **Decision-Making Logic** | If `confidence < 0.70` (`[Proposed]`), route back to `AGT-INTAKE` for targeted disambiguation or run verification probe. If `category == DUPLICATE` with high similarity ($\ge 0.85$ + LLM confirmation), link original case. If `reclassification == True`, trigger workflow reroute in `orchestrator_engine`. |
| 14 | **Conditions for Success** | Accurate category on initial & reclassified turns (Scenario 3 transitions `BUG` -> `CONFIG_OR_OPERATIONAL` / intentional compliance rule); clear grounded rationale. |
| 15 | **Failure Conditions** | Misclassifying compliance restrictions as bugs without checking rules; silently altering category without rationale; low-confidence guessing without evidence. |
| 16 | **Retry & Fallback** | Schema repair retry via `llm_gateway`; fallback keeps previous category and requests `HUMAN_CLARIFICATION` (`ADMIN`/`ENGINEER`). |
| 17 | **Agent Dependencies** | Triggered by `AGT-INTAKE` or `reclassification_trigger` from `AGT-BUG`/`AGT-PM`; routes to `AGT-BUG`, `AGT-PM`, or `AGT-FOLLOWUP`. |
| 18 | **Communication Protocol** | Emits `ClassifyAgentOutput`; persisted into `case_classifications`; SSE event `classification.updated`. |
| 19 | **Validation Reqs** | `category` in 5 canonical enums; non-empty `rationale`; `duplicate_of_case_id` required if `category == DUPLICATE`. |
| 20 | **Logging & Observability** | `audit_events` (`CASE_CLASSIFIED` or `CASE_RECLASSIFIED`), confidence score, `evidence_refs`. |
| 21 | **Evaluation Metrics** | Classification accuracy ($\ge 90\%$), reclassification trigger accuracy (Scenario 3 = $100\%$), duplicate precision/recall. |

---

### Agent 3: `AGT-BUG` — Autonomous Bug Investigation & Resolution Agent

| # | Attribute | Specification |
|---|---|---|
| 1 | **Agent ID & Name** | `AGT-BUG` — Autonomous Bug Investigation & Resolution Agent |
| 2 | **Purpose** | `[Specified]` (Sec 2.C) Investigate bugs before creating tickets: reproduce defects, inspect authorized logs/DB/APIs/code, diagnose root causes, implement sandboxed fixes, validate via tests, iterate when tests fail, open PRs for review, or escalate thoroughly. |
| 3 | **Responsibilities** | Map expected vs actual behavior; run multi-source diagnostics; detect if issue is actually compliance/config (`reclassification_trigger`); patch `sandbox/` safely; run `pytest`; self-correct on failed tests (Scenario 5); build PR or full escalation packet. |
| 4 | **Explicit Boundaries** | **NEVER** modify production DB, live config, or `backend/` platform files; **NEVER** merge PRs without human approval; max `3` patch attempts (`[Proposed]`) before mandatory escalation. |
| 5 | **Input Schema** | `BugAgentInput` (`case_id`, `working_memory`, `investigation_state`, `prior_patch_attempts[]`, `max_patch_attempts: int = 3`). |
| 6 | **Output Schema** | `BugAgentOutput` (`phase`, `expected_behavior`, `actual_behavior`, `reproduction_status`, `root_cause_hypothesis`, `evidence_refs[]`, `reclassification_trigger`, `proposed_patch: PatchSpec | None`, `test_status`, `pr_summary: str | None`, `escalation_packet: EscalationPacket | None`, `recommended_next_action`). |
| 7 | **Internal Processing Steps** | 1. Retrieve similar `RESOLVED_BUG` + `BUSINESS_RULE` from KB. 2. Run read-only probes (`api_probe`, `log_search`, `db_query_readonly`, `repo_search`, `repo_read`). 3. Attempt reproduction (`reproduce_issue` / failing test). 4. Check if behavior is intentional rule (Scenario 3 -> emit `reclassification_trigger`). 5. Form RCA + propose patch (`apply_patch_sandbox`). 6. Execute `run_tests`. 7. If tests pass -> `create_pr` -> `WAITING_APPROVAL`. 8. If tests fail (Scenario 5) -> `revert_sandbox_changes` -> reflect with `PRM-BUG-003` -> retry if attempts `< 3` else emit complete `ESCALATED` packet. |
| 8 | **Tools Available** | `knowledge_search`, `log_search`, `db_query_readonly`, `api_probe`, `repo_search`, `repo_read`, `reproduce_issue`, `apply_patch_sandbox`, `run_tests`, `revert_sandbox_changes`, `create_pr`, `create_ticket`. |
| 9 | **Tools Not Allowed** | `db_write_prod`, raw `bash`/`shell`, `save_prd_version`, `merge_pr` (human-only). |
| 10 | **System Prompt Reqs** | `PRM-BUG-001`..`004`: cite exact file paths/lines/log IDs from tool outputs only (zero fabricated evidence); check business rules before patching; carefully analyze failed test tracebacks when revising hypothesis. |
| 11 | **Context & Memory** | Needs full `investigations` log, all `prior_patch_attempts` (diffs + test errors so it never repeats the same failed patch!), and relevant `BUSINESS_RULE`s. |
| 12 | **State Variables** | `investigation_id`, `reproduction_status`, `patch_attempt_count`, `last_test_exit_code`, `branch_name`. |
| 13 | **Decision-Making Logic** | Intentional rule discovered -> `RECLASSIFY`. Insufficient reproduction/read-only failure -> ask user OR escalate. Patch passes full sandbox suite -> `create_pr` + `REQUEST_APPROVAL`. Patch fails tests -> revert + analyze failure -> retry up to `3` times -> if still failing or budget hit -> `ESCALATE`. |
| 14 | **Conditions for Success** | Genuine root cause grounded in real tool evidence; passing test suite + clean PR (Scenario 1); compliance detection (Scenario 3); clean rollback + revised hypothesis/escalation when tests fail (Scenario 5). |
| 15 | **Failure Conditions** | Hallucinated file/log evidence; leaving dirty broken git state in sandbox after failed test; repeating identical broken fix; attempting unauthorized edits. |
| 16 | **Retry & Fallback** | Up to `3` distinct hypothesis-driven patch iterations; sandbox `git checkout -- .` guaranteed in `finally` / error handler on failed tests; escalates cleanly with full diagnostics. |
| 17 | **Agent Dependencies** | Receives handoff from `AGT-CLASSIFY`; can trigger `AGT-CLASSIFY` (reclassification); hands PR/tickets to `AGT-FOLLOWUP`; closed fixes feed `AGT-KNOWLEDGE`. |
| 18 | **Communication Protocol** | Tool calls via `tool_runtime`; outputs persisted to `investigations` & `patch_attempts`; SSE events `tool.called`, `tool.result`, `approval.requested`. |
| 19 | **Validation Reqs** | Verify cited files exist in `sandbox/`; verify `run_tests` actually returned exit code `0` in `tool_runtime` before allowing `create_pr` (deterministic enforcement in `orchestrator_engine`!). |
| 20 | **Logging & Observability** | Records every probe, diff, test exit code, stdout snippet, PR URL/branch, and escalation packet in `audit_events` + `patch_attempts`. |
| 21 | **Evaluation Metrics** | Reproduction accuracy, RCA precision, autonomous fix pass rate, Scenario 3 reclassification rate, Scenario 5 clean rollback & escalation rate. |

---

### Agent 4: `AGT-PM` — Autonomous Product Manager Agent

| # | Attribute | Specification |
|---|---|---|
| 1 | **Agent ID & Name** | `AGT-PM` — Autonomous Product Manager Agent |
| 2 | **Purpose** | `[Specified]` (Sec 2.D) Act like a senior PM for feature/enhancement requests: challenge weak solutions, uncover real business impact/dependencies/alternatives/edge cases, maintain a living versioned PRD preserving agreed decisions, surface stakeholder conflicts, secure approval, and create engineering tickets. |
| 3 | **Responsibilities** | Run PM discovery; inspect existing codebase/PRD capabilities; draft/update `PRDSchema`; check conflicts against `prd_decisions`; generate engineering ticket breakdown upon approval. |
| 4 | **Explicit Boundaries** | **NEVER** silently overwrite `ACTIVE` `prd_decisions` or conflicting stakeholder statements; **NEVER** create engineering execution tickets until PRD `status == APPROVED` (`PRODUCT_MANAGER`/`ADMIN` HITL gate). |
| 5 | **Input Schema** | `PMAgentInput` (`case_id`, `working_memory`, `current_prd: PRDSchema | None`, `active_decisions: list[PRDDecision]`, `open_conflicts: list[PRDConflict]`, `new_stakeholder_input`). |
| 6 | **Output Schema** | `PMAgentOutput` (`pm_phase: Literal["DISCOVERY","DRAFTING_PRD","CONFLICT_DETECTED","READY_FOR_APPROVAL","TICKET_BREAKDOWN"]`, `challenges_and_questions[]`, `prd_draft: PRDSchema | None`, `proposed_new_decisions[]`, `detected_conflicts[]`, `proposed_tickets[]`, `recommended_next_action`, `user_reply_markdown`). |
| 7 | **Internal Processing Steps** | 1. Query `knowledge_search` (`HISTORICAL_PRD`, `PRODUCT_DOC`, `BUSINESS_RULE`) and `repo_search` for existing capabilities/dependencies. 2. Evaluate whether user gave a solution without a problem (Scenario 2: "need AI") -> ask challenge/metric questions. 3. Compare new stakeholder input against `active_decisions`; if contradictory -> emit `detected_conflicts[]` (Scenario 4) and DO NOT alter `active_decisions`. 4. Draft/evolve `PRDSchema` with alternatives, edge cases, acceptance criteria, and measurable KPIs. 5. Request HITL `APPROVE_PRD`. 6. Once approved -> generate actionable `tickets`. |
| 8 | **Tools Available** | `knowledge_search`, `repo_search`, `repo_read`, `case_similarity_search`, `save_prd_draft`, `flag_prd_conflict`, `create_ticket`. |
| 9 | **Tools Not Allowed** | `apply_patch_sandbox`, `run_tests`, `create_pr`, `db_query_readonly`. |
| 10 | **System Prompt Reqs** | `PRM-PM-001`..`004`: strictly distinguish user assumptions vs verified facts; always propose $\ge 2$ alternatives (including non-AI baseline when appropriate); verify conflict against every active decision before updating PRD. |
| 11 | **Context & Memory** | Needs all multi-stakeholder messages on the case, `active_decisions`, `open_conflicts`, current PRD version, and historical PRDs. |
| 12 | **State Variables** | `prd_id`, `current_version`, `prd_status`, `open_conflict_count`. |
| 13 | **Decision-Making Logic** | Unanswered problem/metrics/users -> `DISCOVERY` (`ASK_USER`). Contradiction with active decision or another stakeholder -> `CONFLICT_DETECTED` (`CONFLICT_RESOLUTION` pause). Complete PRD with zero open conflicts -> `REQUEST_APPROVAL`. Approved PRD -> `TICKET_BREAKDOWN`. |
| 14 | **Conditions for Success** | Concrete problem & metric framing (Scenario 2); non-silent conflict detection preserving prior agreements (Scenario 4); implementation-ready PRD with testable acceptance criteria. |
| 15 | **Failure Conditions** | Taking "we need AI" at face value and inventing fake ROI metrics; silently dropping Stakeholder A's agreed rule when Stakeholder B asks for the opposite; creating tickets without approval. |
| 16 | **Retry & Fallback** | Pydantic schema repair via `llm_gateway`; deterministic `prd_manager_service` conflict guard serves as second-line safety net blocking overwrites even if LLM misses a diff! |
| 17 | **Agent Dependencies** | Triggered by `AGT-CLASSIFY` (or `AGT-INTAKE` follow-up); hands approved tickets to `AGT-FOLLOWUP`; approved PRDs feed `AGT-KNOWLEDGE`. |
| 18 | **Communication Protocol** | Calls `prd_manager_service` via `orchestrator_engine`; emits SSE `prd.updated`, `conflict.detected`, `approval.requested`. |
| 19 | **Validation Reqs** | `PRDSchema` requires non-empty `problem_statement`, `affected_users`, `alternatives_considered` ($\ge 2$), `acceptance_criteria`, `success_metrics`, and explicit `open_questions` if gaps remain. |
| 20 | **Logging & Observability** | Logs `PRD_VERSION_CREATED`, `PRD_DECISION_ADDED`, `PRD_CONFLICT_DETECTED`, `TICKETS_CREATED` in `audit_events`. |
| 21 | **Evaluation Metrics** | Assumption-challenging rate, unsupported-assumption count (`0`), conflict preservation accuracy (`100%`), PRD completeness rubric score ($\ge 4.2/5$). |

---

### Agent 5: `AGT-FOLLOWUP` — Ownership, Follow-up & Validation Agent

| # | Attribute | Specification |
|---|---|---|
| 1 | **Agent ID & Name** | `AGT-FOLLOWUP` — Ownership, Follow-up & Validation Agent |
| 2 | **Purpose** | `[Specified]` (Sec 2.E) Own requests after PRD/ticket creation until verified closure: monitor status/blockers, chase stakeholders & pending approvals, update requesters, validate delivered fixes, and reopen unsuccessful resolutions. |
| 3 | **Responsibilities** | Draft concise, context-rich follow-up nudges; summarize blockers/dependencies; verify delivered bug fixes via sandbox probes/tests when feasible; query requester for closure confirmation; reopen failed resolutions cleanly. |
| 4 | **Explicit Boundaries** | Cannot close a case unilaterally without requester validation (or configured timeout override `[Proposed]`); capped at `max_followups = 3` (`[Proposed]`) per blocker to avoid spamming users. |
| 5 | **Input Schema** | `FollowupAgentInput` (`case_id`, `trigger_type: Literal["TICKET_STALLED","APPROVAL_PENDING","MISSING_INFO","TICKET_DELIVERED","USER_VALIDATION_RESPONSE"]`, `ticket_state`, `approval_state`, `working_memory`). |
| 6 | **Output Schema** | `FollowupAgentOutput` (`followup_needed: bool`, `target_user_id: UUID`, `channel_message: str`, `requester_update: str | None`, `detected_blockers[]`, `validation_result: Literal["PASS","FAIL","NEEDS_USER_CONFIRM","NOT_APPLICABLE"]`, `recommended_case_status`, `next_followup_hours: int | None`). |
| 7 | **Internal Processing Steps** | 1. Inspect ticket status, blockers, approvals, and history. 2. If `TICKET_DELIVERED` -> run verification (`api_probe`/`run_tests`) if bug + ask original requester via `validate-resolution`. 3. If requester reports still broken -> set `recommended_case_status = REOPENED`. 4. If stalled/blocked -> draft specific nudge naming exact missing detail/approval. |
| 8 | **Tools Available** | `knowledge_search`, `api_probe` (GET-only), `run_tests` (for post-delivery verification), `send_notification`, `update_ticket_status`. |
| 9 | **Tools Not Allowed** | `apply_patch_sandbox`, `create_pr`, `save_prd_version`. |
| 10 | **System Prompt Reqs** | `PRM-FOLLOWUP-001`, `PRM-FOLLOWUP-002`: messages must cite exact ticket/PRD IDs, blockers, and prior decisions; never send generic "checking in" noise. |
| 11 | **Context & Memory** | Full case history, ticket blockers, pending approvals, and prior `followup_tasks` timestamps. |
| 12 | **State Variables** | `followup_attempt_count`, `last_followup_at`, `validation_status`. |
| 13 | **Decision-Making Logic** | If `attempt_count >= 3` (`[Proposed]`) and still blocked -> escalate to `ADMIN`/`PRODUCT_MANAGER`. If `validation_result == FAIL` -> trigger `REOPENED` and route back to `AGT-BUG` / `AGT-PM`. If `PASS` + requester confirms -> `RESOLVED_CLOSED` + invoke `AGT-KNOWLEDGE`. |
| 14 | **Conditions for Success** | Timely actionable nudges; verified post-delivery checks; zero silent premature closures; smooth reopening preserving context. |
| 15 | **Failure Conditions** | Spamming reminders within cooldown window; closing case when symptom persists; forgetting requester updates. |
| 16 | **Retry & Fallback** | If notification adapter fails, logs warning and keeps `followup_tasks` pending for next scheduler cycle (`exponential backoff`). |
| 17 | **Agent Dependencies** | Invoked by `ownership_scheduler` or `validate-resolution` API; triggers `AGT-BUG`/`AGT-PM` on reopen and `AGT-KNOWLEDGE` on closure. |
| 18 | **Communication Protocol** | Posts system/agent messages into `messages` + `NotificationProtocol`. |
| 19 | **Validation Reqs** | Deterministic cooldown check (`now - last_followup_at >= 24h` `[Proposed]`) enforced by `ownership_scheduler`. |
| 20 | **Logging & Observability** | Logs `FOLLOWUP_SENT`, `VALIDATION_PERFORMED`, `CASE_REOPENED`, `CASE_CLOSED` in `audit_events`. |
| 21 | **Evaluation Metrics** | Blocker detection precision, false-closure rate (`0%`), reopening fidelity. |

---

### Agent 6: `AGT-KNOWLEDGE` — Knowledge Curator & Continuous Learning Agent

| # | Attribute | Specification |
|---|---|---|
| 1 | **Agent ID & Name** | `AGT-KNOWLEDGE` — Knowledge Curator & Continuous Learning Agent |
| 2 | **Purpose** | `[Specified]` (Sec 2.F) Turn resolved bugs, approved PRDs, recurring issue trends, business rules, and human feedback corrections into clean, contradiction-checked institutional memory. |
| 3 | **Responsibilities** | Summarize closed cases into structured `RESOLVED_BUG` or `HISTORICAL_PRD` artifacts; convert `human_feedback` into `HUMAN_CORRECTION` rules; scan overlapping existing knowledge items to flag `CONFLICTING` or mark old items `OUTDATED`. |
| 4 | **Explicit Boundaries** | Cannot auto-delete knowledge records (only marks `OUTDATED` with `superseded_by_id`); cannot override `BUSINESS_RULE` items without `ADMIN` approval (`WAITING_APPROVAL`). |
| 5 | **Input Schema** | `KnowledgeAgentInput` (`event_type: Literal["CASE_CLOSED","PRD_APPROVED","FEEDBACK_SUBMITTED","DOC_INGESTED"]`, `source_payload`, `existing_similar_items: list[KnowledgeMatch]`). |
| 6 | **Output Schema** | `KnowledgeAgentOutput` (`distilled_item: KnowledgeDraft | None`, `supersedes_ids: list[UUID]`, `conflicting_ids: list[UUID]`, `requires_admin_review: bool`, `reasoning: str`). |
| 7 | **Internal Processing Steps** | 1. Distill atomic, searchable knowledge summary (symptoms, root cause, fix pattern OR scope, decisions, metrics OR exact AI mistake & rule). 2. Compare against `existing_similar_items`. 3. If newer approved PRD or confirmed correction replaces older doc -> list `supersedes_ids`. 4. If contradictory business rule without clear precedence -> flag `conflicting_ids` + `requires_admin_review=True`. |
| 8 | **Tools Available** | `knowledge_search`, `upsert_knowledge_item` (via `knowledge_service`), `flag_knowledge_conflict`. |
| 9 | **Tools Not Allowed** | `apply_patch_sandbox`, `run_tests`, `create_pr`, `db_query_readonly`, `create_ticket`. |
| 10 | **System Prompt Reqs** | `PRM-KNOWLEDGE-001`: preserve exact error signatures, file paths, and organizational policies; explicitly surface contradictions instead of blending conflicting rules together. |
| 11 | **Context & Memory** | Closed case summary / feedback record + top-5 similar existing `knowledge_items`. |
| 12 | **State Variables** | `knowledge_item_id`, `status` (`ACTIVE|CONFLICTING|OUTDATED`). |
| 13 | **Decision-Making Logic** | `FEEDBACK_SUBMITTED` always creates high-authority `HUMAN_CORRECTION` item (`authority_rank=1.35`). Contradicting `BUSINESS_RULE` requires `ADMIN` review before activation. |
| 14 | **Conditions for Success** | Future similar bugs/requests retrieve distilled lesson in top-3 results; conflicting rules flagged rather than merged silently; outdated info stopped from polluting future prompts. |
| 15 | **Failure Conditions** | Ingesting noisy chat transcripts verbatim; leaving conflicting rules both active silently; overwriting business rules unilaterally. |
| 16 | **Retry & Fallback** | On LLM failure, queues async retry job in `followup_tasks` / background queue without blocking case closure. |
| 17 | **Agent Dependencies** | Triggered by `AGT-FOLLOWUP` (on closure), `AGT-PM` (on PRD approval), or `POST /api/v1/feedback`. |
| 18 | **Communication Protocol** | Invoked asynchronously by `orchestrator_engine` / `knowledge_service`; emits `KNOWLEDGE_UPDATED` or `KNOWLEDGE_CONFLICT_FLAGGED`. |
| 19 | **Validation Reqs** | Non-empty title/content; valid `source_type`; `superseded_by_id` must exist. |
| 20 | **Logging & Observability** | Emits `audit_events` (`KNOWLEDGE_DISTILLED`, `KNOWLEDGE_SUPERSEDED`, `KNOWLEDGE_CONFLICT`). |
| 21 | **Evaluation Metrics** | Retrieval Hit@3 on repeat bugs, outdated-doc suppression rate (`100%`), feedback-repeat error reduction rate. |
