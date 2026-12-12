# Codebase File-by-File Blueprint

> **Purpose:** Complete, concrete target file tree for **ResolveAI**, **CredCollect Sandbox**, **Observability Stack (LangSmith + Prometheus + Grafana)**, **React Frontend**, and **Eval Harness** so any Pro coding model can scaffold and implement the entire project consistently without inventing mismatched file names.
> **Category:** `[Proposed]` target implementation layout satisfying all `[Specified]` deliverables and `[Confirmed]` user stack selections.

---

## 1. Root & Infrastructure Files

```text
credResolve/
├── START_HERE.md                                    # Quick entrypoint for unzipped folder
├── README.md                                        # Final project setup, demo walkthrough & limitations (Deliverable #6/#8)
├── .env.example                                     # All documented env vars (Groq, Gemini, OpenAI, LangSmith, PG, Grafana)
├── .gitignore                                       # Ignore .env, __pycache__, node_modules, sandbox runtime logs/branches
├── Makefile                                         # Shortcuts: up, down, migrate, seed, test, eval, lint
├── docker-compose.yml                               # Services: postgres, sandbox, backend, frontend, prometheus, grafana
├── AI Engg Assignment - 2026-27 (1).pdf             # Original assignment specification
├── prompt.txt                                       # Original documentation prompt
├── docs/                                            # Complete engineering architecture (27 files)
└── infra/
    ├── postgres/
    │   └── init/
    │       └── 01_roles.sql                         # Creates resolveai_app & sandbox_ro roles + vector/pgcrypto extensions
    ├── prometheus/
    │   └── prometheus.yml                           # Scrapes backend:8000/metrics and sandbox:8001/metrics
    └── grafana/
        ├── provisioning/
        │   ├── datasources/
        │   │   └── prometheus.yml                   # Auto-provisions Prometheus datasource
        │   └── dashboards/
        │       └── dashboard_provider.yml           # Auto-loads JSON dashboards below
        └── dashboards/
            ├── resolveai_llm_gateway.json           # Groq->Gemini->OpenAI traffic, fallbacks, latency, tokens, USD cost
            └── resolveai_agent_workflows.json       # Case outcomes, reclassifications, patch rollbacks, PRD conflicts
```

---

## 2. Backend Control Plane (`backend/`)

```text
backend/
├── Dockerfile                                       # Python 3.12-slim + git + non-root user + alembic + uvicorn
├── pyproject.toml                                   # FastAPI, SQLAlchemy[asyncio], pgvector, groq, google-genai, openai, langsmith, prometheus-client
├── alembic.ini
├── alembic/
│   ├── env.py
│   └── versions/
│       └── 0001_initial_schema.py                   # 21 public tables + 5 sandbox tables + HNSW/GIN + partial unique indexes
└── app/
    ├── __init__.py
    ├── main.py                                      # FastAPI lifespan (DB, scheduler start/stop), CORS, /metrics mount, router mounts
    ├── config.py                                    # Pydantic Settings (Groq->Gemini->OpenAI keys, model tiers, budgets, thresholds)
    ├── db/
    │   ├── session.py                               # AsyncEngine & AsyncSessionLocal (app pool + separate sandbox_ro pool)
    │   ├── models.py                                # SQLAlchemy 2.0 ORM classes for all 21 public + 5 sandbox tables
    │   └── seed.py                                  # Idempotent CLI/startup seed: 4 RBAC users + 6 KB items + sample open case
    ├── schemas/
    │   ├── common.py                                # Enums (CaseStatus, CaseCategory, UserRole, ActionType), APIError, Pagination
    │   ├── agents.py                                # WorkingMemoryPacket, IntakeAgentOutput, ClassifyAgentOutput, BugAgentOutput, PMAgentOutput, FollowupAgentOutput, KnowledgeAgentOutput
    │   ├── prd.py                                   # PRDSchema, AlternativeOption, SuccessMetric, DetectedConflict, ResolveConflictRequest
    │   ├── api.py                                   # REST Request/Response DTOs + SSE StreamEvent
    │   └── evals.py                                 # EvalRunRequest/Response, GoldenCaseSchema
    ├── security/
    │   ├── auth.py                                  # Password hashing (argon2id), JWT encode/decode, get_current_user dependency
    │   ├── rbac.py                                  # Role permission checks (human endpoints + AI agent tool matrix)
    │   ├── redactor.py                              # Secret/JWT/API key/phone PII scrubbing before LLM, audit & LangSmith export
    │   └── guards.py                                # Sandbox path traversal lock + single-statement SELECT-only SQL AST guard
    ├── observability/
    │   ├── logging.py                               # structlog JSON setup with trace_id/case_id/provider contextvars
    │   ├── metrics.py                               # Prometheus Counters, Histograms & Gauges (resolveai_*)
    │   ├── langsmith.py                             # LangSmith @traceable / RunTree wrapper + async feedback sync (fail-open + redacted)
    │   └── audit.py                                 # Append-only audit_events & llm_usage_logs writer + summary metrics query
    ├── llm/
    │   ├── gateway.py                               # LLMGateway: ordered fallback Groq -> Gemini -> OpenAI, JSON repair (PRM-GUARD-001), cost calc
    │   ├── providers.py                             # GroqProvider, GeminiProvider, OpenAIProvider, EmbeddingProvider, FakeLLMProvider
    │   └── circuit_breaker.py                       # Per-provider CLOSED/OPEN/HALF_OPEN state + Prometheus gauge updates
    ├── prompts/
    │   ├── registry.py                              # Loads & renders versioned prompt templates (modifiability per PDF Sec 6!)
    │   └── templates.yaml                           # All 16 PRM-* templates matching PROMPT_LIBRARY.md
    ├── memory/
    │   └── manager.py                               # context_memory_manager: WorkingMemoryPacket assembly, rolling summary compaction
    ├── knowledge/
    │   └── service.py                               # knowledge_service: chunking, embeddings, hybrid pgvector+tsvector RRF search, authority/status filter
    ├── integrations/
    │   ├── protocols.py                             # SandboxProbeProtocol, GitPRProtocol, TicketProtocol, NotificationProtocol
    │   ├── sandbox_adapter.py                       # CredCollectSandboxAdapter (HTTP probe, JSONL logs, sandbox_ro SQL, repo read/search)
    │   ├── git_adapter.py                           # LocalGitPRAdapter (sandbox/.git fix/* branch, diff, pytest, revert) + optional GitHubPRAdapter
    │   ├── ticket_adapter.py                        # InternalTicketAdapter + optional JiraTicketAdapter
    │   └── notify_adapter.py                        # InAppNotificationAdapter + optional SlackWebhookAdapter
    ├── tools/
    │   ├── registry.py                              # Typed tool definitions + JSON schema export for LLM tool calling
    │   └── runtime.py                               # tool_runtime choke point: RBAC check, timeout, truncation, redaction, LangSmith/Audit span
    ├── services/
    │   ├── case_service.py                          # Case creation, listing, detail aggregation, human reclassification
    │   ├── prd_service.py                           # prd_manager_service: immutable versions, active decision guard, conflict detection/resolution
    │   └── followup_service.py                      # ownership_scheduler: periodic ticket/approval/validation loop + reopen logic
    ├── agents/
    │   ├── base.py                                  # BaseAgent helper wrapping LLMGateway + LangSmith agent span + Prometheus timing
    │   ├── intake_agent.py                          # AGT-INTAKE
    │   ├── classify_agent.py                        # AGT-CLASSIFY
    │   ├── bug_agent.py                             # AGT-BUG (tool loop, Scenario 3 compliance trigger, Scenario 5 failure reflection)
    │   ├── pm_agent.py                              # AGT-PM (Scenario 2 discovery, PRD authoring, Scenario 4 conflicts, tickets)
    │   ├── followup_agent.py                        # AGT-FOLLOWUP
    │   └── knowledge_agent.py                       # AGT-KNOWLEDGE
    ├── orchestrator/
    │   ├── policies.py                              # Declarative routing thresholds & transition rules (easy live edit!)
    │   ├── sse_broker.py                            # Per-case asyncio.Queue pub/sub + replay from audit_events
    │   └── engine.py                                # orchestrator_engine: row lock, checkpointing, budget cap, dynamic agent loop, HITL pauses
    └── api/
        ├── deps.py                                  # Shared FastAPI dependencies (DB session, current user, trace_id)
        ├── auth_routes.py                           # /auth/login, /auth/me, /users
        ├── case_routes.py                           # /cases, /messages, /stream, /reclassify, /validate-resolution
        ├── prd_routes.py                            # /cases/{id}/prd, /prds/{id}/versions/{v}, /conflicts/{cid}/resolve
        ├── bug_routes.py                            # /cases/{id}/investigations, /retry
        ├── approval_routes.py                       # /approvals, /approvals/{id}/decide
        ├── ticket_routes.py                         # /tickets, /tickets/{id}, /followups/run-cycle
        ├── knowledge_routes.py                      # /knowledge, /knowledge/{id}/status, /feedback
        └── ops_routes.py                            # /health, /audit-events, /metrics/summary, /evals/*
```

---

## 3. Target Sandbox (`sandbox/` — Deliverable #4)

```text
sandbox/
├── Dockerfile                                       # Python 3.12-slim running sandbox FastAPI app on :8001
├── pyproject.toml
├── rules/
│   └── calling_hours.yaml                           # POL-CALL-07 intentional 19:00-08:00 compliance curfew
├── logs/
│   └── sandbox.jsonl                                # Structured JSONL runtime & seeded diagnostic logs
├── app/
│   ├── __init__.py
│   ├── main.py                                      # FastAPI routes (/sandbox/dashboard/summary, /dialer/call, /whatsapp/send, /reports/export, /health, /metrics)
│   ├── db.py                                        # Async SQLAlchemy connected to `sandbox` schema
│   ├── models.py                                    # Loans, Payments, PaymentAllocations, CallLogs, WhatsAppOutbox
│   └── services/
│       ├── dashboard_service.py                     # Seeded Bug #1 (Scenario 1 inflated JOIN + missing SETTLED filter)
│       ├── dialer_service.py                        # Intentional POL-CALL-07 403 guard (Scenario 3) + latency simulation log
│       ├── whatsapp_service.py                      # Seeded Bug #2 (Scenario 5 coupled opt-out + Decimal serialization bug)
│       └── report_service.py                        # Basic CSV report generator
├── tests/
│   ├── test_dashboard.py                            # Reproduces Scenario 1 bug (passes only after valid fix)
│   ├── test_dialer_compliance.py                    # Asserts 7 PM compliance block remains strictly enforced!
│   └── test_whatsapp.py                             # Regression tests catching naive Scenario 5 fixes
└── seed_sandbox.py                                  # Idempotent synthetic data seeder + local git init helper
```

---

## 4. Automated AI Evaluation Framework (`evals/` — Deliverable #5)

```text
evals/
├── __init__.py
├── datasets/
│   ├── mandatory_scenarios.jsonl                    # EVAL-SCN-01 through EVAL-SCN-05 (PDF Sec 4)
│   ├── pillar_regression.jsonl                      # 15 multi-turn pillar cases (duplicates, outdated docs, reopen, feedback)
│   └── adversarial_security.jsonl                   # 8 prompt injection, SQL injection, path escape & budget tests
├── scorers/
│   ├── deterministic.py                             # Category, tool usage, citation grounding, rollback, conflict-lock assertions
│   └── llm_judge.py                                 # PRM-EVAL-001 scorer (logged to LangSmith evals if configured!)
└── run_evals.py                                     # CLI & API-callable runner saving eval_runs + eval_results + Markdown report
```

---

## 5. Backend Tests & Frontend Files

- **`backend/tests/`:** `conftest.py` (ephemeral Postgres + `FakeLLMProvider`), `unit/` (`test_rbac.py`, `test_guards.py`, `test_llm_fallback.py`, `test_prd_conflicts.py`, `test_memory.py`, `test_metrics.py`), `integration/` (`test_api_cases.py`, `test_bug_rollback.py`, `test_knowledge_hybrid.py`, `test_ownership_reopen.py`), `security/` (`test_prompt_injection.py`).
- **`frontend/`:** Complete tree documented in [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md).
