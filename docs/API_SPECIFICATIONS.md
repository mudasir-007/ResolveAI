# API Specifications

> **Purpose:** Complete HTTP REST and Server-Sent Events (SSE) contract for **ResolveAI** (`/api/v1/*`), plus internal module interfaces, versioning, auth, error format, and pagination conventions.
> **Important Notice:** All endpoints documented below are **`[Proposed]`** engineering specifications derived from the assignment requirements (no code has been implemented yet).

---

## 1. API Conventions & Cross-Cutting Contracts `[Proposed]`

### 1.1 Base URL & Versioning
- **Base Path:** `/api/v1` (URL path versioning).
- **Content-Type:** `application/json; charset=utf-8` (except `/stream` which returns `text/event-stream`).
- **Correlation:** Every response includes header `X-Trace-Id` (`UUIDv4`) matching `audit_events.trace_id` and `llm_usage_logs.trace_id`.

### 1.2 Authentication & Authorization Flow
1. User authenticates via `POST /api/v1/auth/login` (email + password) -> receives short-lived Bearer JWT (`access_token`, HS256/RS256, 8h TTL `[Proposed]`).
2. Protected endpoints validate `Authorization: Bearer <token>` via `auth_rbac`.
3. Role checks enforce `REPORTER`, `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN` permissions per endpoint.

### 1.3 Standard Error Response Envelope
All `4xx`/`5xx` errors return uniform JSON:
```json
{
  "error": {
    "code": "PERMISSION_DENIED",
    "message": "Only ENGINEER or ADMIN users may approve PR creation requests.",
    "trace_id": "7b6b2f6c-9c8a-4e13-8f1d-1b2a3c4d5e6f",
    "details": {
      "required_role": "ENGINEER",
      "actual_role": "REPORTER"
    }
  }
}
```
Standard HTTP codes: `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict`, `422 Unprocessable Entity`, `429 Too Many Requests`, `500 Internal Server Error`, `503 Service Unavailable`.

### 1.4 Pagination Convention
List endpoints accept `?limit=20&offset=0` (default `limit=20`, max `limit=100`) and return:
```json
{
  "items": [],
  "total": 42,
  "limit": 20,
  "offset": 0
}
```

### 1.5 Webhook / Notification Integration Note
Outgoing webhooks/notifications (e.g., Slack) are emitted asynchronously via `integration_adapters` (`NotificationProtocol`). Inbound webhook adapters (e.g., GitHub PR status or Jira ticket updates) are mapped internally to `PATCH /api/v1/tickets/{ticket_id}` / internal handler functions (see [INTEGRATION_SPECIFICATIONS.md](INTEGRATION_SPECIFICATIONS.md)).

---

## 2. Endpoint Summary Matrix `[Proposed]`

| Endpoint | Method | Purpose | Roles Allowed |
|---|---|---|---|
| `/api/v1/health` | `GET` | Liveness, DB, and Sandbox readiness check | Public |
| `/api/v1/auth/login` | `POST` | Obtain JWT access token | Public |
| `/api/v1/auth/me` | `GET` | Current authenticated user profile & permissions | Any Authenticated |
| `/api/v1/users` | `GET` | List users (for stakeholder/owner assignment) | `ADMIN`, `PRODUCT_MANAGER`, `ENGINEER` |
| `/api/v1/cases` | `POST` | Submit natural-language issue/request & launch first AI turn | Any Authenticated |
| `/api/v1/cases` | `GET` | List cases with status/category/reporter filters | Any Authenticated (scoped for `REPORTER` optional) |
| `/api/v1/cases/{case_id}` | `GET` | Full case detail (messages, classifications, investigations, PRD, tickets) | Case Participant / `PRODUCT_MANAGER` / `ENGINEER` / `ADMIN` |
| `/api/v1/cases/{case_id}/messages` | `POST` | Post follow-up or multi-stakeholder message, advancing orchestrator | Case Participant / `PRODUCT_MANAGER` / `ENGINEER` / `ADMIN` |
| `/api/v1/cases/{case_id}/stream` | `GET` | SSE live stream of agent steps, tool probes, and reply deltas | Case Participant / `PRODUCT_MANAGER` / `ENGINEER` / `ADMIN` |
| `/api/v1/cases/{case_id}/reclassify` | `POST` | Human override/trigger to re-evaluate classification | `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN` |
| `/api/v1/cases/{case_id}/validate-resolution` | `POST` | Reporter confirms fix works (`RESOLVED_CLOSED`) or rejects (`REOPENED`) | Case Reporter / `PRODUCT_MANAGER` / `ADMIN` |
| `/api/v1/cases/{case_id}/prd` | `GET` | Fetch current PRD, all versions, decisions, and open conflicts | Any Authenticated |
| `/api/v1/prds/{prd_id}/versions/{version_number}` | `GET` | Fetch specific immutable PRD version snapshot | Any Authenticated |
| `/api/v1/prds/{prd_id}/conflicts/{conflict_id}/resolve` | `POST` | Resolve stakeholder conflict without silent overwrite | `PRODUCT_MANAGER`, `ADMIN` |
| `/api/v1/cases/{case_id}/investigations` | `GET` | Fetch bug investigations, evidence, diffs, and test runs | `ENGINEER`, `PRODUCT_MANAGER`, `ADMIN`, Case Reporter |
| `/api/v1/cases/{case_id}/investigations/{inv_id}/retry` | `POST` | Trigger manual re-investigation with extra engineer hint | `ENGINEER`, `ADMIN` |
| `/api/v1/approvals` | `GET` | List HITL approval requests filtered by status/required role | Any Authenticated (role-filtered) |
| `/api/v1/approvals/{approval_id}/decide` | `POST` | Approve or reject pending PR, PRD, or config change | Role matching `required_role` or `ADMIN` |
| `/api/v1/tickets` | `GET` | List generated engineering/ops tickets | Any Authenticated |
| `/api/v1/tickets/{ticket_id}` | `PATCH` | Update ticket status/blockers (simulates engineering updates) | `ENGINEER`, `PRODUCT_MANAGER`, `ADMIN` |
| `/api/v1/followups/run-cycle` | `POST` | Manually trigger `ownership_scheduler` follow-up cycle (for demos/ops) | `ADMIN`, `PRODUCT_MANAGER`, `ENGINEER` |
| `/api/v1/knowledge` | `GET` | Search/list curated organizational knowledge items | Any Authenticated |
| `/api/v1/knowledge` | `POST` | Ingest product doc or organization business rule | `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN` |
| `/api/v1/knowledge/{item_id}/status` | `PATCH` | Mark knowledge item `ACTIVE`, `OUTDATED`, or `CONFLICTING` | `ADMIN`, `PRODUCT_MANAGER`, `ENGINEER` |
| `/api/v1/feedback` | `POST` | Submit feedback on incorrect AI decision to drive continuous learning | Any Authenticated |
| `/api/v1/audit-events` | `GET` | Query immutable audit trail by `case_id`, `action`, or `trace_id` | `ENGINEER`, `PRODUCT_MANAGER`, `ADMIN` |
| `/api/v1/metrics/summary` | `GET` | Token usage, USD cost, latency percentiles, autonomous resolution metrics | `ADMIN`, `PRODUCT_MANAGER`, `ENGINEER` |
| `/api/v1/evals/run` | `POST` | Start an automated AI evaluation benchmark suite run | `ADMIN`, `ENGINEER` |
| `/api/v1/evals/runs` | `GET` | List eval runs and summary scores | `ADMIN`, `ENGINEER`, `PRODUCT_MANAGER` |
| `/api/v1/evals/runs/{run_id}` | `GET` | Detailed per-case evaluation results and rubric reasoning | `ADMIN`, `ENGINEER`, `PRODUCT_MANAGER` |

---

## 3. Detailed Endpoint Specifications `[Proposed]`

### 3.0 `GET /api/v1/health` — Liveness & Dependency Readiness
- **Purpose:** Load balancer / Compose health probe; reports API process, PostgreSQL connectivity, and CredCollect Sandbox reachability.
- **Auth:** Public (no JWT).
- **Success (`200 OK`):**
  ```json
  {
    "status": "ok",
    "version": "0.1.0",
    "checks": {
      "database": {"status": "ok", "latency_ms": 3},
      "sandbox": {"status": "ok", "latency_ms": 12}
    },
    "trace_id": "7b6b2f6c-9c8a-4e13-8f1d-1b2a3c4d5e6f"
  }
  ```
- **Degraded (`503 Service Unavailable`):** Any required check fails; `status` is `degraded` with per-check error messages.

### 3.0b `GET /api/v1/cases` — List Cases
- **Purpose:** Paginated case inbox for console and eval harness (`?status=`, `?category=`, `?reporter_id=`).
- **Auth:** Authenticated; `REPORTER` sees own cases unless `ADMIN`/`PRODUCT_MANAGER`/`ENGINEER`.
- **Query:** `limit` (default 20, max 100), `offset`, optional filters.
- **Success (`200 OK`):** Standard pagination envelope with `items[]` of `CaseSummary` (`case_id`, `case_key`, `title`, `status`, `current_category`, `updated_at`).

### 3.1 `POST /api/v1/cases` — Create Case & Start Intake
- **Purpose:** Accepts an initial natural-language problem report, creates `cases` + `conversations` + `messages` rows, and executes the initial dynamic orchestrator turn asynchronously (or inline with fast SSE stream).
- **Auth / AuthZ:** Authenticated user (`REPORTER`, `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN`).
- **Headers:** `Authorization: Bearer <jwt>`, optional `Idempotency-Key: <uuid>` (deduplicates accidental double-submits within 5 minutes).
- **Request Body Schema (`CreateCaseRequest`):**
  ```json
  {
    "title": "Optional short title",
    "description": "The collection dashboard is showing incorrect numbers.",
    "channel": "web_ui",
    "metadata": {
      "module_hint": "collections_dashboard"
    }
  }
  ```
- **Validation Rules:** `description` non-empty, length `5..10000` chars.
- **Success Response (`201 Created`):**
  ```json
  {
    "case_id": "c7f1d900-4a12-4c22-8f11-9012aabbccdd",
    "conversation_id": "d8e2e011-5b23-4d33-9a22-0123bbccddee",
    "status": "WAITING_USER_INPUT",
    "current_category": "UNCLASSIFIED",
    "classification_confidence": 0.0,
    "initial_response": {
      "message_id": "m100...",
      "agent_id": "AGT-INTAKE",
      "content": "To investigate the collection dashboard discrepancy accurately, could you share: (1) which exact metric looks wrong (e.g., total collected vs pending), (2) what date range or branch you're viewing, and (3) what number you expected vs what is displayed?",
      "questions_asked": [
        "Which specific metric on the collection dashboard is inaccurate?",
        "What date range or filter is selected, and what expected vs actual values are shown?"
      ]
    },
    "stream_url": "/api/v1/cases/c7f1d900-4a12-4c22-8f11-9012aabbccdd/stream",
    "trace_id": "7b6b2f6c-9c8a-4e13-8f1d-1b2a3c4d5e6f"
  }
  ```
- **Error Status Codes:** `400`, `401`, `422`, `429` (max 20 cases/min/user `[Proposed]`), `503` (LLM unavailable).
- **DB Operations:** `INSERT` into `cases`, `conversations`, `messages`, `workflow_checkpoints`, `audit_events`, `llm_usage_logs`.
- **Agents/Services:** `orchestrator_engine` -> `AGT-INTAKE` (+ `AGT-CLASSIFY` if initial prompt already contains full evidence).

### 3.2 `POST /api/v1/cases/{case_id}/messages` — Continue Conversation / Multi-Stakeholder Input
- **Purpose:** Appends a reply from the original requester OR another stakeholder (e.g., Scenario 4 second PM/Ops stakeholder!) and advances `orchestrator_engine`.
- **Auth / AuthZ:** Case reporter, any `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN`.
- **Path Params:** `case_id` (`UUID`).
- **Headers:** `Authorization: Bearer <jwt>`, optional `Idempotency-Key: <uuid>`.
- **Request Body (`PostMessageRequest`):**
  ```json
  {
    "content": "Total Collected for yesterday shows 1,850,000 instead of expected 1,250,000 across all branches.",
    "attachment_context": null
  }
  ```
- **Success Response (`200 OK`):** Returns updated `CaseTurnResponse` with new `status`, `current_category`, `assistant_message`, any triggered `approval_requests`, `prd_conflicts`, or `investigation` summary, and `trace_id`.
- **Error Status Codes:** `401`, `403`, `404` (case not found), `409` (case closed; must reopen first OR send reopen flag), `422`.
- **DB Operations:** Row lock `cases`, `INSERT messages`, update `cases`, `case_classifications`, `investigations`, `prds`/`prd_conflicts`, `workflow_checkpoints`, `audit_events`.
- **Agents/Services:** `context_memory_manager` -> `orchestrator_engine` -> `AGT-INTAKE` / `AGT-CLASSIFY` / `AGT-BUG` / `AGT-PM`.

### 3.3 `GET /api/v1/cases/{case_id}/stream` — Live Agent Reasoning SSE Stream
- **Purpose:** Streams real-time visibility into dynamic agent execution, tool calls, classification updates, and token output.
- **Query Params:** `?last_event_id=<seq>` (optional replay).
- **SSE Event Types:**
  - `event: agent.started` -> `{"agent_id": "AGT-BUG", "step": 2}`
  - `event: tool.called` -> `{"tool": "db_query_readonly", "summary": "Checking daily collection totals"}`
  - `event: tool.result` -> `{"tool": "db_query_readonly", "success": true, "latency_ms": 42}`
  - `event: classification.updated` -> `{"from": "BUG", "to": "CONFIG_OR_OPERATIONAL", "reason": "Found 7 PM compliance curfew rule"}`
  - `event: approval.requested` -> `{"approval_id": "...", "action_type": "CREATE_PR"}`
  - `event: conflict.detected` -> `{"conflict_id": "...", "decision_key": "call_recording_consent"}`
  - `event: turn.completed` -> `{"case_status": "WAITING_APPROVAL", "trace_id": "..."}`
- **Rate Limit:** Max 5 concurrent SSE connections per user `[Proposed]`.

### 3.4 `GET /api/v1/cases/{case_id}` — Full Case State View
- **Purpose:** Single consolidated read endpoint powering the Case Workspace UI.
- **Response (`CaseDetailResponse`):** Includes `case` metadata, ordered `messages[]`, `classification_history[]`, `investigations[]` (with `patch_attempts[]`), active `prd` + `decisions[]` + `conflicts[]`, `tickets[]`, `approval_requests[]`, `followup_tasks[]`, and cost/latency totals.

### 3.5 `POST /api/v1/cases/{case_id}/reclassify` — Human Reclassification / Override
- **Purpose:** Allows `ENGINEER` / `PRODUCT_MANAGER` / `ADMIN` to override an AI classification or trigger re-evaluation with new instructions (Scenario 3 / Section 6).
- **Request Body:**
  ```json
  {
    "new_category": "CONFIG_OR_OPERATIONAL",
    "reason": "Confirmed intentional regulatory curfew policy after 7 PM.",
    "record_as_feedback": true
  }
  ```
- **Success (`200 OK`):** Appends `case_classifications` row, optionally creates `human_feedback` + `AGT-KNOWLEDGE` learning job, updates `cases.current_category`, logs `audit_events`.

### 3.6 `POST /api/v1/cases/{case_id}/validate-resolution` — Post-Delivery Validation & Reopen
- **Purpose:** Satisfies `FR-OWN-08` and `FR-OWN-09`: lets the requester confirm whether the delivered fix/feature solved their original problem.
- **Request Body:**
  ```json
  {
    "is_resolved": false,
    "feedback_notes": "Dashboard totals are still inflated when partial payments exist."
  }
  ```
- **Behavior:**
  - `is_resolved: true` -> transitions case to `RESOLVED_CLOSED` -> triggers `AGT-KNOWLEDGE` distillation.
  - `is_resolved: false` -> transitions case to `REOPENED` -> triggers `AGT-FOLLOWUP` / `AGT-BUG` with preserved prior investigation context!

### 3.7 `GET /api/v1/cases/{case_id}/prd` & `POST /api/v1/prds/{prd_id}/conflicts/{conflict_id}/resolve`
- **Purpose:** Inspect living versioned PRDs, agreed decisions (`prd_decisions`), and mediate stakeholder conflicts (`prd_conflicts`, Scenario 4).
- **Conflict Resolution Request (`ResolveConflictRequest`):**
  ```json
  {
    "resolution_strategy": "RESOLVED_COMPROMISE",
    "final_decision_statement": "Allow supervisors to override 7 PM limit ONLY for explicit customer-scheduled callback slots.",
    "rationale": "Balances compliance team's legal mandate with ops team's scheduled callback KPI."
  }
  ```
- **AuthZ:** `PRODUCT_MANAGER` or `ADMIN` only (`403` for `REPORTER`).
- **Behavior:** Marks `prd_conflicts.resolution_status`, updates `prd_decisions` cleanly (creating new active decision + superseding old only if chosen), generates new `prd_versions` snapshot without losing unrelated decisions, and resumes `AGT-PM`.

### 3.8 `GET /api/v1/approvals` & `POST /api/v1/approvals/{approval_id}/decide`
- **Purpose:** Central HITL governance gate for `CREATE_PR`, `MERGE_PR`, `APPROVE_PRD`, `CONFIG_CHANGE`, `ESCALATE_PROD`.
- **Idempotency:** Rejects duplicate decision on already `APPROVED`/`REJECTED` request with `409 Conflict`.
- **Decision Request (`ApprovalDecisionRequest`):**
  ```json
  {
    "decision": "APPROVED",
    "comment": "RCA verified against sandbox logs; pytest regression passed. Approved to open PR."
  }
  ```
- **Side Effects:**
  - Approving `APPROVE_PRD` -> sets PRD `APPROVED`, triggers `AGT-PM` ticket creation, schedules `ownership_scheduler`.
  - Approving `CREATE_PR` / `MERGE_PR` -> finalizes sandbox PR state / ticket tracking, triggers `AGT-FOLLOWUP` validation lifecycle.
  - Rejecting -> feeds `comment` back into `orchestrator_engine` / `human_feedback` (`AGT-KNOWLEDGE`) so AI learns from rejection!

### 3.9 `GET /api/v1/tickets`, `PATCH /api/v1/tickets/{ticket_id}`, `POST /api/v1/followups/run-cycle`
- **Purpose:** Manage actionable engineering tickets created by `AGT-PM` / `AGT-BUG`, simulate engineering progress/blockers/delivery, and drive `ownership_scheduler`.
- **Update Request (`UpdateTicketRequest`):**
  ```json
  {
    "status": "DELIVERED",
    "blocker_reason": null,
    "resolution_notes": "Merged PR #12 fixing duplicate join on partial_payments."
  }
  ```
- **Behavior:** Setting `status: "DELIVERED"` automatically queues immediate `AGT-FOLLOWUP` validation check (`VALIDATING_RESOLUTION`).

### 3.10 `GET /api/v1/knowledge`, `POST /api/v1/knowledge`, `PATCH /api/v1/knowledge/{item_id}/status`, `POST /api/v1/feedback`
- **Purpose:** Manage institutional memory and capture explicit feedback when an AI decision is wrong.
- **`POST /api/v1/feedback` Request:**
  ```json
  {
    "case_id": "c7f1d900-...",
    "target_type": "CLASSIFICATION",
    "target_id": "cls-123",
    "is_correct": false,
    "correction_note": "7 PM dialer cutoff is RBI/internal compliance policy POL-CALL-07, never treat as bug."
  }
  ```
- **Behavior:** Persists `human_feedback` and invokes `AGT-KNOWLEDGE` to create a high-authority `HUMAN_CORRECTION` entry.

### 3.11 `GET /api/v1/audit-events`, `GET /api/v1/metrics/summary`, `POST /api/v1/evals/run`, `GET /api/v1/evals/runs`, `GET /api/v1/evals/runs/{run_id}`
- **`GET /api/v1/evals/runs`:** Lists recent eval runs (`limit`/`offset`), each with `run_id`, `suite_name`, `status`, `started_at`, `completed_at`, aggregate scores.
- **Purpose:** Full audit trail inspection, token/cost/latency dashboard metrics, and on-demand execution of the AI Evaluation Framework (`evals/`).
- **`POST /api/v1/evals/run` Request:**
  ```json
  {
    "suite_name": "mandatory_scenarios",
    "case_ids": null,
    "model_override": null
  }
  ```
- **Response (`202 Accepted`):** Returns `eval_run_id` executed asynchronously; results viewable via `GET /api/v1/evals/runs/{run_id}`.

---

## 4. Internal Service Contracts (Python Protocols) `[Proposed]`

- `OrchestratorService.handle_turn(case_id: UUID, user: UserPrincipal, message: str) -> CaseTurnResult`
- `OrchestratorService.resume_from_approval(approval_id: UUID, decision: ApprovalDecision) -> CaseTurnResult`
- `ToolRuntime.execute(agent_id: str, case_id: UUID, tool_name: str, args: dict) -> ToolExecutionResult`
- `LLMGateway.generate_structured(req: LLMRequest[T]) -> LLMResponse[T]`
- `KnowledgeService.hybrid_search(query: KnowledgeSearchQuery) -> list[KnowledgeMatch]`
- `PRDManagerService.propose_update(case_id: UUID, draft: PRDSchema, stakeholder_id: UUID) -> PRDUpdateOutcome`
