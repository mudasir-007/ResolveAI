# Changelog

> **Purpose:** Chronological, factual record of documentation, architectural, requirement, and implementation updates.
> **Rule:** Never fabricate historical entries or claim unimplemented work as completed.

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
