# ResolveAI

**ResolveAI** is an autonomous AI product and engineering operations platform paired with **CredCollect Sandbox**, designed with strict separation between probabilistic LLM agents and deterministic software guardrails.

It turns incomplete natural-language issue reports and feature requests into grounded triage, sandboxed root-cause diagnosis and test-verified patches, living versioned PRDs with stakeholder conflict detection, closed-loop follow-up ownership, and hybrid vector + full-text institutional memory.

### Live Production Deployment

| Component | Host | Live URL |
|---|---|---|
| **Frontend Console** | Vercel | `https://resolve-ai-seven-iota.vercel.app` |
| **Backend API (`FastAPI`)** | Render | `https://resolveai-backend-astn.onrender.com` |
| **CredCollect Sandbox** | Render | `https://resolveai-sandbox.onrender.com` |
| **Database** | Neon | PostgreSQL 16 + `pgvector` |

> **Note:** Backend and Sandbox run on Render's free tier and may take ~50 seconds to wake after idle periods. Anyone can create a **Reporter** account from the login page to submit and inspect issues.

---

## Core Workflow & Architecture

AI agents (`AGT-*`) run inside typed Pydantic contracts and RBAC-scoped tool boundaries. Deterministic infrastructure (`OrchestratorEngine`, `ToolRuntime`, `PRDService`, `LLMGateway`, and `auth`/`guards`) enforces permissions, SQL/path isolation, schema validation, circuit breakers, spending caps, and mandatory human-in-the-loop (HITL) approvals.

```mermaid
flowchart TB
    UI["React 19 Console (:15173)"] -->|"REST + SSE /api/v1/*"| API["FastAPI Gateway (:18000)"]
    API --> ORCH["OrchestratorEngine + ContextMemoryManager"]

    ORCH --> INTAKE["AGT-INTAKE"]
    ORCH --> CLASSIFY["AGT-CLASSIFY"]
    ORCH --> BUG["AGT-BUG"]
    ORCH --> PM["AGT-PM"]
    ORCH --> FOLLOW["AGT-FOLLOWUP"]
    ORCH --> KNOW["AGT-KNOWLEDGE"]

    INTAKE & CLASSIFY & BUG & PM & FOLLOW & KNOW --> GW["LLMGateway (Groq -> Gemini -> OpenAI)"]
    KNOW & CLASSIFY & BUG & PM --> RAG["KnowledgeService (pgvector HNSW + tsvector RRF)"]
    BUG & PM & CLASSIFY & FOLLOW --> TOOLS["ToolRuntime (RBAC + Path/SQL Guards)"]

    TOOLS -->|"HTTP / Git / Pytest"| SBX["CredCollect Sandbox (:18001)"]
    TOOLS -->|"SELECT-only (sandbox_ro)"| PG[("PostgreSQL 16 + pgvector (:15432)")]
    ORCH & RAG --> PG

    GW & ORCH & TOOLS -->|"Redacted Spans"| LS["LangSmith"]
    API & GW -->|"GET /metrics"| PROM["Prometheus (:19090)"] --> GRAF["Grafana (:13001)"]
    API & SBX -->|"Redacted JSON stdout"| TAIL["Promtail"] --> LOKI["Loki (:13100)"] --> GRAF
```

### Backend Subsystem Architectures

#### 1. Multi-Agent Orchestration & Lifecycle
```mermaid
flowchart LR
    TURN["POST /cases or /messages"] --> MEM["ContextMemoryManager (Hydrate + Compact >10 turns)"]
    MEM --> INTAKE["AGT-INTAKE (PRM-INTAKE-001)"]
    INTAKE -->|"needs_more_info = true"| WAIT["WAITING_USER_INPUT"]
    INTAKE -->|"sufficiency >= 0.75"| CLF["AGT-CLASSIFY (PRM-CLASSIFY-001)"]

    CLF -->|"BUG"| BUG["AGT-BUG"]
    CLF -->|"NEW_FEATURE / ENHANCEMENT"| PM["AGT-PM"]
    CLF -->|"CONFIG_OR_OPERATIONAL"| POL["REJECTED_OR_DUPLICATE (Policy Cited)"]
    CLF -->|"DUPLICATE"| DUP["REJECTED_OR_DUPLICATE (Linked Case)"]

    BUG -->|"Intentional Policy Found"| CLF
    BUG -->|"TESTS_PASSED"| PRGATE["WAITING_APPROVAL (CREATE_PR)"]
    BUG -->|"Exhausted Retries"| ESC["ESCALATED + Ticket"]

    PM -->|"Needs Scope/Metrics"| WAIT
    PM -->|"Contradicts PRDDecision"| CONF["CONFLICT_RESOLUTION"]
    PM -->|"Draft Ready"| PRDGATE["DRAFTING_PRD (APPROVE_PRD)"]

    PRGATE & PRDGATE -->|"Approved -> Delivered"| VAL["AGT-FOLLOWUP (Validate / Reopen)"]
    VAL -->|"RESOLVED_CLOSED"| DIST["AGT-KNOWLEDGE (Distill to RAG)"]
```

#### 2. LLM Gateway, Schema Repair & Failover Pipeline
```mermaid
flowchart TD
    REQ["Agent Call (schema, prompt, tier)"] --> RED["redact_sensitive()"]
    RED --> LOOP["Next Provider in LLM_PROVIDER_ORDER (groq -> gemini -> openai)"]
    LOOP --> CB{"CircuitBreaker.allow()?"}
    CB -->|"OPEN"| LOOP
    CB -->|"CLOSED / HALF_OPEN"| SDK["Provider SDK Call (FAST / REASONING model + timeout)"]

    SDK -->|"429 / Timeout / 5xx"| RET{"Retries Left?"}
    RET -->|"Yes"| BACK["Exponential Backoff + Jitter"] --> SDK
    RET -->|"No"| FAIL["record_failure() + Fallback Metric"] --> LOOP

    SDK -->|"401 Auth / 404 Model"| FAIL
    SDK -->|"Valid Text / JSON"| PARSE{"Pydantic Validation"}
    PARSE -->|"Pass"| OK["record_success() + LLMUsageLog + LangSmith"]
    PARSE -->|"Fail"| REP["1-Shot PRM-GUARD-001 Repair"]
    REP -->|"Pass"| OK
    REP -->|"Fail"| FAIL

    LOOP -->|"All Providers Exhausted"| ERR["HTTP 503 AI_PROVIDER_UNAVAILABLE"]
```

#### 3. Hybrid RAG & pgvector Memory Architecture
```mermaid
flowchart LR
    Q["Query / Knowledge Ingestion"] --> DIM["verify_embedding_dimension() vs vector(768)"]
    DIM --> EMB["LLMGateway.embed() (gemini -> openai)"]
    EMB --> VEC["pgvector HNSW Cosine Search"]
    Q --> FTS["PostgreSQL tsvector GIN + Tokenized ILIKE"]

    VEC & FTS --> RRF["Reciprocal Rank Fusion (k=60)"]
    RRF --> AUTH["Authority Weighting (HUMAN_CORRECTION 1.35x > BUSINESS_RULE 1.30x)"]
    AUTH --> FILT["Exclude OUTDATED by Default"] --> RES["Top-K Grounded Knowledge Matches"]
```

#### 4. Sandboxed Bug Resolution & Rollback Boundary
```mermaid
flowchart LR
    DIAG["AGT-BUG ReAct Loop (PRM-BUG-001)"] --> GUARD["ToolRuntime + AGENT_TOOL_MATRIX"]
    GUARD -->|"assert_sandbox_path"| FILES["sandbox/app & sandbox/rules (Read/Search/Log)"]
    GUARD -->|"assert_select_only_sql"| SDB["PostgreSQL sandbox.* via sandbox_ro"]
    GUARD -->|"GET Allowlist"| SAPI["CredCollect HTTP /sandbox/*"]

    DIAG -->|"Verified Files Read"| PATCH["PRM-BUG-002 PatchProposal"]
    PATCH --> APPLY["git checkout -B fix/case + apply_patch_sandbox"]
    APPLY --> TEST["run_tests (pytest + compliance check)"]
    TEST -->|"exit_code = 0"| PASS["TESTS_PASSED -> Engineer Approval"]
    TEST -->|"exit_code != 0"| REV["revert_sandbox_changes (git checkout + clean)"]
    REV -->|"attempts < MAX_PATCH_ATTEMPTS"| REFL["PRM-BUG-003 Hypothesis Revision"] --> APPLY
    REV -->|"attempts exhausted"| ESC["PRM-BUG-004 EscalationPacket"]
```

### Agents

| Agent | Role & Behavior | Model Tier |
|---|---|---|
| **`AGT-INTAKE`** | Conducts dynamic clarifying dialogue, extracts structured facts, and avoids repeating previously asked questions | `FAST` |
| **`AGT-CLASSIFY`** | Classifies into `BUG`, `NEW_FEATURE`, `ENHANCEMENT`, `CONFIG_OR_OPERATIONAL`, or `DUPLICATE`; reclassifies when investigation uncovers contradicting policy/config evidence | `FAST` / `REASONING` |
| **`AGT-BUG`** | Investigates defects via authorized sandbox tools (`repo_search`, `repo_read`, `log_search`, `api_probe`, `db_query_readonly`, `run_tests`), applies surgical patches on `fix/*` branches, rolls back and reflects on test failures, or escalates with diagnostics | `REASONING` |
| **`AGT-PM`** | Challenges vague solution-first pitches, drafts/evolves versioned PRDs, flags semantic stakeholder contradictions without overwriting active decisions, and decomposes approved PRDs into tickets | `REASONING` / `FAST` |
| **`AGT-FOLLOWUP`** | Tracks stalled tickets and pending approvals, sends blocker-specific nudges, validates delivered fixes, and reopens unresolved cases | `FAST` |
| **`AGT-KNOWLEDGE`** | Distills human feedback and closed cases into atomic knowledge items, marks superseded docs `OUTDATED`, and flags conflicting rules | `FAST` |

---

## LLM Gateway, RAG & Observability

- **Ordered LLM Failover:** Calls **Groq** first, falling back to **Gemini** then **OpenAI** (`LLM_PROVIDER_ORDER=groq,gemini,openai`) with `FAST` and `REASONING` model routing.
- **Structured Outputs & Repair:** Validates responses against Pydantic v2 schemas and runs one automated `PRM-GUARD-001` repair pass on invalid JSON before recording a failure and failing over.
- **Error Classification & Circuit Breakers:** Classifies `auth_error` (`401`/`403`), `rate_limit` (`429`), `timeout`, `server_error` (`5xx`), `model_not_found` (`404`), and `invalid_response`. Transient errors retry with exponential backoff + jitter; 5 consecutive failures open a provider's circuit breaker for `30s`. If all providers fail, the API returns HTTP `503 AI_PROVIDER_UNAVAILABLE` with zero fake fallbacks.
- **Hybrid Vector + Full-Text RAG:** Routes embeddings through **Gemini $\rightarrow$ OpenAI** (`EMBEDDING_DIM=768` by default), indexes knowledge in PostgreSQL (`pgvector` HNSW + GIN `tsvector`), fuses results via Reciprocal Rank Fusion weighted by authority (`HUMAN_CORRECTION > BUSINESS_RULE > RESOLVED_BUG > HISTORICAL_PRD > PRODUCT_DOC`), and checks column dimension compatibility at runtime (`python -m app.knowledge.reembed` handles safe dimension migrations).
- **Observability Stack:** Emits redacted hierarchical traces to **LangSmith** (fail-open), exposes Prometheus metrics at `/metrics`, ships redacted single-line JSON logs via **Promtail $\rightarrow$ Grafana Loki** into a unified **Grafana** dashboard (`Prometheus` + `Loki`), and persists append-only `audit_events` and `llm_usage_logs` in PostgreSQL.

---

## Production Operator Console (`frontend/`)

Built with **React 19**, **TypeScript (`strict`)**, **Vite 6**, **TanStack Query**, **Tailwind CSS**, **Radix UI**, and **Zustand**, styled with light/dark theme tokens and self-hosted fonts (`Space Grotesk`, `Inter`, `JetBrains Mono`):

- **3-Pane Case Workspace (`/cases/:caseId`):** Stakeholder-attributed conversation feed with sanitized Markdown (`rehype-sanitize`), JWT-authenticated SSE live trace (`fetch` + `ReadableStream` with `Last-Event-ID` resume and exponential backoff), classification history & override controls, unified bug patch diffs + `pytest` output + rollback/escalation timelines, and side-by-side versioned PRD diffs + conflict mediation.
- **Operations Modules:** Role-aware Dashboard (`/`), paginated Cases table/kanban (`/cases`), New Issue composer (`/cases/new`), Role-filtered Approvals (`/approvals`), Tickets & Follow-Up Cycle runner (`/tickets`), Hybrid RAG Knowledge explorer (`/knowledge`), Observability & Audit inspector (`/observability`), Eval suite runner (`/evals`), CredCollect Sandbox status (`/sandbox`), Admin user provisioning (`/admin`), Settings (`/settings`), and global Command Palette (`⌘K` / `Ctrl+K`).

---

## Repository Structure

```text
.
├── backend/                     # FastAPI control plane, agents, RAG, LLM gateway, Alembic, tests
│   ├── alembic/                 # Schema migrations (0001 initial schema, 0002 pgvector HNSW + FTS)
│   ├── app/
│   │   ├── agents/              # AGT-INTAKE, AGT-CLASSIFY, AGT-BUG, AGT-PM, AGT-FOLLOWUP, AGT-KNOWLEDGE
│   │   ├── api/                 # /api/v1 REST routers & SSE stream
│   │   ├── db/                  # Async SQLAlchemy 2.0 models, session factories, seed script
│   │   ├── integrations/        # CredCollect Sandbox HTTP adapter & LocalGitPRAdapter
│   │   ├── knowledge/           # Hybrid pgvector + tsvector RRF search & re-embed utility
│   │   ├── llm/                 # Groq/Gemini/OpenAI SDK clients, gateway, circuit breaker, errors
│   │   ├── memory/              # WorkingMemoryPacket hydration & rolling conversation compaction
│   │   ├── observability/       # LangSmith tracing, Prometheus metrics, structlog configuration
│   │   ├── orchestrator/        # OrchestratorEngine state machine & SSEBroker
│   │   ├── prompts/             # Versioned prompt templates (PRM-*)
│   │   ├── schemas/             # Pydantic v2 contracts
│   │   ├── security/            # JWT auth, RBAC, path/SQL guards, secret/PII redactor
│   │   ├── services/            # Case, PRD, and Followup services
│   │   └── tools/               # RBAC-enforced ToolRuntime
│   └── tests/                   # Unit, security, and live provider integration tests
├── sandbox/                     # CredCollect Sandbox FastAPI service (seeded defects & compliance rules)
│   ├── app/                     # Dashboard, Dialer (POL-CALL-07), WhatsApp, and Report services
│   ├── rules/                   # calling_hours.yaml regulatory curfew policy
│   └── tests/                   # Sandbox pytest suite
├── frontend/                    # React 19 + TypeScript + Vite 6 console (13 routes, SSE trace, Vitest + Playwright)
│   └── vercel.json              # Vercel SPA rewrites and asset cache/security headers
├── evals/                       # Golden scenario datasets & evaluation runner
├── infra/                       # Postgres init roles (resolveai_app, sandbox_ro), Prometheus, Loki, Promtail, Grafana
├── scripts/                     # End-to-end scenario demo script
├── docker-compose.yml           # 8-service stack (postgres, sandbox, backend, frontend, prometheus, loki, promtail, grafana)
├── render.yaml                  # Render Blueprint for backend (Dockerfile.cloud) and sandbox services
├── Makefile                     # Convenience targets for build, migrate, seed, test, and eval
└── .env.example                 # Environment variable template
```

---

## Quick Start (Docker Compose)

### 1. Configure Environment
```bash
cp .env.example .env
```
Add your keys in `.env` (`GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `LANGSMITH_API_KEY`, and a strong `JWT_SECRET_KEY`), and confirm `LLM_USE_FAKE=false`.

### 2. Build & Start Services
```bash
docker compose up -d --build
```

### 3. Migrate & Seed Databases
```bash
docker compose exec backend alembic upgrade head
docker compose exec backend python -m app.db.seed
docker compose exec sandbox python seed_sandbox.py
```

### 4. Endpoints & Role-Based Access

| Service | URL | Notes |
|---|---|---|
| **Backend API** | `http://localhost:18000` | Health: `GET /api/v1/health`, OpenAPI: `/docs`, Metrics: `/metrics` |
| **CredCollect Sandbox** | `http://localhost:18001` | Health: `GET /sandbox/health` |
| **Frontend Console** | `http://localhost:15173` | React 19 + Vite UI |
| **Prometheus** | `http://localhost:19090` | Scrapes backend and sandbox `/metrics` |
| **Grafana Loki** | `http://localhost:13100` | Aggregates redacted JSON logs via Promtail (`{compose_service=~"backend\|sandbox"}`) |
| **Grafana** | `http://localhost:13001` | Provisioned LLM metrics + Loki logs dashboard (`admin` / `admin1234`) |
| **PostgreSQL + pgvector** | `localhost:15432` | `public` control plane + `sandbox` schema |

**Authentication & Role Provisioning Policy:**

Every route is protected behind email-and-password authentication (`POST /api/v1/auth/login`) with no unauthenticated dashboard access or one-click persona bypass:

| Role | Account Policy | Access & Provisioning |
|---|---|---|
| **Admin (`ADMIN`)** | Single protected account (sign-in required first; credentials stored securely off-repo in gitignored `CREDENTIALS.md`) | Exclusive access to `/admin` user provisioning and system health; creating a second `ADMIN` is blocked (`403`) |
| **Product Manager (`PRODUCT_MANAGER`)** | Multiple accounts supported; **Admin-provisioned only** (`POST /api/v1/users`) — no self-signup | Sign in with Admin-issued credentials; PRD conflict mediation, `APPROVE_PRD`, knowledge curation |
| **Engineer (`ENGINEER`)** | Multiple accounts supported; **Admin-provisioned only** (`POST /api/v1/users`) — no self-signup | Sign in with Admin-issued credentials; sandbox patch/pytest review, `CREATE_PR` approvals, eval suites |
| **Reporter (`REPORTER`)** | Open self-service registration (**Create Reporter Account** → `POST /api/v1/auth/register`) | Anyone can sign up and sign in to report issues, answer clarifications, and validate fixes |
| **CredResolve Evaluation Access** *(for testing by CredResolve)* | **Console Admin:** `admin@resolveai.local` / `admin123456` <br> **Grafana (`:13001`):** `admin` / `admin1234` | Provided for testing from the CredResolve team so you can sign in to the deployed console, inspect `/admin`, and provision PM/Engineer accounts |

> **Note for CredResolve Reviewers:** These evaluation credentials are included in the README because we are sharing the GitHub repository link for project review, making it easy to sign in and test the full deployed system end to end.

Run the multi-scenario demo script:
```bash
chmod +x scripts/demo_all_scenarios.sh
./scripts/demo_all_scenarios.sh
```

---

## Local Development (Without Docker)

Requires **Python 3.12+**, **Node.js 20+**, and **PostgreSQL 16** with `pgvector`:

```bash
# Backend
pip install -e "./backend[test]"
cd backend && alembic upgrade head && python -m app.db.seed
uvicorn app.main:app --reload --port 18000

# Sandbox (separate terminal)
pip install -e "./sandbox[test]"
cd sandbox && python seed_sandbox.py
uvicorn app.main:app --reload --port 18001

# Frontend (separate terminal)
cd frontend && npm install && npm run dev
```

---

## Configuration Reference

| Variable | Default / Example | Purpose |
|---|---|---|
| `LLM_PROVIDER_ORDER` | `groq,gemini,openai` | Ordered chat failover chain |
| `LLM_USE_FAKE` | `false` | Must remain `false`; fake execution is disabled |
| `GROQ_FAST_MODEL` / `GROQ_REASONING_MODEL` | `qwen/qwen3.8-27b` / `openai/gpt-oss-120b` | Groq tier model IDs |
| `GEMINI_FAST_MODEL` / `GEMINI_REASONING_MODEL` | `gemini-3.5-flash-lite` | Gemini tier model IDs |
| `OPENAI_FAST_MODEL` / `OPENAI_REASONING_MODEL` | `gpt-4o-mini` / `gpt-4o` | OpenAI tier model IDs |
| `EMBEDDING_PROVIDER_ORDER` | `gemini,openai` | Ordered embedding failover chain |
| `EMBEDDING_MODEL` / `EMBEDDING_DIM` | `gemini-embedding-001` / `768` | Active embedding model and pgvector dimension |
| `LANGSMITH_TRACING` | `true` | Enables fail-open redacted LangSmith spans |
| `LANGSMITH_PROJECT` | `resolveai-dev` | LangSmith workspace project name |
| `MAX_CASE_STEPS_PER_TURN` / `MAX_PATCH_ATTEMPTS` | `8` / `3` | Turn loop and patch retry bounds |
| `MAX_CASE_COST_USD` | `2.00` | Per-case LLM cost cap |

---

## API Surface & Security Controls

### Core `/api/v1` Routes
- **Auth & Users:** `POST /auth/login`, `POST /auth/register` (public `REPORTER` signup), `GET /auth/me`, `GET /users` (`ADMIN`), `POST /users` (`ADMIN` provisioning for `PRODUCT_MANAGER` / `ENGINEER`; rejects second `ADMIN`)
- **Cases & Live Stream:** `POST /cases`, `GET /cases`, `GET /cases/{case_id}`, `POST /cases/{case_id}/messages`, `GET /cases/{case_id}/stream` (SSE), `POST /cases/{case_id}/reclassify`, `POST /cases/{case_id}/validate-resolution`
- **PRDs & Conflicts:** `GET /cases/{case_id}/prd`, `POST /prds/{prd_id}/conflicts/{conflict_id}/resolve`
- **Investigations & Approvals:** `GET /cases/{case_id}/investigations`, `GET /approvals`, `POST /approvals/{approval_id}/decide`
- **Tickets & Follow-ups:** `GET /tickets`, `PATCH /tickets/{ticket_id}`, `POST /followups/run-cycle`
- **Knowledge & Feedback:** `GET /knowledge?q=...`, `POST /knowledge`, `PATCH /knowledge/{item_id}/status`, `POST /feedback`
- **Telemetry & Evals:** `GET /health`, `GET /audit-events`, `GET /metrics/summary`, `POST /evals/run`, `GET /evals/runs`, `GET /evals/runs/{run_id}`

### Built-In Guardrails
- **RBAC:** Enforced across human roles (`REPORTER`, `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN`) and per-agent tool allowlists (`AGENT_TOOL_MATRIX`).
- **Sandbox Isolation:** `assert_sandbox_path` prevents traversal outside `SANDBOX_REPO_PATH` and blocks edits to `rules/` or `tests/`; `assert_select_only_sql` limits `db_query_readonly` to `SELECT` queries via the read-only `sandbox_ro` DB user.
- **Secret & PII Redaction:** `redact_sensitive` and `redact_data` scrub provider keys (`gsk_*`, `AIza*`, `AQ.*`, `sk-*`, `lsv2_*`), JWTs, Bearer tokens, DB passwords, and 10-digit phone numbers before prompts, logs, or LangSmith traces leave the service.
- **HITL Gates:** PR creation (`CREATE_PR`), PRD approval (`APPROVE_PRD`), and stakeholder conflict resolution require explicit authorized human approval.

---

## Testing & Evaluation

```bash
# Backend unit, security, and live provider integration suite
docker compose exec backend python -m pytest tests -v

# Sandbox compliance checks
docker compose exec sandbox sh -c "PYTHONPATH=/app pytest tests/test_dialer_compliance.py -q"

# Frontend typecheck, lint, unit tests (Vitest), production build, and E2E (Playwright)
cd frontend
npm run typecheck && npm run lint && npm test && npm run build
PLAYWRIGHT_BASE_URL=http://localhost:15173 npx playwright test

# Evaluation harness
python3 evals/run_evals.py --suite mandatory_scenarios
```

---

## Cloud Deployment Reference

- **Database (Neon):** PostgreSQL 16 with `vector` extension enabled (`pgvector`), seeded via `alembic upgrade head`, `python -m app.db.seed`, and `python seed_sandbox.py`.
- **Backend & Sandbox (Render Blueprint — `render.yaml`):** Deploys `resolveai-sandbox` (`sandbox/Dockerfile`) and `resolveai-backend` (`backend/Dockerfile.cloud` with `repo` root Docker context) with `GROQ_API_KEY`, `GEMINI_API_KEY`, `LANGSMITH_API_KEY`, and `DATABASE_URL` configured via Render environment variables.
- **Frontend Console (Vercel — `frontend/vercel.json`):** Builds Vite (`rootDirectory: frontend`) with `VITE_API_BASE` and `VITE_SANDBOX_BASE` pointing to the Render services and SPA fallback rewrites.
