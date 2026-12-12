# System Blueprint

> **Purpose:** Complete structural blueprint of **ResolveAI** (`[Proposed]` platform name), covering system boundaries, component topology, data flows, execution lifecycle, deployment topology, and external integrations.
> **Categories:** `[Specified]` = mandated in assignment PDF | `[Proposed]` = architectural design recommendation.

---

## 1. Overall System Structure

**ResolveAI** `[Proposed]` uses a **modular, single-deployable backend + reactive web console + isolated target sandbox** architecture designed specifically for:
1. Dynamic multi-agent decision-making without hardcoded dialogue scripts (`[Specified]`).
2. Strict separation between the **Control Plane (ResolveAI Platform)** and the **Target Application Plane (`CredCollect Sandbox`)** so AI tools operate exclusively through authorized, auditable integration boundaries (`[Specified]`).
3. Durable PostgreSQL-backed state, memory, hybrid vector/keyword knowledge retrieval, and auditability (`[Proposed]`).
4. Rapid live modification of policies, prompts, and routing logic during evaluation (`[Specified]`).

---

## 2. High-Level Architecture Diagram `[Proposed]`

```mermaid
flowchart TB
    subgraph Users["Human Users and Stakeholders"]
        U_REP["Reporter - Business / Ops"]
        U_PM["Product Manager"]
        U_ENG["Software Engineer"]
        U_ADM["Platform Admin"]
    end

    subgraph Frontend["Web Console - React + TypeScript + Vite"]
        UI_CHAT["Case Chat and SSE Stream View"]
        UI_PRD["PRD Diff and Conflict Resolver"]
        UI_HITL["Approvals and Tickets Queue"]
        UI_OBS["Audit Trace and Eval Dashboard"]
    end

    subgraph Platform["ResolveAI Backend - FastAPI + Python 3.12"]
        MOD_API["api_gateway - REST + SSE"]
        MOD_AUTH["auth_rbac - Policy and Redaction"]
        MOD_ORCH["orchestrator_engine - Dynamic State Machine"]
        MOD_MEM["context_memory_manager - Multi-Turn Memory"]
        MOD_KNOW["knowledge_service - Hybrid Vector + BM25"]
        MOD_PRD["prd_manager_service - Versioning and Conflicts"]
        MOD_OWN["ownership_scheduler - Async Follow-ups"]
        MOD_TOOL["tool_runtime - Sandboxed Tool Executor"]
        MOD_LLM["llm_gateway - Tiered Model Router"]
        MOD_OBS["audit_observability - Immutable Telemetry"]
        MOD_INT["integration_adapters - Git / Ticket / Notify"]

        subgraph Agents["Specialized AI Agents"]
            AGT1["AGT-INTAKE"]
            AGT2["AGT-CLASSIFY"]
            AGT3["AGT-BUG"]
            AGT4["AGT-PM"]
            AGT5["AGT-FOLLOWUP"]
            AGT6["AGT-KNOWLEDGE"]
        end
    end

    subgraph Data["Persistent Storage - PostgreSQL 16 + pgvector"]
        DB_TX["Cases, Conversations, PRDs, Tickets, Approvals"]
        DB_VEC["knowledge_items - Vector + tsvector"]
        DB_LOG["audit_events and llm_usage_logs"]
    end

    subgraph External["Authorized Targets, Model APIs and Observability"]
        EXT_LLM["LLM Fallback Chain - Groq -> Gemini -> OpenAI"]
        EXT_LS["LangSmith Tracing"]
        EXT_PROM["Prometheus + Grafana"]
        EXT_SBX["CredCollect Sandbox - Logs, APIs, Read-Only DB, Repo, Pytest"]
        EXT_EXT["Optional External Adapters - GitHub / Jira / Slack"]
    end

    Users --> Frontend
    Frontend -->|"HTTPS REST + SSE"| MOD_API
    MOD_API --> MOD_AUTH
    MOD_AUTH --> MOD_ORCH
    MOD_ORCH --> MOD_MEM
    MOD_ORCH --> MOD_PRD
    MOD_ORCH --> Agents
    Agents --> MOD_LLM
    Agents --> MOD_TOOL
    Agents --> MOD_KNOW
    MOD_OWN --> MOD_ORCH
    MOD_TOOL --> MOD_AUTH
    MOD_TOOL --> MOD_INT
    MOD_LLM --> EXT_LLM
    MOD_INT --> EXT_SBX
    MOD_INT --> EXT_EXT
    MOD_ORCH --> DB_TX
    MOD_MEM --> DB_TX
    MOD_PRD --> DB_TX
    MOD_KNOW --> DB_VEC
    MOD_OBS --> DB_LOG
    MOD_ORCH --> MOD_OBS
    MOD_TOOL --> MOD_OBS
    MOD_LLM --> MOD_OBS
    MOD_OBS -->|"Redacted Spans"| EXT_LS
    MOD_OBS -->|"GET /metrics"| EXT_PROM
```

---

## 3. Major Components & Responsibilities

### 3.1 Platform Software Modules (Non-AI Deterministic Core) `[Proposed]`

| Component | Primary Responsibilities | Key Dependencies |
|---|---|---|
| `api_gateway` | Exposes REST `/api/v1/*` endpoints and SSE streaming; validates request payloads via Pydantic; enforces rate limits and correlation IDs. | `auth_rbac`, `orchestrator_engine` |
| `auth_rbac` | Authenticates JWT users, enforces user & agent RBAC policies, validates tool scope boundaries (`sandbox/` path lock, read-only SQL), redacts secrets/PII. | `users` table |
| `orchestrator_engine` | Owns the dynamic case lifecycle; loads persisted checkpoints; selects next agent dynamically from policy + confidence + evidence state; enforces budgets & HITL pauses. | `context_memory_manager`, `llm_gateway`, `AGT-*`, `workflow_checkpoints` |
| `context_memory_manager` | Hydrates multi-turn and multi-stakeholder thread history, structured facts, asked questions, and rolling summaries into compact agent prompts. | `conversations`, `messages` |
| `knowledge_service` | Manages document ingestion, embeddings, hybrid RRF search (`pgvector` + PostgreSQL `tsvector`), source authority weighting, contradiction/outdated flags. | `knowledge_items`, `llm_gateway` (embeddings) |
| `tool_runtime` | Single choke point for AI tool calls; validates args, checks RBAC, enforces timeouts/sandbox limits, parses/sanitizes outputs, writes telemetry. | `auth_rbac`, `integration_adapters`, `audit_observability` |
| `prd_manager_service` | Persists immutable `prd_versions`, extracts/protects `prd_decisions`, detects contradictory stakeholder claims (`prd_conflicts`), manages PRD approvals. | `prds`, `prd_versions`, `prd_decisions`, `prd_conflicts` |
| `ownership_scheduler` | Background async loop running periodic SLA scans, pending approval nudges, missing-info reminders, post-delivery validation checks, and case reopening. | `tickets`, `followup_tasks`, `approval_requests`, `AGT-FOLLOWUP` |
| `llm_gateway` | Ordered provider fallback (**Groq -> Gemini -> OpenAI** `[Confirmed]`), tier selection (`FAST` vs `REASONING`), dedicated embedding routing (`Gemini`/`OpenAI`), structured JSON validation & repair, circuit breaker, token/USD tracking. | Groq, Gemini, OpenAI, `audit_observability` |
| `audit_observability` | Emits side-by-side telemetry: **LangSmith** `@traceable` spans, **Prometheus** `/metrics`, **Grafana**-ready metrics, `structlog` JSON logs, plus append-only `audit_events` & `llm_usage_logs`. | `audit_events`, `llm_usage_logs`, LangSmith, Prometheus |
| `integration_adapters` | Abstract adapter layer (`GitAdapter`, `TicketAdapter`, `NotificationAdapter`, `SandboxProbeAdapter`) enabling seamless swap between local sandbox and external SaaS. | `CredCollect Sandbox` / GitHub / Jira / Slack |
| `eval_runner` | Runs offline & API-triggered golden benchmarks (`evals/`), executes LLM-as-judge + deterministic checks, compares regressions. | `llm_gateway`, `orchestrator_engine`, `eval_runs` |

### 3.2 Specialized AI Agents `[Proposed]`
*(Detailed 21-point specifications for each agent live in [AGENT_SPECIFICATIONS.md](AGENT_SPECIFICATIONS.md).)*

1. **`AGT-INTAKE` (Requirement Gathering Agent):** Conducts dynamic, non-scripted clarifying dialogue, extracts facts, challenges vague premises, tracks sufficiency.
2. **`AGT-CLASSIFY` (Classification & Re-evaluation Agent):** Performs explainable 5-way classification (`BUG`, `NEW_FEATURE`, `ENHANCEMENT`, `CONFIG_OR_OPERATIONAL`, `DUPLICATE`) and dynamically reclassifies when new evidence contradicts prior labels.
3. **`AGT-BUG` (Autonomous Bug Resolution Agent):** Investigates logs/DB/APIs/code in sandbox, reproduces issues, determines RCA, implements sandbox patches, runs tests, iterates on test failures (Scenario 5), opens PRs for review, or prepares complete escalation packets.
4. **`AGT-PM` (Autonomous Product Manager Agent):** Challenges solutions, identifies users/business impact/dependencies/alternatives/edge cases, authors/evolves structured PRDs, protects agreed decisions, flags stakeholder conflicts (Scenario 4), coordinates approvals, and emits engineering tickets.
5. **`AGT-FOLLOWUP` (Ownership & Closure Agent):** Executes intelligent follow-ups on stalled tickets/approvals, updates requesters, validates delivered fixes against original symptoms, and reopens failed resolutions.
6. **`AGT-KNOWLEDGE` (Knowledge Curator Agent):** Distills resolved cases, PRDs, and human feedback corrections into curated knowledge while flagging outdated or conflicting records.

---

## 4. Component Dependency Graph `[Proposed]`

```mermaid
graph TD
    UI["Frontend Console"] --> API["api_gateway"]
    API --> AUTH["auth_rbac"]
    API --> ORCH["orchestrator_engine"]
    API --> EVAL["eval_runner"]

    ORCH --> AUTH
    ORCH --> MEM["context_memory_manager"]
    ORCH --> PRD["prd_manager_service"]
    ORCH --> OBS["audit_observability"]
    ORCH --> AGT["AI Agents AGT-*"]

    AGT --> LLM["llm_gateway"]
    AGT --> TOOL["tool_runtime"]
    AGT --> KNOW["knowledge_service"]

    KNOW --> LLM
    TOOL --> AUTH
    TOOL --> INT["integration_adapters"]
    TOOL --> OBS
    OWN["ownership_scheduler"] --> ORCH
    OWN --> INT
    INT --> SBX["CredCollect Sandbox"]
```

---

## 5. Data Flow Diagram `[Proposed]`

```mermaid
flowchart LR
    REQ["1. Natural Language Message"] --> API["2. api_gateway validates JWT and schema"]
    API --> RED["3. auth_rbac redacts secrets/PII"]
    RED --> MEM["4. context_memory_manager loads Case + Threads + Facts"]
    MEM --> ORCH["5. orchestrator_engine evaluates policy and state"]
    ORCH --> AGT["6. Selected Agent invokes Knowledge + Tools"]
    AGT --> SAN["7. tool_runtime executes sandboxed read/write + sanitizes output"]
    SAN --> OUT["8. Structured Agent Output validated by Pydantic"]
    OUT --> CHK["9. Persist checkpoint, PRD/Investigation/Ticket, AuditEvent"]
    CHK --> SSE["10. Stream live events and response back to UI"]
```

---

## 6. Execution Lifecycle (Dynamic Control Loop) `[Proposed]`

Unlike a fixed linear pipeline, `orchestrator_engine` executes a **checkpointed, evidence-driven loop**:

```mermaid
flowchart TD
    START(["Incoming Turn / Event"]) --> LOAD["Load Case State + Checkpoint + Memory"]
    LOAD --> BUDGET{"Step or Cost Budget Exceeded?"}
    BUDGET -- "Yes" --> ESC["Escalate with Context + Notify"]
    BUDGET -- "No" --> POLICY["Evaluate Current State and Triggers"]

    POLICY -->|"Needs Context or Ambiguous"| INTAKE["Run AGT-INTAKE"]
    INTAKE --> SUFF{"Sufficient Context?"}
    SUFF -- "No" --> WAIT_USR["Persist Question -> WAITING_USER_INPUT"]
    SUFF -- "Yes" --> CLASSIFY["Run AGT-CLASSIFY"]

    POLICY -->|"New Contradicting Evidence"| CLASSIFY
    CLASSIFY --> CAT{"Category Decision"}

    CAT -- "DUPLICATE" --> DUP["Link Original Case -> Inform Requester"]
    CAT -- "CONFIG_OR_OPERATIONAL" --> CFG["Explain Policy/Config -> Optional Approval Ticket"]
    CAT -- "BUG" --> BUG["Run AGT-BUG Investigation"]
    CAT -- "NEW_FEATURE or ENHANCEMENT" --> PM["Run AGT-PM Discovery / PRD"]

    BUG --> RECLASS{"Is it Actually Policy/Config?"}
    RECLASS -- "Yes" --> CLASSIFY
    RECLASS -- "No" --> FIX{"Root Cause Found and Writable?"}
    FIX -- "Yes" --> TEST["Patch Sandbox + Run Pytest"]
    TEST -- "Pass" --> PR["Create PR + HITL Approval Gate"]
    TEST -- "Fail and Retries Left" --> BUG
    TEST -- "Fail Max Retries" --> ESC
    FIX -- "No" --> ESC

    PM --> CONF{"Stakeholder Conflict?"}
    CONF -- "Yes" --> WAIT_CONF["Flag Conflict -> CONFLICT_RESOLUTION"]
    CONF -- "No" --> PRD_RDY{"PRD Ready for Sign-off?"}
    PRD_RDY -- "No" --> WAIT_USR
    PRD_RDY -- "Yes" --> APRV["HITL Approval Gate -> Create Tickets"]

    PR --> OWN["Schedule Ownership and Follow-ups"]
    APRV --> OWN
    ESC --> OWN
    OWN --> VAL{"Delivered and Validated?"}
    VAL -- "Yes" --> LEARN["Run AGT-KNOWLEDGE -> RESOLVED_CLOSED"]
    VAL -- "No" --> REOPEN["REOPENED -> Re-enter Investigation"]
```

---

## 7. User-to-System & Service Communication `[Proposed]`

- **Frontend <-> Backend:**
  - Synchronous REST JSON (`POST /api/v1/cases`, `POST /api/v1/cases/{id}/messages`, `POST /api/v1/approvals/{id}/decide`) returns `202 Accepted` or turn summary along with `trace_id`.
  - Real-time Server-Sent Events (`GET /api/v1/cases/{id}/stream`) emits typed events (`agent.started`, `tool.called`, `tool.result`, `classification.updated`, `prd.updated`, `approval.requested`, `message.delta`, `turn.completed`) so users and evaluators observe dynamic reasoning live.
- **Internal Service-to-Service:** Modular async Python function calls within the FastAPI process (`orchestrator_engine` -> `tool_runtime` -> `integration_adapters`), cleanly decoupled via Python Protocols so `sandbox-app` can run either in a separate Docker container over HTTP/Unix socket or mounted workspace.
- **Background Ownership Worker:** Runs as an async worker coroutine (or dedicated worker container sharing PostgreSQL) executing `ownership_scheduler` cycles every configurable interval (e.g., 60s in dev, 15m in prod `[Proposed]`) plus manual trigger endpoint `POST /api/v1/followups/run-cycle` for deterministic live demos.

---

## 8. External Integrations Summary `[Specified]` & `[Proposed]`

*(Full contracts in [INTEGRATION_SPECIFICATIONS.md](INTEGRATION_SPECIFICATIONS.md).)*

| Integration | Mode | Purpose | Auth / Safety Boundary |
|---|---|---|---|
| **LLM Providers** (`[Confirmed]` **Groq** primary -> **Gemini** fallback 1 -> **OpenAI** fallback 2) | External HTTPS | Agent reasoning, structured extraction, embeddings (`Gemini`/`OpenAI`), eval judge | API keys via env vars; zero secrets in prompts; circuit breaker + ordered fallback |
| **Observability Stack** (`[Confirmed]` **LangSmith + Prometheus + Grafana**) | Side-by-side Cloud + Docker | Deep LLM/tool trace inspection, real-time `/metrics` scraping, provisioned dashboards | Redacted spans sent fail-open to LangSmith; Prometheus/Grafana run in Docker network |
| **CredCollect Sandbox App** `[Proposed]` | Local Container / Process | Realistic target APIs, JSON logs, read-only DB, Git repo, `pytest` runner | Separate DB role (`sandbox_ro`), filesystem lock to `sandbox/` only |
| **Git / PR Provider** | Local Git (`default`) / GitHub REST (`optional`) | Branch creation, diff generation, Pull Request creation | Never commits to `main`; merge requires human approval |
| **Ticketing System** | Internal `tickets` DB (`default`) / Jira (`optional`) | Engineering & ops ticket lifecycle tracking | Scoped API token; synced by `ownership_scheduler` |
| **Notifications** | In-App Feed (`default`) / Slack Webhook (`optional`) | Stakeholder follow-ups, approval nudges, requester updates | Rate-limited per case to prevent alert spam |

---

## 9. Deployment Topology `[Proposed]`

```mermaid
flowchart LR
    subgraph DockerHost["Docker Compose Environment - Local or Cloud VM"]
        NGINX["frontend - Nginx / React SPA :3000"]
        API["backend - FastAPI + Worker :8000"]
        SBX["sandbox-app - CredCollect API :8001"]
        PG[("postgres - PG16 + pgvector :5432")]
        PROM["prometheus - Scraper :9090"]
        GRAF["grafana - Dashboards :3001"]
        VOL_GIT[("Shared Sandbox Git Volume")]
        VOL_LOG[("Shared Sandbox Logs Volume")]
    end

    Browser["User / Evaluator Browser"] -->|"HTTP :3000"| NGINX
    Browser -->|"Dashboards :3001"| GRAF
    NGINX -->|"/api/*"| API
    API -->|"SQL / pgvector"| PG
    API -->|"HTTP Probe"| SBX
    API -->|"Read Logs"| VOL_LOG
    API -->|"Read/Patch/Pytest in Sandbox"| VOL_GIT
    SBX -->|"Write JSONL Logs"| VOL_LOG
    SBX -->|"SQL schema: sandbox"| PG
    PROM -->|"Scrape /metrics"| API
    PROM -->|"Scrape /metrics"| SBX
    GRAF -->|"PromQL"| PROM
    API -->|"HTTPS Fallback Chain"| LLM_EXT["Groq -> Gemini -> OpenAI"]
    API -->|"Async Redacted Spans"| LS_EXT["LangSmith"]
```

---

## 10. Related Documentation
- Implementation Module Specs: [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md)
- Exact Codebase File Tree: [CODEBASE_FILE_BLUEPRINT.md](CODEBASE_FILE_BLUEPRINT.md)
- Observability (LangSmith, Prometheus, Grafana): [OBSERVABILITY_AND_TELEMETRY.md](OBSERVABILITY_AND_TELEMETRY.md)
- Frontend Architecture: [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md)
- Agent Contracts: [AGENT_SPECIFICATIONS.md](AGENT_SPECIFICATIONS.md)
- Sandbox Specification: [SANDBOX_APPLICATION_SPEC.md](SANDBOX_APPLICATION_SPEC.md)
- Deployment Guide: [DEPLOYMENT_AND_INFRASTRUCTURE.md](DEPLOYMENT_AND_INFRASTRUCTURE.md)
