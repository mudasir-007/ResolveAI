# Project State (Persistent AI Agent Handoff Document)

> **Last build session:** `2026-12-12T23:55:00+05:30` — Phases 1–7 MVP implemented in-repo; Docker/Postgres E2E **not verified** in build agent environment.

---

## 1. Project Identity

- **Project Name:** ResolveAI + CredCollect Sandbox
- **Repository Location:** `/Users/sharmat/Downloads/Doc_repo-main` (portable; unzip anywhere)
- **Stack:** FastAPI backend, React 19 minimal console, PostgreSQL 16 + pgvector, Docker Compose (6 services), FakeLLM default, Groq→Gemini→OpenAI chain when `LLM_USE_FAKE=false`

---

## 2. Current Overall Status

| Area | Status |
|---|---|
| Phase 0 docs | **Complete** (Step 1 spec fixes applied) |
| Phase 1 infra + sandbox | **Implemented**; Docker boot **not verified** here |
| Phase 2 LLM/observability/memory | **Partial** — FakeLLM, metrics mount, KB seed script; LangSmith fail-open stub |
| Phase 3 orchestrator + intake/classify | **Implemented** MVP |
| Phase 4 bug agent + tools | **Implemented** MVP (git adapter + rollback); not full LLM tool loop |
| Phase 5 PRD/conflicts/ownership | **Partial** — PRD versions/decisions/conflicts; follow-up scheduler minimal |
| Phase 6 frontend | **Minimal** console |
| Phase 7 evals | **Measured runner** — `evals/last_report.json` **pass_rate 0.6 (3/5)** static; 2/5 need `EVAL_LIVE_API=1` |

---

## 3. Tests Executed (real)

| Command | Result |
|---|---|
| `cd backend && PYTHONPATH=. pytest tests/unit -q` | **3 passed** |
| `cd sandbox && PYTHONPATH=. pytest tests/test_dialer_compliance.py -q` | **1 passed** |
| `cd sandbox && PYTHONPATH=. pytest tests/test_whatsapp.py -q` | **3 failed, 1 error** — **expected** with seeded Scenario 5 bugs (no Postgres for async test) |
| `python3 evals/run_evals.py` | **3/5 passed** (SCN 01/03/05 sandbox-measured; SCN 02/04 need live API) |
| `PYTHONPATH=backend pytest backend/tests/unit -q` | **5 passed** |

---

## 4. Immediate Commands for Verifier

```bash
cp .env.example .env
docker compose up -d --build
docker compose exec backend python -m app.db.seed
docker compose exec sandbox python seed_sandbox.py
./scripts/demo_all_scenarios.sh
```

---

## 5. Deliverables

- Full tree under repo root + **`resolveai-project.zip`**
- `BUILD_LOG.md`, `docs/KNOWN_LIMITATIONS.md`, `README.md`

---

## 6. Next Steps (post-MVP)

- Live LLM tool-calling for bug patches (remove hardcoded fix paths in `bug_agent.py`)
- Redis SSE fan-out, Playwright `TST-FE-01`, measured eval suite against running API
- GitHub/Jira/Slack adapters behind feature flags