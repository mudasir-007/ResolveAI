# Known Limitations (7-Day MVP)

## Implemented (verified in this workspace)

- Step 1 documentation fixes (embeddings, concurrency, API endpoints, Scenario 5 design, PROJECT_STATE paths).
- Docker Compose topology: postgres, sandbox, backend, frontend, prometheus, grafana.
- CredCollect sandbox with seeded Scenario 1 dashboard bug, Scenario 3 curfew, Scenario 5 WhatsApp coupled bugs.
- Backend: JWT/RBAC guards, FakeLLM gateway, orchestrator vertical slice, core REST (`/health`, `/cases`, approvals, eval list).
- Minimal React console, eval JSONL runner, demo shell script.
- Unit tests: `backend/tests/unit/` (**5 passed**); `tool_runtime` RBAC/path tests.
- Measured evals: `python3 evals/run_evals.py` → **3/5** static checks (`pass_rate: 0.6` in `evals/last_report.json`).
- Expanded REST: reclassify, validate-resolution, PRD/conflicts, investigations, tickets, knowledge, feedback, audit-events, follow-up cycle.

## Not verified in build agent environment

- **Docker Compose end-to-end:** Docker CLI was not available in the build sandbox; `docker compose config/up` not executed here.
- **PostgreSQL integration tests:** No local Postgres during build; DB migration/seed/API integration marked **implemented, not verified**.
- **Live Groq/Gemini/OpenAI/LangSmith:** Default `LLM_USE_FAKE=true`; live provider SDK paths stub to FakeLLM without API keys.

## Out of 7-day scope (by design)

- Live GitHub/Jira/Slack integrations (local git PR adapter only).
- Full 21-table feature parity (schema models present; not all workflows/UI surfaces).
- Playwright frontend smoke (`TST-FE-01`), horizontal SSE scaling via Redis.
- Full LLM tool-calling loop for bug patching (MVP uses agent tool runtime via git adapter with rollback; expand to full `PRM-BUG-*` prompt loop in follow-up).
- Demo video recording (Deliverable #8 manual step).

## Architectural notes

- Orchestrator uses optimistic `cases.version` (ADR-009), not long `FOR UPDATE` holds.
- `knowledge_items.embedding` dimension defaults to **768** (`EMBEDDING_DIM`); change requires Alembic migration + re-embed.
- `sandbox/.git` is created at seed time and is gitignored from the outer repo.