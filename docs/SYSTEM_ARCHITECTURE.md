# System Architecture (Implementation-Level Module Specification)

> **Purpose:** Deep implementation-level specification of every software module in **ResolveAI** (`[Proposed]`), cleanly distinguishing deterministic software modules from AI agents (documented in [AGENT_SPECIFICATIONS.md](AGENT_SPECIFICATIONS.md)), plus architectural rationale and trade-off analysis.

---

## 1. Proposed Repository & Code Directory Layout

```text
credResolve/
├── docs/                           # Complete engineering documentation (this package)
├── backend/                        # ResolveAI Control Plane (Python 3.12 + FastAPI)
│   ├── app/
│   │   ├── main.py                 # FastAPI lifespan, middleware, router mounting
│   │   ├── config.py               # Pydantic Settings (env vars, budgets, thresholds)
│   │   ├── api/                    # api_gateway: REST routes + SSE stream endpoint
│   │   ├── security/               # auth_rbac: JWT, RBAC rules, redactor, path guard
│   │   ├── orchestrator/           # orchestrator_engine: state graph, checkpoints, loop guard
│   │   ├── agents/                 # AGT-* wrappers & declarative routing policy
│   │   ├── memory/                 # context_memory_manager: hydration, summarization
│   │   ├── knowledge/              # knowledge_service: chunking, hybrid pgvector+BM25 search
│   │   ├── tools/                  # tool_runtime: typed tool schemas, sandbox wrappers
│   │   ├── services/               # prd_manager_service, ownership_scheduler, case_service
│   │   ├── llm/                    # llm_gateway: provider clients, JSON repair, cost ledger
│   │   ├── observability/          # audit_observability: audit_events, structlog, metrics
│   │   ├── integrations/           # integration_adapters: Sandbox, Git/GitHub, Ticket/Jira, Notify
│   │   ├── db/                     # SQLAlchemy 2.0 async engine, ORM models, Alembic migrations
│   │   └── schemas/                # Shared Pydantic v2 DTOs & Agent IO schemas
│   ├── tests/                      # Backend unit, integration, RBAC, and API tests
│   └── pyproject.toml
├── frontend/                       # React 19 + TypeScript + Vite + Tailwind Console
│   ├── src/
│   │   ├── api/                    # Typed REST & SSE client
│   │   ├── pages/                  # CaseWorkspace, ApprovalsQueue, PRDs, SandboxViewer, Audit, Evals
│   │   ├── components/             # StreamTracePanel, ConflictResolver, PRDVersionDiff, CitationTag
│   │   └── stores/                 # Auth & live stream state
│   └── package.json
├── sandbox/                        # CredCollect Sandbox (Deliverable #4 - Target App)
│   ├── app/                        # Seeded FastAPI CRM/Collections/Dialer service + intentional bugs
│   ├── rules/                      # Explicit business/compliance rules (e.g. 7 PM calling curfew)
│   ├── logs/                       # Runtime structured JSONL logs
│   ├── tests/                      # Pytest suite (for reproduction + Scenario 5 regression catches)
│   └── .git/                       # Isolated local Git repository for safe branch & PR creation
├── evals/                          # AI Evaluation Framework (Deliverable #5)
│   ├── datasets/                   # Golden test cases (Scenarios 1-5 + unseen/adversarial)
│   ├── scorers/                    # Deterministic & LLM-as-judge evaluators
│   └── run_evals.py                # CLI runner storing results in eval_runs / eval_results
├── infra/                          # Postgres init SQL, Prometheus config, Grafana provisioning & dashboards
└── docker-compose.yml              # Full stack: postgres, sandbox, backend, frontend, prometheus, grafana
```
*(For the complete file-by-file manifest of every path, export, and responsibility, see [CODEBASE_FILE_BLUEPRINT.md](CODEBASE_FILE_BLUEPRINT.md).)*

---

## 2. Architectural Design Philosophy & Live-Modification Readiness

`[Specified]` PDF Section 3 & 6 mandate:
- Dynamic decision-making rather than hardcoded workflows.
- Ability to **modify a core workflow during a live evaluation discussion**.
- Clear thinking from first principles rather than heavy opaque frameworks.

`[Proposed]` How this architecture achieves that:
1. **Declarative Policy & Prompt Decoupling:** Workflow transition policies (`orchestrator/policies.py` or YAML), sufficiency thresholds, retry caps, RBAC tool permissions (`security/policies.py`), and versioned prompt templates (`prompts/`) are pure data/config separate from infrastructure plumbing. Changing classification escalation behavior or adding a new approval gate takes editing one declarative rule rather than refactoring framework internals.
2. **Deterministic Guardrails Around Probabilistic Agents:** LLMs decide *what* to investigate, ask, or propose; deterministic Python enforces *RBAC*, *schema validity*, *token/step budgets*, *immutable decision protection*, *rollback on test failure*, and *HITL approval gates*.
3. **Checkpoint-Driven Resumability:** Every step writes a `workflow_checkpoints` snapshot so crashes, server restarts, or `WAITING_APPROVAL` pauses resume at the exact node without losing reasoning or duplicating side effects.

---

## 3. Detailed Module Specifications `[Proposed]`

### Module 1: `api_gateway` (`backend/app/api/`)
- **Purpose:** External HTTP/SSE boundary for the frontend console and evaluation/automation clients.
- **Responsibilities:** Request schema validation, authentication extraction, rate limiting, SSE streaming of live orchestrator events, uniform error envelope mapping.
- **Inputs:** HTTP JSON requests, Bearer JWT, path/query params.
- **Outputs:** Typed JSON responses (`APIResponse`), SSE event streams (`text/event-stream`).
- **Internal Logic:** Stateless FastAPI routers delegating immediately to `case_service` / `orchestrator_engine`. `POST /cases/{id}/messages` opens an execution trace (`trace_id`), triggers an async turn (or background task linked to SSE pub/sub queue), and streams incremental `StreamEvent` objects (`asyncio.Queue` keyed by `case_id`).
- **Dependencies:** `auth_rbac`, `orchestrator_engine`, `prd_manager_service`, `eval_runner`, `audit_observability`.
- **State Management:** Stateless; SSE subscriber queues held in-memory per active connection with replay from `audit_events` on reconnect.
- **Communication Interfaces:** REST JSON + SSE (`/api/v1/*`, see [API_SPECIFICATIONS.md](API_SPECIFICATIONS.md)).
- **Failure Scenarios:** Client SSE disconnect (clean queue unsubscribe without aborting backend turn), validation error (`422`), rate-limit breach (`429`).
- **Scaling:** Move SSE pub/sub from `asyncio.Queue` to Redis Pub/Sub if scaling horizontally past 1 backend replica.
- **Security:** Mandatory JWT auth (except `/health` and `/auth/login`), CORS allowlist, request size caps, no raw stack traces in production responses.

### Module 2: `auth_rbac` (`backend/app/security/`)
- **Purpose:** Enforces identity, role-based access control for humans and AI agents, filesystem/SQL boundaries, and sensitive-data redaction.
- **Responsibilities:** JWT verification, role-permission matrix enforcement, tool-level authorization checks prior to execution, secret/PII scrubbing.
- **Inputs:** User credentials/JWT, proposed `ToolCallRequest(agent_id, tool_name, args)`, raw strings for logging/prompting.
- **Outputs:** Authenticated `UserPrincipal`, `AuthorizationDecision(allowed, reason)`, sanitized strings.
- **Internal Logic:**
  - Human roles: `REPORTER`, `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN`.
  - Agent capability profiles: `AI_AGENT_READ` (default read tools), `AI_AGENT_SANDBOX_WRITE` (only `AGT-BUG` for `apply_patch_sandbox` + `create_pr` inside `sandbox/`), `AI_AGENT_PM_WRITE` (`AGT-PM` for PRD drafts/tickets, never code).
  - Path canonicalization (`Path.resolve().is_relative_to(SANDBOX_ROOT)`) blocks `..` traversal or edits to `backend/`.
  - SQL AST/keyword check enforces `SELECT`-only against `sandbox_ro` DB user.
- **Dependencies:** `users` table, `audit_observability`.
- **State Management:** Stateless policy lookup.
- **Failure Scenarios:** Forged/expired JWT (`401`), unauthorized role or forbidden tool invocation (`403` + high-severity `audit_events` log).
- **Security:** Fail-closed default—any unrecognized tool, path, or SQL verb is rejected.

### Module 3: `orchestrator_engine` (`backend/app/orchestrator/`)
- **Purpose:** Dynamic control plane coordinating agents, state transitions, checkpoints, budgets, HITL gates, and reclassification loops.
- **Responsibilities:** Evaluates case state and agent recommendations; dispatches next agent dynamically; enforces max iterations/cost/time; manages `WAITING_USER_INPUT`, `WAITING_APPROVAL`, and `CONFLICT_RESOLUTION` pauses; handles retries and escalation.
- **Inputs:** `CaseTurnInput(case_id, user_id, message)` or `ResumeEvent(case_id, approval_id/conflict_id)`.
- **Outputs:** Updated `CaseState`, persisted `workflow_checkpoints`, emitted `StreamEvent`s, final assistant message / action summary.
- **Internal Logic:**
  1. Load `cases` row, run agents/tools outside a long DB transaction, then commit state with `WHERE id = :id AND version = :expected` (increment `version`); retry on conflict when two stakeholders post concurrently.
  2. Hydrate context via `context_memory_manager`.
  3. Execute dynamic loop (`while steps < MAX_CASE_STEPS_PER_TURN and case.cost_usd_total < MAX_CASE_COST_USD`):
     - Ask declarative routing policy + current state which agent runs next (`AGT-INTAKE` -> `AGT-CLASSIFY` -> `AGT-BUG` / `AGT-PM`).
     - Inspect agent's structured `recommended_next_action` (`ASK_USER`, `RECLASSIFY`, `CONTINUE_INVESTIGATION`, `REQUEST_APPROVAL`, `ESCALATE`, `COMPLETE`).
     - Intercept hard boundaries: if `AGT-BUG` reports policy/config indicator -> immediately route back to `AGT-CLASSIFY`; if `AGT-PM` detects decision conflict -> force `CONFLICT_RESOLUTION` pause; if `AGT-BUG` tests fail -> enforce rollback + retry counter check before allowing retry or escalation.
     - Persist checkpoint after every step!
- **Dependencies:** `context_memory_manager`, `AGT-*`, `prd_manager_service`, `audit_observability`, `workflow_checkpoints`.
- **State Management:** Persistent DB state + checkpoints (`workflow_checkpoints`).
- **Failure Scenarios:** Infinite agent loop (stopped by `MAX_STEPS_PER_TURN = 8` `[Proposed]`), budget exhaustion (graceful partial escalation), concurrent stakeholder POSTs (serialized via row lock, Scenario 4 conflict detection runs safely).
- **Scaling:** Async non-blocking I/O; horizontally scalable once SSE pub/sub is externalized because all state lives in Postgres.

### Module 4: `context_memory_manager` (`backend/app/memory/`)
- **Purpose:** Maintains accurate multi-turn and multi-conversation memory without overflowing context windows or forgetting earlier agreements.
- **Responsibilities:** Builds bounded prompt context packets (`WorkingMemoryPacket`) containing rolling thread summary, recent verbatim turns, cumulative extracted structured facts, previously asked questions (to prevent redundancy), active PRD decisions, and prior investigation findings.
- **Inputs:** `case_id`, target `agent_id`, token budget limit (`max_context_tokens`).
- **Outputs:** `WorkingMemoryPacket` (Pydantic model).
- **Internal Logic:** Keeps last $K$ verbatim messages (`K=10` `[Proposed]`), summarizes older turns incrementally when message count crosses threshold, merges `extracted_facts_json` monotonically (flagging contradictions rather than silently overwriting), and injects `questions_asked_json` so `AGT-INTAKE` never repeats answered questions.
- **Dependencies:** `conversations`, `messages`, `cases`, `prd_decisions`, `investigations`, `llm_gateway` (for summarization).
- **Failure Scenarios:** Summarizer failure falls back to deterministic truncation preserving structured facts & decisions (never drops `prd_decisions` or `questions_asked`).

### Module 5: `knowledge_service` (`backend/app/knowledge/`)
- **Purpose:** Institutional memory & hybrid retrieval engine powering Pillar F (past bugs, product docs, historical PRDs, duplicates, business rules, human corrections, outdated/conflicting info).
- **Responsibilities:** Document ingestion, semantic chunking, embedding generation, hybrid search (Reciprocal Rank Fusion over `pgvector` cosine similarity + Postgres `tsvector` BM25/rank), authority & freshness weighting, contradiction/staleness surfacing.
- **Inputs:** `KnowledgeSearchQuery(query, source_types?, include_outdated=False, top_k=8)` or `KnowledgeIngestItem`.
- **Outputs:** Ranked `KnowledgeMatch[]` including `authority_rank`, `status` (`ACTIVE|CONFLICTING|OUTDATED`), and `superseded_by_id`.
- **Internal Logic:**
  - Authority ranking `[Proposed]`: `HUMAN_CORRECTION` (1.35x) > `BUSINESS_RULE` (1.30x) > `RESOLVED_BUG` (1.15x) > `HISTORICAL_PRD` (1.05x) > `PRODUCT_DOC` (1.0x).
  - Outdated items (`status=OUTDATED`) are excluded by default (`0.0` score) or returned only with an explicit `[DEPRECATED - SUPERSEDED]` badge so AI never follows stale specs.
  - Conflicting items return paired warnings prompting agent verification/escalation.
- **Dependencies:** `knowledge_items` table, `llm_gateway` (embeddings).
- **Scaling:** HNSW index on `pgvector` + GIN index on `tsvector` handles tens of thousands of chunks in `< 30ms`.

### Module 6: `tool_runtime` (`backend/app/tools/`)
- **Purpose:** Safe, observable execution gateway for all AI tool calls.
- **Responsibilities:** Registers typed Pydantic tool definitions, enforces RBAC scopes via `auth_rbac`, executes with strict timeout & output truncation, catches exceptions into structured `ToolResult`, logs every call to `audit_events`.
- **Inputs:** `agent_id`, `case_id`, `tool_name`, `raw_arguments_dict`.
- **Outputs:** `ToolExecutionResult(success, data, truncated, latency_ms, error_code)`.
- **Internal Logic:** Validates args with tool's Pydantic schema -> checks `auth_rbac.authorize_tool(agent_id, tool_name, args)` -> runs async tool with `asyncio.wait_for(timeout=tool.timeout_s)` -> truncates huge outputs (`MAX_TOOL_OUTPUT_CHARS = 12000` `[Proposed]`) -> runs PII/secret redactor -> emits `tool.called` / `tool.result` SSE & audit events.
- **Security:** Never executes shell strings via `shell=True`; `run_tests` and `git` tools pass explicit argument arrays (`subprocess_exec`) with fixed working directory `SANDBOX_REPO_PATH`.

### Module 7: `prd_manager_service` (`backend/app/services/prd_service.py`)
- **Purpose:** Guarantees PRD integrity, immutable versioning, decision preservation, and conflict detection (Pillar D & Scenario 4).
- **Responsibilities:** Creates/evolves PRD versions, commits agreed decisions into `prd_decisions`, compares new stakeholder requirements against active `prd_decisions`, creates `prd_conflicts` entries when contradictions arise, coordinates approval transitions.
- **Inputs:** Draft `PRDSchema` from `AGT-PM`, incoming stakeholder claim, conflict resolution choice.
- **Outputs:** `PRDVersion`, `PRDConflict[]`, `PRDDecision[]`.
- **Internal Logic:** Before writing a new `prd_version`, checks every modified field/decision against `ACTIVE` rows in `prd_decisions`. If a stakeholder alters an already agreed decision without an explicit resolution workflow, **blocks overwrite**, creates a `prd_conflicts` row, sets PRD status to `CONFLICT`, and routes case to `CONFLICT_RESOLUTION`.
- **Failure Scenarios:** Concurrent edits prevented by transactional row locking (`prds`).

### Module 8: `ownership_scheduler` (`backend/app/services/followup_service.py`)
- **Purpose:** Enforces Pillar E ("responsibility does not end after creating a ticket or PRD").
- **Responsibilities:** Periodic scanning of open tickets, pending approvals, unanswered info requests, and newly delivered tickets; dispatches `AGT-FOLLOWUP` to draft contextual follow-ups or run post-delivery verification; reopens failed resolutions.
- **Inputs:** Scheduled timer tick or manual `POST /api/v1/followups/run-cycle`.
- **Outputs:** Created `followup_tasks`, conversation messages, notification dispatches, ticket/case status updates.
- **Internal Logic:** Scans:
  1. `tickets` where `status=BLOCKED` or `sla_due_at < now()` and cooldown elapsed -> invoke `AGT-FOLLOWUP`.
  2. `approval_requests` where `status=PENDING` and age `> reminder_hours` -> nudge approver.
  3. `tickets` where `status=DELIVERED` and validation pending -> run sandbox verification (if bug) + send requester confirmation prompt (`validate-resolution`).
- **Failure Scenarios:** Cooldown (`followup_cooldown_hours = 24` `[Proposed]`) and `max_followups = 3` prevent endless spam loops.

### Module 9: `llm_gateway` (`backend/app/llm/`)
- **Purpose:** Reliable, low-latency, cost-aware gateway implementing the **`[Confirmed]` ordered fallback chain: Groq (Primary) -> Gemini (Fallback 1) -> OpenAI (Fallback 2)**.
- **Responsibilities:** Tier routing (`FAST` vs `REASONING`), ordered cross-provider failover on `429`/timeout/`5xx`/circuit-open, dedicated embedding routing (`Gemini`/`OpenAI` since Groq does not serve vector embeddings), structured JSON validation, single-retry schema repair (`PRM-GUARD-001`), token & USD cost calculation, and LangSmith/Prometheus telemetry emission.
- **Inputs:** `LLMRequest(agent_id, prompt_id, messages, response_schema, tier, case_id)`.
- **Outputs:** `LLMResponse(parsed_model, raw_text, provider, model_name, input_tokens, output_tokens, cost_usd, latency_ms, fallback_used)`.
- **Internal Logic:** Attempts primary **Groq** first (`FAST` or `REASONING` model); on transient error, rate limit (`429`), or open circuit breaker, seamlessly falls back to **Gemini**, then **OpenAI**, incrementing `resolveai_llm_fallback_total`. If Pydantic validation fails, performs 1 automatic repair call (`PRM-GUARD-001`); opens per-provider circuit breaker after `5` consecutive errors (`30s` half-open cooldown).

### Module 10: `audit_observability` (`backend/app/observability/`)
- **Purpose:** Unified telemetry plane combining **LangSmith + Prometheus + Grafana + PostgreSQL audit logs** (`[Confirmed]`, detailed in [OBSERVABILITY_AND_TELEMETRY.md](OBSERVABILITY_AND_TELEMETRY.md)).
- **Responsibilities:** Wraps agent/LLM/tool traces in LangSmith `@traceable` runs (fail-open, redacted); exposes Prometheus `GET /metrics` (`resolveai_*` metrics for Grafana dashboards); writes append-only `audit_events` and `llm_usage_logs`; emits correlated `structlog` JSON logs.
- **Security:** Enforces `auth_rbac.redact_sensitive()` BEFORE sending payloads to LangSmith or persisting audit rows; DB role lacks `UPDATE`/`DELETE` privilege on `audit_events`.

### Module 11: `integration_adapters` (`backend/app/integrations/`)
- **Purpose:** Decouples business logic from concrete external providers.
- **Interfaces (Python `Protocol`s):**
  - `SandboxProbeProtocol` (`query_logs`, `query_db_readonly`, `probe_http`, `read_file`, `search_code`)
  - `GitPRProtocol` (`create_branch`, `apply_patch`, `run_tests`, `create_pull_request`, `revert_changes`)
  - `TicketProtocol` (`create_ticket`, `get_ticket`, `update_ticket`)
  - `NotificationProtocol` (`send_message`)
- **Implementations:** Local self-contained defaults (`CredCollectSandboxAdapter`, `LocalGitPRAdapter`, `InternalTicketAdapter`, `InAppNotificationAdapter`) + optional `GitHubAdapter`, `JiraAdapter`, `SlackWebhookAdapter` toggled purely via env configuration.

### Module 12: `eval_runner` (`evals/`)
- **Purpose:** Standalone and API-invocable AI evaluation framework (Deliverable #5).
- **Responsibilities:** Executes golden scenarios (Scenarios 1–5 + unseen/adversarial suites) against `orchestrator_engine` and individual agents; computes deterministic assertions (classification match, tool invoked, test exit code, conflict flagged, zero unauthorized writes) + LLM-as-judge rubric scores (question quality, hallucination/grounding, PM rigor); persists runs to `eval_runs` & `eval_results`.

### Module 13: `frontend` (`frontend/src/`)
- **Purpose:** Clean, diagnostic-first UI showcasing autonomous reasoning, HITL controls, PRD evolution, and audit transparency (full component spec in [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md)).
- **Views:**
  1. **Case Workspace:** Multi-turn chat + live SSE Reasoning & Tool Execution Timeline + live Classification badge (with confidence & history drawer).
  2. **PRD & Conflicts Studio:** Structured PRD view, version diff selector, immutable Agreed Decisions sidebar, inline Stakeholder Conflict Mediation cards.
  3. **Investigation & PR Inspector:** Reproduction proof, RCA evidence links, diff viewer, pytest output viewer, PR approval card.
  4. **Ownership & Approvals Queue:** Pending HITL approvals, open engineering tickets, blockers, follow-up history, resolution validation prompt.
  5. **Knowledge, Audit & Evals Console:** Search/ingest knowledge items, submit AI feedback corrections, inspect full `audit_events` + token/USD cost metrics, trigger/view Eval runs.

---

## 4. Alternative Architectural Approaches & Trade-Offs

*(Formalized further in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md).)*

| Decision Area | Chosen Approach `[Proposed]` | Alternative A | Alternative B | Rationale & Trade-Off |
|---|---|---|---|---|
| **Agent Framework** | Custom explicit Python typed orchestrator + direct structured tool calling | LangGraph | CrewAI / AutoGen | Custom orchestrator keeps workflow policies 100% transparent, trivial to modify live (Sec 6), avoids framework magic, directly honors PDF's *"how you solve the problem, not how many frameworks you use"*. Trade-off: ~200 extra lines of loop/checkpoint code vs faster clarity. |
| **Database & Vector Store** | Single PostgreSQL 16 + `pgvector` | Postgres + separate Qdrant/Pinecone | SQLite + ChromaDB | Single ACID Postgres ensures case state, PRD decisions, audit events, and vector knowledge commit consistently with zero sync lag and simple Docker setup. |
| **Sandbox Target** | Dedicated local FastAPI `CredCollect Sandbox` + local Git + `pytest` | Pure mocked Python tool outputs | External GitHub + production staging app | Mocked tools cannot genuinely demonstrate Scenario 5 failing tests or real SQL/log/code RCA; external GitHub introduces network flakiness during live eval. Local sandbox gives 100% real execution with zero external fragility. |
| **Frontend Streaming** | REST + Server-Sent Events (SSE) | WebSockets | Polling | SSE works natively over standard HTTP, auto-reconnects cleanly, requires zero bidirectional socket state for simple push streams. |
