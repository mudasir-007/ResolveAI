# Deployment and Infrastructure

> **Purpose:** Runtime requirements, local development setup, Docker Compose topology, proposed environment variables, database initialization, CI/CD pipeline, and scaling strategy for **ResolveAI**.
> **Important Notice:** All commands, Dockerfiles, dependency manifests, and environment variable names below are **`[Proposed]`** target configurations to be implemented during Roadmap Phases 1–7 (nothing is built or executed yet).

---

## 1. Runtime & Dependency Requirements `[Proposed]`

| Component | Target Runtime | Key Dependencies |
|---|---|---|
| **Backend (`backend/`)** | Python `3.12+`, `uv` or `pip` | `fastapi`, `uvicorn[standard]`, `pydantic>=2.9`, `pydantic-settings`, `sqlalchemy[asyncio]>=2.0`, `asyncpg`, `alembic`, `pgvector`, `httpx`, `structlog`, `pyjwt`, `argon2-cffi`, `groq`, `google-genai`, `openai`, `langsmith`, `prometheus-client`, `prometheus-fastapi-instrumentator`, `pytest`, `pytest-asyncio` |
| **Sandbox (`sandbox/`)** | Python `3.12+` | `fastapi`, `uvicorn`, `sqlalchemy[asyncio]`, `asyncpg`, `pyyaml`, `prometheus-fastapi-instrumentator`, `pytest` |
| **Frontend (`frontend/`)** | Node.js `20 LTS` / `22 LTS` | `react@19`, `vite`, `typescript`, `tailwindcss`, `lucide-react` |
| **Database** | PostgreSQL `16` + `pgvector` (`pgvector/pgvector:pg16`) | `vector` extension (`vector(EMBEDDING_DIM)`), `pgcrypto` |
| **Observability** | Docker + Cloud (`[Confirmed]`) | `prom/prometheus`, `grafana/grafana`, LangSmith SaaS (`LANGSMITH_API_KEY`) |
| **Containers** | Docker `24+` & Docker Compose `v2+` | 6-service orchestration |

---

## 2. Proposed Environment Variables (`.env.example`) `[Proposed]`

> **Security Rule:** Never commit actual secrets into `.env` or Git; copy `.env.example` to `.env` locally.

| Variable Name | Required | Example / Default `[Proposed]` | Purpose |
|---|---|---|---|
| `APP_ENV` | Yes | `development` | `development` \| `staging` \| `production` |
| `DATABASE_URL` | Yes | `postgresql+asyncpg://resolveai_app:devpass@postgres:5432/resolveai` | Primary async SQLAlchemy DSN |
| `SANDBOX_RO_DATABASE_URL` | Yes | `postgresql+asyncpg://sandbox_ro:readonlypass@postgres:5432/resolveai` | Read-only DSN for `AGT-BUG` SQL diagnostics |
| `JWT_SECRET_KEY` | Yes | `<32-byte-random-hex>` | Signs user Bearer JWTs |
| `LLM_PROVIDER_ORDER` | Yes | `groq,gemini,openai` | `[Confirmed]` Ordered fallback chain (`Groq -> Gemini -> OpenAI`) |
| `GROQ_API_KEY` | Yes | `<groq-api-key>` | `[Confirmed]` Primary LLM API key |
| `GROQ_FAST_MODEL` | Yes | `llama-3.1-8b-instant` *(verify active Groq ID)* | Primary fast tier model on Groq |
| `GROQ_REASONING_MODEL` | Yes | `llama-3.3-70b-versatile` *(verify active Groq ID)* | Primary reasoning/coding model on Groq |
| `GEMINI_API_KEY` | Yes | `<gemini-api-key>` | `[Confirmed]` Fallback 1 LLM & embedding API key |
| `GEMINI_FAST_MODEL` | Yes | `gemini-2.5-flash` | Fallback 1 fast model |
| `GEMINI_REASONING_MODEL` | Yes | `gemini-2.5-pro` | Fallback 1 reasoning model |
| `OPENAI_API_KEY` | Yes | `<openai-api-key>` | `[Confirmed]` Fallback 2 LLM & embedding API key |
| `OPENAI_FAST_MODEL` | Yes | `gpt-4o-mini` | Fallback 2 fast model |
| `OPENAI_REASONING_MODEL` | Yes | `gpt-4o` | Fallback 2 reasoning model |
| `EMBEDDING_PROVIDER_ORDER` | Yes | `gemini,openai` | Dedicated embedding failover order (Groq has no embeddings) |
| `EMBEDDING_PROVIDER` | Yes | `gemini` | Active embedding provider for indexing (`gemini` \| `openai`); separate from chat `LLM_PROVIDER_ORDER` |
| `EMBEDDING_MODEL` | Yes | `gemini-embedding-001` | Model id for the active provider (must match provider docs) |
| `EMBEDDING_DIM` | Yes | `768` | **Must match** model output dimension and Alembic `vector(N)` on `knowledge_items.embedding` (re-migrate if changed). `gemini-embedding-001`: use `output_dimensionality`; `text-embedding-3-small`: set `dimensions=EMBEDDING_DIM` |
| `EMBEDDING_MODEL_GEMINI` | No | `gemini-embedding-001` | Legacy alias; prefer `EMBEDDING_MODEL` when `EMBEDDING_PROVIDER=gemini` |
| `EMBEDDING_MODEL_OPENAI` | No | `text-embedding-3-small` | Fallback OpenAI embedding model when provider order fails over |
| `LANGSMITH_TRACING` | No | `true` | `[Confirmed]` Enables LangSmith tracing |
| `LANGSMITH_API_KEY` | Conditional | `<langsmith-api-key>` | `[Confirmed]` LangSmith API credential (fail-open if blank) |
| `LANGSMITH_PROJECT` | No | `resolveai-dev` | LangSmith project workspace name |
| `LANGSMITH_ENDPOINT` | No | `https://api.smith.langchain.com` | LangSmith ingestion endpoint |
| `PROMETHEUS_ENABLED` | No | `true` | `[Confirmed]` Exposes `/metrics` endpoint |
| `GRAFANA_ADMIN_USER` | No | `admin` | `[Confirmed]` Grafana local UI login |
| `GRAFANA_ADMIN_PASSWORD` | No | `admin1234` | Change in non-local deployments |
| `SANDBOX_BASE_URL` | Yes | `http://sandbox:8001` | Target CredCollect Sandbox API endpoint |
| `SANDBOX_REPO_PATH` | Yes | `/workspace/sandbox` | Strict filesystem root lock for code/log tools & git |
| `MAX_CASE_STEPS_PER_TURN` | No | `8` | Hard orchestrator loop cap |
| `MAX_PATCH_ATTEMPTS` | No | `3` | Retry cap before failed-fix escalation |
| `MAX_CASE_COST_USD` | No | `2.00` | Per-case LLM spending circuit breaker |
| `FOLLOWUP_POLL_SECONDS` | No | `60` (dev) / `900` (prod) | `ownership_scheduler` interval |
| `GIT_PROVIDER` | No | `local` (`local` \| `github`) | Optional external GitHub PR toggle |
| `TICKET_PROVIDER` | No | `internal` (`internal` \| `jira`) | Optional external Jira toggle |
| `NOTIFY_PROVIDER` | No | `in_app` (`in_app` \| `slack`) | Optional Slack webhook toggle |

---

## 3. Docker Compose Topology `[Proposed]`

Six cohesive services inside `docker-compose.yml`:
1. **`postgres` (`pgvector/pgvector:pg16`, Port `5432`):** Hosts `public` + `sandbox` schemas; initialization script `infra/postgres/init/01_roles.sql` creates `resolveai_app` (with `REVOKE UPDATE, DELETE ON audit_events`) and `sandbox_ro` (`SELECT` on `sandbox.*` only).
2. **`sandbox` (`./sandbox/Dockerfile`, Port `8001`):** Runs CredCollect Sandbox FastAPI app + `/metrics`; mounts shared `sandbox_repo` volume (isolated local Git repository) and `sandbox_logs` volume (`logs/sandbox.jsonl`).
3. **`backend` (`./backend/Dockerfile`, Port `8000`):** Runs Alembic migrations (`alembic upgrade head`), optional seed script (`python -m app.db.seed`), FastAPI (`uvicorn app.main:app`), `/metrics` Prometheus instrumentation, LangSmith async tracer, and embedded `ownership_scheduler` worker; mounts `sandbox_repo` (read/write restricted solely to `sandbox/`) and `sandbox_logs` (read-only mount!).
4. **`frontend` (`./frontend/Dockerfile`, Port `3000`):** Multi-stage Node Vite build served via Nginx, proxying `/api/*` to `http://backend:8000`.
5. **`prometheus` (`prom/prometheus:latest`, Port `9090`):** Mounts `infra/prometheus/prometheus.yml` scraping `backend:8000/metrics` and `sandbox:8001/metrics`.
6. **`grafana` (`grafana/grafana:latest`, Port `3001`):** Mounts `infra/grafana/provisioning/` and `infra/grafana/dashboards/` for zero-click pre-built LLM & agent workflow dashboards.

---

## 4. Database Setup & Proposed Local Commands `[Proposed]`

*(To be verified and frozen in `README.md` once code scaffolding in Phase 1 is complete.)*

```bash
# Proposed local startup workflow (Docker)
cp .env.example .env
docker compose up --build -d

# Proposed DB migration & initial seed (inside backend container)
docker compose exec backend alembic upgrade head
docker compose exec backend python -m app.db.seed

# Proposed standalone evaluation run
docker compose exec backend python -m evals.run_evals --suite mandatory_scenarios
```

---

## 5. CI/CD Pipeline Strategy `[Proposed]`

GitHub Actions (`.github/workflows/ci.yml`) on every PR / push to `main`:
1. **Lint & Typecheck:** `ruff check`, `mypy backend/app`, `tsc --noEmit` + `eslint` on `frontend/`.
2. **Backend & Sandbox Unit + Integration Tests:** Ephemeral `pgvector:pg16` service container -> `alembic upgrade head` -> `pytest backend/tests` (using deterministic `FakeLLMProvider`, testing RBAC, conflict locks, rollback, API contracts) + `pytest sandbox/tests` (verifying baseline sandbox behaviors & intentional bugs match expectations).
3. **Frontend Build:** `npm run build`.
4. **Nightly / Manual AI Live Eval Gate:** Runs `evals/run_evals.py --suite mandatory_scenarios` with live LLM key (skipped on forks without secrets) to detect prompt/model regressions.

---

## 6. Monitoring, Logging & Scaling `[Proposed]`

- **Structured Logging:** `structlog` writes single-line JSON logs (`timestamp`, `level`, `trace_id`, `case_id`, `agent_id`, `event`, `latency_ms`) to stdout for Docker/Cloud log aggregation.
- **Health Checks & Observability:** `GET /api/v1/health` validates DB `SELECT 1`, `pgvector` availability, `SANDBOX_BASE_URL/health`, and per-provider `llm_gateway` circuit-breaker states (`groq`, `gemini`, `openai`); Prometheus scrapes `GET /metrics` -> Grafana `:3001`, while LangSmith captures trace hierarchies asynchronously. See [OBSERVABILITY_AND_TELEMETRY.md](OBSERVABILITY_AND_TELEMETRY.md).
- **Scaling Path:**
  - *Single-VM / Assignment Deployment:* Docker Compose handles 20+ concurrent active cases comfortably.
  - *Horizontal Scale:* Move SSE event fan-out from in-memory `asyncio.Queue` to Redis Pub/Sub and extract `ownership_scheduler` into its own container replica (`worker`) with PostgreSQL advisory/skip-locked task claims (`FOR UPDATE SKIP LOCKED`) so multiple backend replicas never double-send follow-ups.
- **Production Hardening Checklist:** Enable TLS reverse proxy (Caddy/ALB), strict `CORS_ORIGINS`, rotate `JWT_SECRET_KEY`, run `backend` as non-root UID, and disable demo seed endpoints in `APP_ENV=production`.
