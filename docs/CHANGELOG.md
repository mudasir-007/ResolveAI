# Changelog

> **Purpose:** Chronological, factual record of documentation, architectural, requirement, and implementation updates.
> **Rule:** Never fabricate historical entries or claim unimplemented work as completed.

---

## [0.5.2-observability] — 2026-12-13

### Added
- Integrated **Grafana Loki** (`3.1.1`) and **Promtail** (`3.1.1`) into `docker-compose.yml` (`infra/loki/loki-config.yml`, `infra/promtail/promtail-config.yml`) to aggregate container logs across the stack.
- Provisioned Grafana `Loki` datasource (`infra/grafana/provisioning/datasources/loki.yml`) alongside `Prometheus` (`uid: prometheus`), and upgraded `infra/grafana/dashboards/resolveai_llm_gateway.json` with failover/circuit-breaker timeseries and a live Loki logs panel (`{compose_service=~"backend|sandbox"}`).
- Unified backend (`structlog` + `uvicorn` + `trace_id` contextvars) and CredCollect Sandbox stdout logging to emit redacted single-line JSON logs with `service`, `level`, and `trace_id` metadata.
- Added a **Loki Logs (Grafana)** launcher card to `frontend/src/pages/ObservabilityPage.tsx` (`VITE_LOKI_URL` / Grafana Explore deep link).

---

## [0.5.1-auth] — 2026-12-13

### Changed
- Enforced strict email + password authentication across the platform and removed the one-click Quick Persona Switcher from `LoginPage` and `AppShell`.
- Added self-service **Reporter** registration (`POST /api/v1/auth/register`) always pinned to role `REPORTER`.
- Added Admin-only staff account creation (`POST /api/v1/users`) restricted to the single `ADMIN` account for creating `PRODUCT_MANAGER` and `ENGINEER` users (explicitly blocking creation of a second `ADMIN` account).
- Added `/admin` staff provisioning form (`AdminPage.tsx`) and bespoke SVG logo/favicon (`frontend/public/favicon.svg`, `BrandMark.tsx`).

---

## [0.5.0-console] — 2026-12-13

### Added
- Replaced the 62-line MVP in `frontend/` with the full production-grade **ResolveAI Console**:
  - 14 routes (`/login`, `/`, `/cases`, `/cases/new`, `/cases/:caseId`, `/approvals`, `/tickets`, `/knowledge`, `/observability`, `/evals`, `/sandbox`, `/admin`, `/settings`, `*`) with lazy code splitting and role-scoped RBAC controls.
  - Design system tokens (`src/styles/tokens.css`, `globals.css`) supporting WCAG-AA light/dark themes with FOUC-free initialization in `frontend/index.html`.
  - Typed API client (`src/api/client.ts`), Zod v4 response schemas (`src/types/schemas.ts`), and `fetch()` + `ReadableStream` authenticated SSE client (`src/api/stream.ts`) with `Last-Event-ID` exponential-backoff reconnect.
  - Sanitized Markdown (`react-markdown` + `rehype-sanitize`), unified/split diff viewer (`diff`), Recharts analytics, global Command Palette (`⌘/Ctrl+K`), dev Persona Switcher, and Nginx proxy configuration (`frontend/nginx.conf`) including `/api/` SSE pass-through and `/sandbox-api/` proxy.
- Added unit/component test suite (`Vitest` + `React Testing Library` + `MSW`) and Playwright E2E suite (`frontend/e2e/scenarios.spec.ts`) covering RBAC 403 handling and `EVAL-SCN-01` through `EVAL-SCN-05`.
- Updated `docs/FRONTEND_ARCHITECTURE.md` to document the implemented console modules and graceful backend-contract fallbacks.

---

## [0.4.0-mvp] — 2026-12-12

### Added
- ResolveAI MVP codebase: `backend/`, `sandbox/`, `frontend/`, `evals/`, `infra/`, `docker-compose.yml`, `README.md`, `scripts/demo_all_scenarios.sh`, `resolveai-project.zip`.
- ADR-009 optimistic concurrency; `docs/KNOWN_LIMITATIONS.md`.

### Tested
- Backend unit tests (3 passed); sandbox dialer compliance (1 passed); whatsapp tests fail as expected with seeded bugs.

---

## [0.3.0-docs] — 2026-12-12

### Changed (pre-implementation spec fixes)
- Replaced hard-coded embedding dimension `1536` with configurable `EMBEDDING_PROVIDER` / `EMBEDDING_MODEL` / `EMBEDDING_DIM` aligned to `vector(EMBEDDING_DIM)`.
- Concurrency: orchestrator uses optimistic `cases.version` / `prds.version` (ADR-009); removed long-hold `SELECT ... FOR UPDATE` guidance across architecture docs.
- API: documented `GET /api/v1/health`, `GET /api/v1/cases`, `GET /api/v1/evals/runs` in detail.
- Sandbox: pinned deterministic Scenario 5 WhatsApp coupled-bug design and curfew `>= 19 OR < 8` semantics.
- `PROJECT_STATE.md`: corrected repository path and git-status wording.

---

## [0.2.0-docs] — 2026-12-12

### Added & Confirmed
- Added [OBSERVABILITY_AND_TELEMETRY.md](OBSERVABILITY_AND_TELEMETRY.md), [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md), [CODEBASE_FILE_BLUEPRINT.md](CODEBASE_FILE_BLUEPRINT.md), [MASTER_BUILD_PROMPT.md](MASTER_BUILD_PROMPT.md), and root `START_HERE.md` for seamless portable `.zip` handoff.
- Incorporated confirmed user stack selections (`ADR-007`, `ADR-008`, resolving `OQ-01`):
  - **LLM Fallback Chain:** **Groq API (Primary)** -> **Gemini API (Fallback 1)** -> **OpenAI API (Fallback 2)** + Gemini/OpenAI vector embeddings.
  - **Side-by-Side Observability:** **LangSmith** + **Prometheus** + **Grafana** + PostgreSQL `audit_events`.
- Normalized all documentation cross-links to portable relative paths.

---

## [0.1.0-docs] — 2026-12-12

### Added
- Created complete pre-implementation engineering documentation package in `docs/` derived from `AI Engg Assignment - 2026-27 (1).pdf` and `prompt.txt`.
- Documented all functional requirements (`FR-ING-*`, `FR-CLS-*`, `FR-BUG-*`, `FR-PRD-*`, `FR-OWN-*`, `FR-KNO-*`, `FR-SCN-01..05`, `FR-DEL-01..08`) and non-functional requirements (`NFR-*`) with full PDF source traceability in [REQUIREMENTS.md](REQUIREMENTS.md).
- Designed proposed **ResolveAI** control-plane architecture, 6 specialized agents (`AGT-INTAKE`, `AGT-CLASSIFY`, `AGT-BUG`, `AGT-PM`, `AGT-FOLLOWUP`, `AGT-KNOWLEDGE`), 21 PostgreSQL/`pgvector` tables, `/api/v1/*` REST + SSE endpoints, 16 versioned prompt templates, security/RBAC guardrails, and the **CredCollect Sandbox** specification ([SANDBOX_APPLICATION_SPEC.md](SANDBOX_APPLICATION_SPEC.md)).
- Recorded initial Architecture Decision Records (`ADR-001` through `ADR-006`) in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md) as `Proposed` pending implementation/confirmation.
- Logged open ambiguities and clarifying questions (`OQ-01` through `OQ-09`) in [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md).
- Created `PROJECT_STATE.md` ([PROJECT_STATE.md](PROJECT_STATE.md)) as the persistent AI agent handoff source of truth.
