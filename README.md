# ResolveAI

**Autonomous AI Product & Engineering Operations Platform** paired with **CredCollect Sandbox** — built with strict separation between probabilistic LLM agents and deterministic software guardrails.

ResolveAI turns incomplete natural-language problem reports and feature requests into grounded triage, autonomous sandboxed root-cause analysis and test-verified patches, versioned living PRDs with stakeholder conflict protection, closed-loop follow-up ownership, and hybrid vector + full-text institutional memory.

---

## Architecture Overview

Probabilistic AI agents (`AGT-*`) run strictly inside typed Pydantic contracts and RBAC-scoped tool boundaries. Deterministic infrastructure (`OrchestratorEngine`, `ToolRuntime`, `PRDService`, `LLMGateway`, and `auth`/`guards`) enforces permissions, SQL/path isolation, schema validation, circuit breakers, cost caps, and mandatory human-in-the-loop (HITL) approvals.

```mermaid
flowchart TB
    UI["React 19 Console (:5173)"] -->|"REST + SSE /api/v1/*"| API["FastAPI Gateway (:8000)"]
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

    TOOLS -->|"HTTP / Git / Pytest"| SBX["CredCollect Sandbox (:8001)"]
    TOOLS -->|"SELECT-only (sandbox_ro)"| PG[("PostgreSQL 16 + pgvector (:5432)")]
    ORCH & RAG --> PG

    GW & ORCH & TOOLS -->|"Redacted Spans"| LS["LangSmith Cloud"]
    API & GW -->|"GET /metrics"| PROM["Prometheus (:9090)"] --> GRAF["Grafana (:3001)"]
```

---

## Key Capabilities

| Agent / Module | Responsibility | Prompt / Mechanism |
|---|---|---|
| **`AGT-INTAKE`** | Dynamic, non-scripted clarifying questions; extracts structured facts; prevents repeating prior questions | `PRM-INTAKE-001`, `PRM-INTAKE-002` (`FAST`) |
| **`AGT-CLASSIFY`** | Classifies into `BUG`, `NEW_FEATURE`, `ENHANCEMENT`, `CONFIG_OR_OPERATIONAL`, or `DUPLICATE`; reclassifies on contradicting evidence | `PRM-CLASSIFY-001` (`FAST` / `REASONING`) |
| **`AGT-BUG`** | ReAct diagnostic loop (`repo_search`, `repo_read`, `log_search`, `api_probe`, `db_query_readonly`, `run_tests`), surgical sandbox patching, `git` rollback & retry reflection, or structured escalation | `PRM-BUG-001..004` (`REASONING`) |
| **`AGT-PM`** | Challenges vague solution-first pitches, drafts/evolves versioned PRDs, detects semantic stakeholder conflicts without overwriting active `PRDDecision`s, decomposes approved PRDs into tickets | `PRM-PM-001..004` (`REASONING` / `FAST`) |
| **`AGT-FOLLOWUP`** | Tracks stalled tickets and pending approvals, generates contextual nudges, validates delivered fixes, and reopens failed resolutions | `PRM-FOLLOWUP-001..002` (`FAST`) |
| **`AGT-KNOWLEDGE`** | Distills human feedback and closed cases into reusable knowledge, marks superseded docs `OUTDATED`, flags conflicting rules `CONFLICTING` | `PRM-KNOWLEDGE-001` (`FAST`) |

---

## LLM Gateway, Embeddings & Resilience

- **Ordered Multi-Provider Chat Chain:** `Groq` (Primary) $\rightarrow$ `Gemini` (Fallback 1) $\rightarrow$ `OpenAI` (Fallback 2), configured via `LLM_PROVIDER_ORDER` with `FAST` and `REASONING` model tiers.
- **Structured Outputs & Repair:** Every agent decision uses Pydantic v2 validation with one automated `PRM-GUARD-001` repair pass on malformed JSON before recording a provider failure and falling over.
- **Error Taxonomy & Circuit Breakers:** Distinguishes `auth_error` (`401`/`403`), `rate_limit` (`429`), `timeout`, `server_error` (`5xx`), `model_not_found` (`404`), and `invalid_response`. Retries transient errors with exponential backoff + jitter; trips per-provider `CircuitBreaker` after `5` consecutive failures (`30s` cooldown); returns HTTP `503 AI_PROVIDER_UNAVAILABLE` if all providers fail (never falls back to fake responses).
- **Embeddings & pgvector Compatibility:** Dedicated embedding chain (`Gemini` $\rightarrow$ `OpenAI`) enforcing exact `EMBEDDING_DIM` (`768` default) with runtime column verification and a safe re-embedding migration utility (`python -m app.knowledge.reembed`).

---

## Repository Structure

```text
.
├── backend/                     # FastAPI control plane, agents, RAG, LLM gateway, Alembic, tests
│   ├── alembic/                 # Forward-only migrations (0001 initial schema, 0002 pgvector HNSW + FTS)
│   ├── app/
│   │   ├── agents/              # AGT-INTAKE, AGT-CLASSIFY, AGT-BUG, AGT-PM, AGT-FOLLOWUP, AGT-KNOWLEDGE
│   │   ├── api/                 # /api/v1 REST routers & SSE stream
│   │   ├── db/                  # SQLAlchemy 2.0 async models, session engines, seed script
│   │   ├── integrations/        # CredCollect HTTP adapter & LocalGitPRAdapter
│   │   ├── knowledge/           # Hybrid pgvector + tsvector RRF search & reembed migration utility
│   │   ├── llm/                 # Groq/Gemini/OpenAI SDK clients, gateway, circuit breaker, errors
│   │   ├── memory/              # WorkingMemoryPacket hydration & rolling summary compaction
│   │   ├── observability/       # LangSmith redacted tracing, Prometheus metrics, structlog JSON
│   │   ├── orchestrator/        # OrchestratorEngine state machine & SSEBroker
│   │   ├── prompts/             # Versioned prompt templates (PRM-*)
│   │   ├── schemas/             # Pydantic v2 agent & API schemas
│   │   ├── security/            # JWT auth, RBAC, path/SQL guards, secret/PII redactor
│   │   ├── services/            # Case, PRD, and Followup services
│   │   └── tools/               # RBAC-enforced ToolRuntime
│   └── tests/                   # Unit, security, and live provider integration tests
├── sandbox/                     # CredCollect Sandbox target FastAPI app (seeded bugs & compliance rules)
│   ├── app/                     # Dashboard, Dialer (POL-CALL-07), WhatsApp, and Report services
│   ├── rules/                   # calling_hours.yaml regulatory curfew rule
│   └── tests/                   # Sandbox pytest suite
├── frontend/                    # React 19 + TypeScript + Vite operator console
├── evals/                       # Evaluation datasets & deterministic/API runner
├── infra/                       # Postgres init roles (resolveai_app, sandbox_ro), Prometheus, Grafana
├── scripts/                     # End-to-end demo script (demo_all_scenarios.sh)
├── docs/                        # Architecture, DB, API, Agent, Security, and Observability specs
├── docker-compose.yml           # Full 6-service stack
├── Makefile                     # Common build, migration, seed, test, and eval commands
└── .env.example                 # Safe environment variable template
```

---

## Quick Start (Docker Compose)

### 1. Configure Environment
```bash
cp .env.example .env
```
Edit `.env` and set your credentials (`GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `LANGSMITH_API_KEY`, and a strong `JWT_SECRET_KEY`). Ensure `LLM_USE_FAKE=false`.

### 2. Start the Full Stack
```bash
docker compose up -d --build
```

### 3. Run Database Migrations & Seed Data
```bash
docker compose exec backend alembic upgrade head
docker compose exec backend python -m app.db.seed
docker compose exec sandbox python seed_sandbox.py
```

### 4. Verify Services

| Service | URL | Notes |
|---|---|---|
| **Backend API** | `http://localhost:8000` | Health: `GET /api/v1/health`, OpenAPI: `/docs`, Metrics: `/metrics` |
| **CredCollect Sandbox** | `http://localhost:8001` | Health: `GET /sandbox/health` |
| **Frontend Console** | `http://localhost:5173` | React 19 + Vite UI |
| **Prometheus** | `http://localhost:9090` | Scrapes `backend:8000/metrics` and `sandbox:8001/metrics` |
| **Grafana** | `http://localhost:3001` | Provisioned LLM gateway dashboard (`admin` / `admin`) |
| **PostgreSQL + pgvector** | `localhost:5432` | `public` control-plane schema + `sandbox` schema |

### Seeded Demo Accounts

| Email | Password | Role |
|---|---|---|
| `reporter@resolveai.local` | `reporter123` | `REPORTER` |
| `pm@resolveai.local` | `pm123456` | `PRODUCT_MANAGER` |
| `engineer@resolveai.local` | `engineer123` | `ENGINEER` |
| `admin@resolveai.local` | `admin123456` | `ADMIN` |

Run the end-to-end scenario walkthrough:
```bash
chmod +x scripts/demo_all_scenarios.sh
./scripts/demo_all_scenarios.sh
```

---

## Environment Configuration

Key variables in [`.env.example`](.env.example) (loaded via `backend/app/config.py`):

| Variable | Default / Example | Description |
|---|---|---|
| `LLM_PROVIDER_ORDER` | `groq,gemini,openai` | Ordered provider fallback chain |
| `LLM_USE_FAKE` | `false` | Must be `false`; fake execution paths are disallowed |
| `GROQ_API_KEY` | — | Groq API key (Primary LLM) |
| `GROQ_FAST_MODEL` / `GROQ_REASONING_MODEL` | `qwen/qwen3.8-27b` / `openai/gpt-oss-120b` | Groq tier models |
| `GEMINI_API_KEY` | — | Google Gemini API key (Fallback 1 LLM + Primary Embeddings) |
| `GEMINI_FAST_MODEL` / `GEMINI_REASONING_MODEL` | `gemini-3.5-flash-lite` | Gemini tier models |
| `OPENAI_API_KEY` | — | OpenAI API key (Fallback 2 LLM + Fallback Embeddings) |
| `OPENAI_FAST_MODEL` / `OPENAI_REASONING_MODEL` | `gpt-4o-mini` / `gpt-4o` | OpenAI tier models |
| `EMBEDDING_PROVIDER_ORDER` | `gemini,openai` | Ordered embedding failover chain |
| `EMBEDDING_MODEL` / `EMBEDDING_DIM` | `gemini-embedding-001` / `768` | Active embedding model and pgvector dimension |
| `LANGSMITH_TRACING` | `true` | Enables fail-open redacted LangSmith tracing |
| `LANGSMITH_API_KEY` / `LANGSMITH_PROJECT` | — / `resolveai-dev` | LangSmith credentials & workspace |
| `MAX_CASE_STEPS_PER_TURN` / `MAX_PATCH_ATTEMPTS` | `8` / `3` | Agent execution and retry limits |
| `MAX_CASE_COST_USD` | `2.00` | Per-case LLM spending guardrail |

If you change `EMBEDDING_DIM` in `.env`, run the safe schema migration & batch re-embedding utility:
```bash
docker compose exec backend python -m app.knowledge.reembed
```

---

## Local Development (Without Docker)

Requires Python 3.12+, Node.js 20+, and PostgreSQL 16 with `pgvector`:

```bash
# Backend
pip install -e "./backend[test]"
cd backend && alembic upgrade head && python -m app.db.seed
uvicorn app.main:app --reload --port 8000

# Sandbox (separate terminal)
pip install -e "./sandbox[test]"
cd sandbox && python seed_sandbox.py
uvicorn app.main:app --reload --port 8001

# Frontend (separate terminal)
cd frontend && npm install && npm run dev
```

---

## API Overview

All application routes are mounted under `/api/v1` (JWT Bearer auth required except `/health` and `/auth/login`):

- **Auth:** `POST /auth/login`, `GET /auth/me`, `GET /users`
- **Cases & Streaming:** `POST /cases`, `GET /cases`, `GET /cases/{case_id}`, `POST /cases/{case_id}/messages`, `GET /cases/{case_id}/stream` (SSE), `POST /cases/{case_id}/reclassify`, `POST /cases/{case_id}/validate-resolution`
- **PRDs & Conflicts:** `GET /cases/{case_id}/prd`, `POST /prds/{prd_id}/conflicts/{conflict_id}/resolve`
- **Investigations & Approvals:** `GET /cases/{case_id}/investigations`, `GET /approvals`, `POST /approvals/{approval_id}/decide`
- **Tickets & Follow-ups:** `GET /tickets`, `PATCH /tickets/{ticket_id}`, `POST /followups/run-cycle`
- **Knowledge & Feedback:** `GET /knowledge?q=...`, `POST /knowledge`, `PATCH /knowledge/{item_id}/status`, `POST /feedback`
- **Audit, Metrics & Evals:** `GET /audit-events`, `GET /metrics/summary`, `POST /evals/run`, `GET /evals/runs`, `GET /evals/runs/{run_id}`

---

## Security & Guardrails

- **RBAC:** Enforced on both human roles (`REPORTER`, `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN`) and AI agents (`AGENT_TOOL_MATRIX` in `backend/app/tools/runtime.py`).
- **Sandbox Isolation:** `assert_sandbox_path` blocks path traversal outside `SANDBOX_REPO_PATH` and forbids modifying `rules/` or `tests/`. `assert_select_only_sql` restricts `db_query_readonly` to `SELECT` statements via the read-only `sandbox_ro` PostgreSQL role.
- **Secret & PII Redaction:** `redact_sensitive` and `redact_data` scrub Groq, Gemini/Google, OpenAI, and LangSmith keys, JWTs, Bearer tokens, DB connection passwords, and 10-digit phone numbers before prompts, logs, or LangSmith spans leave the backend.
- **Human-in-the-Loop Governance:** Creating PRs (`CREATE_PR`), approving PRDs (`APPROVE_PRD`), and resolving stakeholder conflicts (`prd_conflicts`) require explicit authorized human decisions.

---

## Testing & Evaluation

Run the backend unit, security, and live provider integration tests inside the running backend container:
```bash
docker compose exec backend python -m pytest tests -v
```

Run sandbox compliance tests:
```bash
docker compose exec sandbox sh -c "PYTHONPATH=/app pytest tests/test_dialer_compliance.py -q"
```

Run the static/API evaluation harness:
```bash
python3 evals/run_evals.py --suite mandatory_scenarios
```

---

## Documentation

Detailed engineering specifications live in [`docs/`](docs/):
- [System Architecture](docs/SYSTEM_ARCHITECTURE.md) & [Technical Decisions (ADRs)](docs/TECHNICAL_DECISIONS.md)
- [Agent Specifications](docs/AGENT_SPECIFICATIONS.md) & [Prompt Library](docs/PROMPT_LIBRARY.md)
- [API Specifications](docs/API_SPECIFICATIONS.md) & [Database Design](docs/DATABASE_DESIGN.md)
- [Security & Guardrails](docs/SECURITY_AND_GUARDRAILS.md) & [Error Handling](docs/ERROR_HANDLING_AND_RECOVERY.md)
- [Observability & Telemetry](docs/OBSERVABILITY_AND_TELEMETRY.md) & [Evaluation & Benchmarks](docs/EVALUATION_AND_BENCHMARKS.md)
