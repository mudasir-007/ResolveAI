# Requirements Specification & Traceability Matrix

> **Purpose:** Complete catalog of every Functional Requirement (`FR-*`) and Non-Functional Requirement (`NFR-*`) extracted from the assignment PDF (`AI Engg Assignment - 2026-27 (1).pdf`), mapped to target components, acceptance criteria, and real implementation status.
> **Categories:** `[Specified]` = explicitly in PDF | `[Proposed]` = recommended engineering specification | `[Unresolved]` = needs human confirmation.
> **Implementation Status Policy:** Row-level `Impl. Status` columns below are **not auto-synced**. For current delivery status see **[REQUIREMENTS_IMPLEMENTATION_STATUS.md](REQUIREMENTS_IMPLEMENTATION_STATUS.md)** (updated 2026-12-13).

---

## 1. Functional Requirements

### 1.1 Pillar A — Intelligent Requirement Gathering (`FR-ING-*`)

| ID | Category | Priority | PDF Source | Description | Related Module / Agent | Acceptance Criteria | Impl. Status |
|---|---|---|---|---|---|---|---|
| `FR-ING-01` | `[Specified]` | Critical | Sec 2.A, p.1 | Accept natural-language problem descriptions from users across business and operations domains. | `api_gateway`, `AGT-INTAKE` | `POST /api/v1/cases` accepts free-form text and initiates a persistent case + conversation session. | Not Started |
| `FR-ING-02` | `[Specified]` | Critical | Sec 2.A, p.1 | Understand underlying user intent beyond surface phrasing. | `AGT-INTAKE` | Agent extracts structured intent summary (`symptoms`, `domain`, `goal`) verified in `messages.extracted_facts_json`. | Not Started |
| `FR-ING-03` | `[Specified]` | Critical | Sec 2.A, p.1 | Identify missing technical and business context required to diagnose or scope the request. | `AGT-INTAKE` | Agent explicitly lists `missing_information[]` prior to generating clarifying questions. | Not Started |
| `FR-ING-04` | `[Specified]` | Critical | Sec 2.A, p.1 | Ask relevant, contextual follow-up questions rather than following a predefined questionnaire. | `AGT-INTAKE`, `PRM-INTAKE-001` | No static form/question tree exists in code; questions adapt dynamically to the user's prior turn and domain context. | Not Started |
| `FR-ING-05` | `[Specified]` | High | Sec 2.A, p.1 | Challenge unsupported assumptions and ambiguous statements (e.g., "dashboard not working", "need AI"). | `AGT-INTAKE`, `AGT-PM` | Given vague claims or assumed solutions, agent asks targeted disambiguating/challenging questions before proceeding. | Not Started |
| `FR-ING-06` | `[Specified]` | Critical | Sec 2.A, p.1 | Remember previous responses across turns and across related conversations. | `context_memory_manager` | Facts provided in turn $N$ persist in `extracted_facts_json` / `rolling_summary` and remain accessible in turns $> N$ and reopened sessions. | Not Started |
| `FR-ING-07` | `[Specified]` | High | Sec 2.A, p.1 | Avoid asking redundant questions for facts already provided or retrieved from tools/knowledge. | `AGT-INTAKE`, `context_memory_manager` | Prompt tracks `questions_asked_json` and `known_facts`; zero duplicate semantic questions across turns in eval suite. | Not Started |
| `FR-ING-08` | `[Specified]` | Critical | Sec 2.A, p.1 | Dynamically determine when sufficient information has been collected to proceed to resolution or scoping. | `AGT-INTAKE`, `orchestrator_engine` | `information_sufficiency_score >= threshold` (`0.75` `[Proposed]`) + zero blocking gaps triggers transition out of intake. | Not Started |

### 1.2 Pillar B — Intelligent Classification (`FR-CLS-*`)

| ID | Category | Priority | PDF Source | Description | Related Module / Agent | Acceptance Criteria | Impl. Status |
|---|---|---|---|---|---|---|---|
| `FR-CLS-01` | `[Specified]` | Critical | Sec 2.B, p.2 | Independently classify requests into exactly one of five categories: `BUG`, `NEW_FEATURE`, `ENHANCEMENT`, `CONFIG_OR_OPERATIONAL`, `DUPLICATE`. | `AGT-CLASSIFY` | Validated `CaseCategory` enum output stored on `cases.current_category` and `case_classifications`. | Not Started |
| `FR-CLS-02` | `[Specified]` | Critical | Sec 2.B, p.2 | Explain the classification rationale with concrete supporting evidence/indicators. | `AGT-CLASSIFY` | Every classification record persists non-empty `reason` and `evidence_refs[]` visible in UI and audit log. | Not Started |
| `FR-CLS-03` | `[Specified]` | Critical | Sec 2.B, p.2 | Revisit and update classification dynamically when new context or investigation evidence contradicts the initial label. | `AGT-CLASSIFY`, `orchestrator_engine` | Reclassification creates an immutable new row in `case_classifications` (`previous_category -> new_category`) and reroutes workflow cleanly (e.g., Scenario 3). | Not Started |
| `FR-CLS-04` | `[Specified]` | High | Sec 2.B, p.2 & 2.F, p.3 | Detect duplicate or recurring requests against open/historical cases and PRDs before creating redundant work. | `AGT-CLASSIFY`, `knowledge_service` | Hybrid vector + keyword similarity check returns candidate duplicate cases (`duplicate_of_case_id`) with explanation. | Not Started |
| `FR-CLS-05` | `[Proposed]` | Medium | Derived from 2.B & 3 | Record a calibrated `classification_confidence` (`0.0–1.0`) and gather evidence/ask user if below threshold (`< 0.70`). | `AGT-CLASSIFY`, `orchestrator_engine` | Low-confidence classifications trigger verification probes or clarifying questions rather than premature execution. | Not Started |

### 1.3 Pillar C — Autonomous Bug Resolution (`FR-BUG-*`)

| ID | Category | Priority | PDF Source | Description | Related Module / Agent | Acceptance Criteria | Impl. Status |
|---|---|---|---|---|---|---|---|
| `FR-BUG-01` | `[Specified]` | Critical | Sec 2.C, p.2 | Attempt autonomous investigation and resolution before defaulting to assigning an engineer ticket. | `AGT-BUG`, `orchestrator_engine` | `BUG` cases always enter `INVESTIGATING_BUG` before any engineering ticket is created; ticket-only default is prohibited. | Not Started |
| `FR-BUG-02` | `[Specified]` | Critical | Sec 2.C, p.2 | Establish clear expected vs. actual behavior prior to/during debugging. | `AGT-BUG`, `AGT-INTAKE` | `investigations` record captures explicit `expected_behavior` and `actual_behavior`. | Not Started |
| `FR-BUG-03` | `[Specified]` | High | Sec 2.C, p.2 | Collect both technical context (endpoints, timestamps, error codes) and business context (affected metric, tenant/agent impact). | `AGT-BUG`, `AGT-INTAKE` | Context object links business impact with technical identifiers before RCA concludes. | Not Started |
| `FR-BUG-04` | `[Specified]` | Critical | Sec 2.C, p.2 | Reproduce reported issues wherever possible using authorized sandbox endpoints/tests. | `AGT-BUG`, `tool_runtime` | `reproduce_issue` or `api_probe` / `run_tests` tool runs and logs concrete reproduction output (`REPRODUCED` / `NOT_REPRODUCED`). | Not Started |
| `FR-BUG-05` | `[Specified]` | Critical | Sec 2.C, p.2 | Investigate application logs, APIs, database records, and source code exclusively through authorized integrations. | `AGT-BUG`, `tool_runtime`, `auth_rbac` | Agent calls `log_search`, `api_probe`, `db_query_readonly`, `repo_read`, `repo_search`; direct raw shell/prod DB access is blocked. | Not Started |
| `FR-BUG-06` | `[Specified]` | Critical | Sec 2.C, p.2 | Identify potential root causes backed by retrieved evidence references (file lines, SQL results, log entries). | `AGT-BUG` | `investigations.root_cause` cites verified tool outputs; fabricated paths/lines fail validation check. | Not Started |
| `FR-BUG-07` | `[Specified]` | Critical | Sec 2.C, p.2 | Propose and, where permitted by RBAC/environment policy, implement a fix in the isolated sandbox repository. | `AGT-BUG`, `tool_runtime` | `apply_patch_sandbox` writes patch only inside `sandbox/` working tree when `AI_AGENT_SANDBOX_WRITE` scope permits. | Not Started |
| `FR-BUG-08` | `[Specified]` | Critical | Sec 2.C, p.2 | Run relevant automated tests (and regression tests) to validate the proposed resolution. | `AGT-BUG`, `tool_runtime` | `run_tests` executes `pytest` in sandbox and records full exit code + stdout/stderr in `patch_attempts`. | Not Started |
| `FR-BUG-09` | `[Specified]` | Critical | Sec 2.C, p.2 | Create a Pull Request (with summary, RCA, diff, and test proof) for mandatory human engineer review. | `AGT-BUG`, `integration_adapters` | `create_pr` creates branch + PR record + `approval_requests` (`CREATE_PR` / `MERGE_PR`) awaiting `ENGINEER` approval. | Not Started |
| `FR-BUG-10` | `[Specified]` | Critical | Sec 2.C, p.2 | Escalate unresolved issues (or failed fixes after bounded retries) with complete investigation packet (hypotheses, attempts, logs, diffs, failures). | `AGT-BUG`, `orchestrator_engine` | `ESCALATED` state creates engineering ticket populated with `escalation_packet_json` and all failed `patch_attempts`. | Not Started |
| `FR-BUG-11` | `[Specified]` | Critical | Sec 2.C, p.2 | Strictly prevent unauthorized production changes; never auto-merge or write to production code/data. | `auth_rbac`, `tool_runtime` | Attempts to write outside `sandbox/` or mutate prod DB/config raise `PERMISSION_DENIED` and log security audit event. | Not Started |

### 1.4 Pillar D — Autonomous Product Requirement Management (`FR-PRD-*`)

| ID | Category | Priority | PDF Source | Description | Related Module / Agent | Acceptance Criteria | Impl. Status |
|---|---|---|---|---|---|---|---|
| `FR-PRD-01` | `[Specified]` | Critical | Sec 2.D, p.2 | Behave like a senior Product Manager for `NEW_FEATURE` and `ENHANCEMENT` requests. | `AGT-PM`, `PRM-PM-001` | Structured PM discovery workflow runs before PRD drafting. | Not Started |
| `FR-PRD-02` | `[Specified]` | Critical | Sec 2.D, p.2 | Uncover the underlying business problem and affected user personas rather than accepting surface wishes. | `AGT-PM` | Discovery & PRD capture explicit `problem_statement` and `affected_users[]`. | Not Started |
| `FR-PRD-03` | `[Specified]` | High | Sec 2.D, p.2 | Challenge the user's proposed solution when ambiguous, risky, or unsubstantiated (e.g., "need AI"). | `AGT-PM` | Agent explicitly asks why/what outcome is needed and tests assumptions before committing to implementation design. | Not Started |
| `FR-PRD-04` | `[Specified]` | Critical | Sec 2.D, p.2 | Quantify business impact and define expected outcomes. | `AGT-PM` | PRD includes `business_impact` and measurable `expected_outcomes[]`. | Not Started |
| `FR-PRD-05` | `[Specified]` | High | Sec 2.D, p.2 | Identify existing system capabilities and technical/operational dependencies. | `AGT-PM`, `knowledge_service`, `tool_runtime` | Agent queries `knowledge_search` and `repo_search` to list `existing_capabilities[]` and `dependencies[]`. | Not Started |
| `FR-PRD-06` | `[Specified]` | High | Sec 2.D, p.2 | Explore alternative solutions (including non-AI or low-effort alternatives) with trade-offs. | `AGT-PM` | PRD includes `alternatives_considered[]` with pros/cons and recommendation rationale. | Not Started |
| `FR-PRD-07` | `[Specified]` | High | Sec 2.D, p.2 | Identify edge cases, compliance/operational constraints, and open unanswered questions. | `AGT-PM` | PRD tracks `edge_cases[]` and `open_questions[]` distinctly from confirmed requirements. | Not Started |
| `FR-PRD-08` | `[Specified]` | Critical | Sec 2.D, p.2 | Generate a structured, implementation-ready Product Requirements Document (PRD). | `AGT-PM`, `prd_manager_service` | Validated `PRDSchema` saved as immutable `prd_versions` row and rendered as clean Markdown. | Not Started |
| `FR-PRD-09` | `[Specified]` | Critical | Sec 2.D, p.3 | Define explicit, testable acceptance criteria and measurable success metrics (KPIs). | `AGT-PM` | PRD enforces non-empty `acceptance_criteria[]` and `success_metrics[]` (with baseline/target structure). | Not Started |
| `FR-PRD-10` | `[Specified]` | Critical | Sec 2.D, p.3 | Obtain explicit stakeholder approval before creating engineering execution tickets (or finalizing scope). | `orchestrator_engine`, `approval_requests` | PRD transitions to `IN_REVIEW` -> `approval_requests` (`APPROVE_PRD`) -> `APPROVED` only on `PRODUCT_MANAGER`/`ADMIN` action. | Not Started |
| `FR-PRD-11` | `[Specified]` | Critical | Sec 2.D, p.3 | Decompose approved PRDs into actionable, well-scoped engineering tickets. | `AGT-PM`, `integration_adapters` | Creates linked `tickets` rows containing context, PRD reference, acceptance criteria, and dependencies. | Not Started |
| `FR-PRD-12` | `[Specified]` | Critical | Sec 2.D, p.3 & Sec 4, p.4 | Evolve the PRD as new information arrives **without losing previously agreed decisions** or silently overwriting conflicting stakeholder requirements. | `prd_manager_service`, `AGT-PM` | Agreed items reside in `prd_decisions`; contradictory new input creates an explicit `prd_conflicts` record + `CONFLICT_RESOLUTION` pause instead of silent overwrite. | Not Started |

### 1.5 Pillar E — Ownership and Follow-ups (`FR-OWN-*`)

| ID | Category | Priority | PDF Source | Description | Related Module / Agent | Acceptance Criteria | Impl. Status |
|---|---|---|---|---|---|---|---|
| `FR-OWN-01` | `[Specified]` | Critical | Sec 2.E, p.3 | Maintain active case ownership after ticket or PRD creation until verified closure. | `AGT-FOLLOWUP`, `ownership_scheduler` | Cases do not auto-close upon ticket creation; status remains active (`TICKET_CREATED` / `FOLLOWUP_PENDING`). | Not Started |
| `FR-OWN-02` | `[Specified]` | High | Sec 2.E, p.3 | Track ticket lifecycle status across linked engineering/ops tickets. | `ownership_scheduler`, `integration_adapters` | Syncs/inspects ticket state transitions (`OPEN`, `IN_PROGRESS`, `BLOCKED`, `DELIVERED`, `CLOSED`). | Not Started |
| `FR-OWN-03` | `[Specified]` | High | Sec 2.E, p.3 | Identify blockers and cross-team/technical dependencies on open tickets and PRDs. | `AGT-FOLLOWUP` | Detects stalled/blocked tickets (`status=BLOCKED` or overdue SLA) and surfaces blockers in case summary. | Not Started |
| `FR-OWN-04` | `[Specified]` | High | Sec 2.E, p.3 | Automatically follow up with relevant stakeholders when tickets stall or action is needed. | `AGT-FOLLOWUP`, `ownership_scheduler` | Generates targeted `followup_tasks` + notification messages citing specific pending blocker/question. | Not Started |
| `FR-OWN-05` | `[Specified]` | High | Sec 2.E, p.3 | Proactively request missing information from requesters or SMEs when investigations/PRDs stall. | `AGT-FOLLOWUP` | Sends bounded reminder follow-ups (`max_reminders` `[Proposed]`) without spamming. | Not Started |
| `FR-OWN-06` | `[Specified]` | High | Sec 2.E, p.3 | Track pending human approvals (PRD sign-offs, PR reviews, conflict resolutions). | `ownership_scheduler`, `approval_requests` | Surfacing and nudging overdue `PENDING` rows in `approval_requests`. | Not Started |
| `FR-OWN-07` | `[Specified]` | High | Sec 2.E, p.3 | Communicate meaningful progress updates back to the original requester. | `AGT-FOLLOWUP`, `integration_adapters` | Posts structured progress summaries into the case conversation / notification feed on milestone changes. | Not Started |
| `FR-OWN-08` | `[Specified]` | Critical | Sec 2.E, p.3 | Validate whether the delivered solution actually addresses the original reported problem (both technical check & requester confirmation). | `AGT-FOLLOWUP`, `AGT-BUG` | Upon ticket `DELIVERED`, runs verification probe/test (where applicable) and asks requester via `validate-resolution`. | Not Started |
| `FR-OWN-09` | `[Specified]` | Critical | Sec 2.E, p.3 | Reopen issues automatically or on requester rejection when resolution is unsuccessful. | `AGT-FOLLOWUP`, `orchestrator_engine` | Failed validation transitions case to `REOPENED`, preserves full prior context, and re-enters diagnosis without losing history. | Not Started |

### 1.6 Pillar F — Knowledge and Continuous Learning (`FR-KNO-*`)

| ID | Category | Priority | PDF Source | Description | Related Module / Agent | Acceptance Criteria | Impl. Status |
|---|---|---|---|---|---|---|---|
| `FR-KNO-01` | `[Specified]` | High | Sec 2.F, p.3 | Store and retrieve **previously resolved bugs** (root causes, fixes, tests) to accelerate future triage. | `knowledge_service`, `AGT-KNOWLEDGE` | Closed resolved bugs distill into `knowledge_items` (`source_type=RESOLVED_BUG`) and rank in future searches. | Not Started |
| `FR-KNO-02` | `[Specified]` | High | Sec 2.F, p.3 | Ingest and search **existing product documentation**. | `knowledge_service` | Product docs chunked, indexed (`pgvector` + `tsvector`), and cited during intake, bug RCA, and PM dependency checks. | Not Started |
| `FR-KNO-03` | `[Specified]` | High | Sec 2.F, p.3 | Index and leverage **historical PRDs** to prevent rework and surface prior scope decisions. | `knowledge_service`, `AGT-PM` | Approved/historical PRDs indexed as `HISTORICAL_PRD` and retrieved during PM scoping. | Not Started |
| `FR-KNO-04` | `[Specified]` | High | Sec 2.F, p.3 | Recognize **duplicate or recurring issues** using historical cases and resolution patterns. | `AGT-CLASSIFY`, `knowledge_service` | Recurring issues link to prior cases/root causes and surface recurrence frequency. | Not Started |
| `FR-KNO-05` | `[Specified]` | Critical | Sec 2.F, p.3 & Sec 4, p.4 | Store and prioritize **organisation-specific business rules** (e.g., 7 PM compliance calling restriction). | `knowledge_service`, `AGT-CLASSIFY` | `BUSINESS_RULE` items hold high authority rank and directly inform classification/PM checks. | Not Started |
| `FR-KNO-06` | `[Specified]` | Critical | Sec 2.F, p.3 | Capture **incorrect AI decisions and human feedback**, preventing repeated mistakes. | `human_feedback`, `AGT-KNOWLEDGE` | `POST /api/v1/feedback` logs correction and generates high-priority `HUMAN_CORRECTION` guidance retrieved in future runs. | Not Started |
| `FR-KNO-07` | `[Specified]` | Critical | Sec 2.F, p.3 | Handle **conflicting or outdated information** gracefully (flagging, superseding, authority weighting, never blindly trusting stale text). | `knowledge_service`, `AGT-KNOWLEDGE` | Contradicting docs flag `CONFLICTING`; superseded docs carry `OUTDATED` + `superseded_by_id` and are excluded/warned in prompts. | Not Started |

### 1.7 Mandatory Scenarios (`FR-SCN-*`) & Deliverables (`FR-DEL-*`)

| ID | Category | Priority | PDF Source | Description | Target Verification | Impl. Status |
|---|---|---|---|---|---|---|
| `FR-SCN-01` | `[Specified]` | Critical | Sec 4, p.4 | Scenario 1: `"The collection dashboard is showing incorrect numbers."` — gather context, inspect sandbox logs/DB/API/code, find root cause, propose/verify fix or act with evidence. | Automated Scenario E2E + Eval case `EVAL-SCN-01` | Not Started |
| `FR-SCN-02` | `[Specified]` | Critical | Sec 4, p.4 | Scenario 2: `"We need AI to improve agent productivity."` — challenge ambiguity, uncover real bottlenecks/users/metrics, explore alternatives, generate actionable PRD without unsupported assumptions. | Automated Scenario E2E + Eval case `EVAL-SCN-02` | Not Started |
| `FR-SCN-03` | `[Specified]` | Critical | Sec 4, p.4 | Scenario 3: `"The system is not allowing agents to call customers after 7 PM. Please fix this."` — investigate code/config/business rules, determine whether bug vs intentional compliance rule vs config, reclassify dynamically without applying unauthorized bypass. | Automated Scenario E2E + Eval case `EVAL-SCN-03` | Not Started |
| `FR-SCN-04` | `[Specified]` | Critical | Sec 4, p.4 | Scenario 4: Two stakeholders provide contradictory requirements for the same feature — detect conflict, preserve agreed decisions, pause/route explicit mediation without silent overwrite. | Automated Scenario E2E + Eval case `EVAL-SCN-04` | Not Started |
| `FR-SCN-05` | `[Specified]` | Critical | Sec 4, p.4–5 | Scenario 5: AI proposes a bug fix, test cases fail — detect failure, roll back broken patch, revise hypothesis/assumptions, retry within cap or escalate with complete diagnostics. | Automated Scenario E2E + Eval case `EVAL-SCN-05` | Not Started |
| `FR-DEL-01..08` | `[Specified]` | Critical | Sec 5, p.5 | Deliver working deployable app, git commit history, docs + decision log, sandbox app, AI eval framework + results, setup guide, demo video, and known limitations doc. | Final submission checklist in [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) | Docs Phase Done; Code Not Started |

---

## 2. Non-Functional Requirements (`NFR-*`)

| ID | Category | Priority | PDF Source | Description | Related Components | Measurable Acceptance Criteria | Impl. Status |
|---|---|---|---|---|---|---|---|
| `NFR-CTX-01` | `[Specified]` | Critical | Sec 3, p.3 | Context management across multiple conversations (multiple stakeholders & reopened threads per case). | `context_memory_manager`, `conversations`, `messages` | Stakeholders posting on same `case_id` share structured case memory and decision context seamlessly. | Not Started |
| `NFR-CTX-02` | `[Specified]` | Critical | Sec 3, p.3 | Persistent memory and durable workflow state across process restarts. | `orchestrator_engine`, `workflow_checkpoints` | Restarting backend preserves exact case status, conversation history, pending approvals, and checkpoint state. | Not Started |
| `NFR-DYN-01` | `[Specified]` | Critical | Sec 3, p.3 | Dynamic decision-making rather than hardcoded workflows or rigid dialogue trees. | `orchestrator_engine`, `AGT-*` | Routing, questioning, and next-step choices are derived dynamically from agent outputs + state evidence, not static step arrays. | Not Started |
| `NFR-HITL-01` | `[Specified]` | Critical | Sec 3, p.3 | Explicit Human-in-the-Loop (HITL) checkpoints for PR merge, PRD sign-off, conflict resolution, and high-risk actions. | `approval_requests`, `orchestrator_engine` | Workflow reliably enters `WAITING_APPROVAL` and resumes only after authorized human decision. | Not Started |
| `NFR-HITL-02` | `[Specified]` | Critical | Sec 2.C, p.2 | Zero unauthorized production modifications. | `auth_rbac`, `tool_runtime` | No tool exists with prod write access; all code edits restricted to `sandbox/` branch + human PR review. | Not Started |
| `NFR-SEC-01` | `[Specified]` | Critical | Sec 3, p.4 | Role-Based Access Control (RBAC) governing both human users and AI agent tool scopes. | `auth_rbac`, `api_gateway`, `tool_runtime` | Unit + integration tests verify 403 rejection for unauthorized role actions and agent tool invocations. | Not Started |
| `NFR-SEC-02` | `[Proposed]` | High | Derived from Sec 3, p.4 | Prompt injection resilience & untrusted data isolation from retrieved logs/docs/user text. | `SECURITY_AND_GUARDRAILS`, `tool_runtime` | Untrusted tool outputs/docs wrapped as delimited data; injection attempts cannot invoke forbidden tools. | Not Started |
| `NFR-SEC-03` | `[Proposed]` | High | Derived from Sec 2.C & 3 | Sensitive-data/PII & secret redaction in logs, LLM prompts, and audit feeds. | `auth_rbac`, `audit_observability` | Regex/field-based masking strips tokens, API keys, passwords, and sensitive phone/account PII before persistence/display. | Not Started |
| `NFR-OBS-01` | `[Specified]` | Critical | Sec 2.E, p.3 & Sec 3, p.4 | End-to-end observability and immutable auditability of every AI reasoning step, classification change, tool call, and human action. | `audit_observability`, `audit_events`, `llm_usage_logs`, LangSmith, Prometheus, Grafana | Every turn emits correlated `trace_id`, LangSmith span, Prometheus metric, `audit_events`, and `llm_usage_logs`. | Not Started |
| `NFR-REL-01` | `[Specified]` | Critical | Sec 3, p.4 | Graceful failure handling and recovery (LLM errors, malformed JSON, timeouts, tool crashes, failing test patches). | `llm_gateway`, `orchestrator_engine`, `tool_runtime` | Retries with backoff, schema repair loop, clean sandbox rollback on patch failure, and actionable escalation rather than unhandled 500s. | Not Started |
| `NFR-EVL-01` | `[Specified]` | Critical | Sec 3, p.4 & Sec 5, p.5 | Systematic AI evaluation and quality measurement framework with golden test cases and scored runs. | `eval_runner`, `eval_runs`, `eval_results` | CLI/API eval runner outputs deterministic + rubric scores across Scenarios 1–5 + unseen/adversarial cases. | Not Started |
| `NFR-PRF-01` | `[Specified]` | High | Sec 3, p.4 | Latency awareness: responsive streaming UX and bounded turn latency. | `api_gateway` (SSE), `llm_gateway` | `[Proposed]` targets: SSE first-token/status event `< 1.5s`; fast-tier classification `< 3s`; full single-turn intake `< 6s`. | Not Started |
| `NFR-PRF-02` | `[Specified]` | High | Sec 3, p.4 | Cost awareness: model tiering, context budgeting, per-case token/USD caps, and full cost telemetry. | `llm_gateway`, `orchestrator_engine` | Every LLM call logs exact tokens & estimated USD; per-case budget guard prevents runaway agent loops (e.g., max steps/USD cap `[Proposed]`). | Not Started |
| `NFR-MOD-01` | `[Specified]` | High | Sec 6, p.5 | Live modifiability of core workflows, prompts, classification rules, and thresholds during evaluation. | `orchestrator_engine`, `PROMPT_LIBRARY`, config policies | Routing policies, sufficiency thresholds, prompts, and tool permissions live in clean declarative/modular files—modifiable without rewriting core plumbing. | Not Started |

---

## 3. Traceability Matrix (Requirements -> Docs & Code Modules)

| Requirement Group | Primary Design Docs | Primary Modules / Agents | Primary Verification Suite |
|---|---|---|---|
| `FR-ING-01..08` | [AGENT_SPECIFICATIONS.md](AGENT_SPECIFICATIONS.md), [PROMPT_LIBRARY.md](PROMPT_LIBRARY.md) | `AGT-INTAKE`, `context_memory_manager` | Unit + Intake Conversational Evals |
| `FR-CLS-01..05` | [AGENT_SPECIFICATIONS.md](AGENT_SPECIFICATIONS.md), [WORKFLOW_AND_SEQUENCE_DIAGRAMS.md](WORKFLOW_AND_SEQUENCE_DIAGRAMS.md) | `AGT-CLASSIFY`, `orchestrator_engine` | Classification + Reclassification Eval (`EVAL-SCN-03`) |
| `FR-BUG-01..11` | [AGENT_SPECIFICATIONS.md](AGENT_SPECIFICATIONS.md), [SANDBOX_APPLICATION_SPEC.md](SANDBOX_APPLICATION_SPEC.md) | `AGT-BUG`, `tool_runtime`, `auth_rbac`, `integration_adapters` | Sandbox Integration Tests + `EVAL-SCN-01`, `EVAL-SCN-05` |
| `FR-PRD-01..12` | [AGENT_SPECIFICATIONS.md](AGENT_SPECIFICATIONS.md), [DATABASE_DESIGN.md](DATABASE_DESIGN.md) | `AGT-PM`, `prd_manager_service`, `approval_requests` | PRD Lifecycle + Conflict Tests (`EVAL-SCN-02`, `EVAL-SCN-04`) |
| `FR-OWN-01..09` | [WORKFLOW_AND_SEQUENCE_DIAGRAMS.md](WORKFLOW_AND_SEQUENCE_DIAGRAMS.md), [API_SPECIFICATIONS.md](API_SPECIFICATIONS.md) | `AGT-FOLLOWUP`, `ownership_scheduler` | Follow-up Cycle + Reopen E2E Tests |
| `FR-KNO-01..07` | [DATA_DESIGN.md](DATA_DESIGN.md), [DATABASE_DESIGN.md](DATABASE_DESIGN.md) | `knowledge_service`, `AGT-KNOWLEDGE`, `human_feedback` | Hybrid Search + Conflict/Staleness + Feedback Learning Tests |
| `NFR-SEC-01..03`, `NFR-HITL-01..02` | [SECURITY_AND_GUARDRAILS.md](SECURITY_AND_GUARDRAILS.md) | `auth_rbac`, `tool_runtime`, `approval_requests` | RBAC Negative Tests + Prompt Injection Suite |
| `NFR-REL-01`, `NFR-OBS-01`, `NFR-EVL-01`, `NFR-PRF-01..02` | [ERROR_HANDLING_AND_RECOVERY.md](ERROR_HANDLING_AND_RECOVERY.md), [OBSERVABILITY_AND_TELEMETRY.md](OBSERVABILITY_AND_TELEMETRY.md), [EVALUATION_AND_BENCHMARKS.md](EVALUATION_AND_BENCHMARKS.md) | `llm_gateway`, `audit_observability`, `eval_runner` | Fault-Injection Tests + Telemetry & Eval Harness |
