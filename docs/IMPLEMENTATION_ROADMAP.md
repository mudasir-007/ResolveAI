# Implementation Roadmap (7-Day Execution Plan)

> **Purpose:** Dependency-ordered, phase-by-phase build roadmap aligned to the `[Specified]` **7 calendar days** submission timeline (PDF Sec 7), designed so any coding agent can implement the entire platform incrementally with zero wasted rework.
> **Priority Mandate (`[Specified]`):** Prioritize a **working end-to-end solution** covering all 5 mandatory scenarios and 6 pillars over superficial breadth.

---

## Phase Overview `[Proposed]`

```mermaid
flowchart LR
    P0["Phase 0: Docs & Spec (Done)"] --> P1["Phase 1: Core DB, Auth & Sandbox (Day 1-2)"]
    P1 --> P2["Phase 2: LLM Gateway, Memory & Knowledge (Day 2-3)"]
    P2 --> P3["Phase 3: Orchestrator, Intake & Classify (Day 3-4)"]
    P3 --> P4["Phase 4: Bug Agent & Tool Runtime (Day 4-5)"]
    P3 --> P5["Phase 5: PM Agent, Conflicts & Ownership (Day 5-6)"]
    P4 --> P6["Phase 6: Frontend Console & SSE UX (Day 6)"]
    P5 --> P6
    P6 --> P7["Phase 7: Evals, Hardening & Demo Pack (Day 7)"]
```

---

## Phase 0 — Architecture & Engineering Documentation *(Completed)*
- **Objectives:** Analyze PDF completely; create all `docs/` specifications, schemas, prompts, ADRs, observability/frontend/codebase blueprints, roadmap, and `PROJECT_STATE.md`.
- **Exit Criteria:** All `27` files in `docs/` + `START_HERE.md` validated for cross-file consistency and Mermaid syntax.

---

## Phase 1 — Infrastructure, Database, Auth/RBAC & CredCollect Sandbox (Days 1–2)
- **Dependencies:** Phase 0.
- **Objectives:** Stand up Docker Compose (`postgres` + `pgvector`, `backend`, `sandbox`, `prometheus`, `grafana`), DB schema, RBAC auth, and the complete seeded `CredCollect Sandbox` target app.
- **Tasks:**
  1. Initialize Git repo, `docker-compose.yml`, `.env.example`, `.gitignore`, `Makefile`, `backend/pyproject.toml`, `sandbox/pyproject.toml`.
  2. Implement `infra/postgres/init/01_roles.sql` (`resolveai_app` + `sandbox_ro`), `infra/prometheus/prometheus.yml`, `infra/grafana/` provisioned datasource + JSON dashboards, SQLAlchemy 2.0 ORM models for all 21 `public` tables + 5 `sandbox` tables, and initial Alembic migration (`alembic upgrade head`).
  3. Implement `auth_rbac` (`JWT`, `argon2id`, user RBAC decorators, secret/PII redactor, SQL/path guards).
  4. Build `CredCollect Sandbox` (`sandbox/`): `dashboard_service.py` (Scenario 1 bug), `dialer_service.py` + `calling_hours.yaml` (Scenario 3 intentional curfew), `whatsapp_service.py` (Scenario 5 coupled bug), `report_service.py`, seeded logs (`sandbox.jsonl`), `/metrics`, `pytest` suite, and initialized local `.git` repo.
  5. Implement `backend/app/db/seed.py` seeding 4 demo RBAC personas (`REPORTER`, `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN`) and initial `sandbox` records.
- **Deliverables:** Bootable Postgres + Sandbox + Backend + Prometheus + Grafana stack (`GET /api/v1/health`, `:9090`, `:3001`).
- **Testing & Exit Criteria:** `alembic upgrade head` succeeds; `pytest backend/tests/unit/test_rbac.py` passes; `pytest sandbox/tests/` runs showing Scenario 1 & 5 bugs fail as expected while Scenario 3 compliance test passes.

---

## Phase 2 — `llm_gateway` (`Groq->Gemini->OpenAI`), `context_memory_manager`, `knowledge_service` & Side-by-Side Observability (Days 2–3)
- **Dependencies:** Phase 1.
- **Objectives:** Build resilient `Groq -> Gemini -> OpenAI` model calling + embedding router, multi-turn memory compaction, hybrid `pgvector` + `tsvector` knowledge retrieval, and side-by-side **LangSmith + Prometheus + Postgres** telemetry.
- **Tasks:**
  1. Implement `llm_gateway` (`Groq` primary -> `Gemini` fallback 1 -> `OpenAI` fallback 2 + dedicated `Gemini`/`OpenAI` embedding chain + `FakeLLMProvider`, `FAST`/`REASONING` tiering, JSON validation + `PRM-GUARD-001` repair, exponential backoff, per-provider circuit breakers, `llm_usage_logs` persistence).
  2. Implement `audit_observability` (`structlog` JSON, `audit_events` append-only writer, `langsmith` redacted `@traceable` tracer, and `prometheus_client` `resolveai_*` metrics exposed on `/metrics`).
  3. Implement `context_memory_manager` (`WorkingMemoryPacket` builder, last-10 turn window, rolling summarization via `PRM-INTAKE-002`).
  4. Implement `knowledge_service` (chunking, embeddings, RRF hybrid search, authority weighting, `OUTDATED`/`CONFLICTING` filtering) + seed `POL-CALL-07`, `POL-FIN-01`, `DOC-WA-OLD-01` (`OUTDATED`), `DOC-WA-V2`, `BUG-HIST-04`, `PRD-HIST-02`.
- **Testing & Exit Criteria:** `TST-LLM-01`, `TST-OBS-01`, `TST-MEM-01`, `TST-KNO-01` pass; hybrid search excludes `OUTDATED` docs by default.

---

## Phase 3 — `orchestrator_engine`, `AGT-INTAKE` & `AGT-CLASSIFY` (Days 3–4)
- **Dependencies:** Phase 2.
- **Objectives:** Enable dynamic multi-turn natural-language intake, explainable 5-way classification, reclassification hooks, checkpointing, and SSE streaming.
- **Tasks:**
  1. Implement `orchestrator_engine` (turn loop, optimistic `cases.version` checks with short transactions, `workflow_checkpoints` save/resume, budget/step cap guard, declarative `policies.py`, SSE event publisher).
  2. Implement `AGT-INTAKE` (`PRM-INTAKE-001`) + non-redundancy validator.
  3. Implement `AGT-CLASSIFY` (`PRM-CLASSIFY-001`) + duplicate check + append-only `case_classifications` persistence + reclassification trigger handling.
  4. Expose `POST /api/v1/cases`, `GET /api/v1/cases`, `GET /api/v1/cases/{id}`, `POST /api/v1/cases/{id}/messages`, `GET /api/v1/cases/{id}/stream`, `POST /api/v1/cases/{id}/reclassify`.
- **Testing & Exit Criteria:** Intake -> Classify end-to-end works via API + SSE; `TST-ORC-01` crash-checkpoint resume passes; duplicate request correctly links prior case.

---

## Phase 4 — `tool_runtime`, `integration_adapters` & `AGT-BUG` (Days 4–5)
- **Dependencies:** Phase 3 + Phase 1 Sandbox.
- **Objectives:** Deliver full autonomous bug reproduction, diagnosis, sandbox patching, PR creation, Scenario 3 compliance reclassification, and Scenario 5 test-failure rollback & escalation.
- **Tasks:**
  1. Implement `tool_runtime` + `CredCollectSandboxAdapter` + `LocalGitPRAdapter` (`log_search`, `db_query_readonly`, `api_probe`, `repo_search`, `repo_read`, `reproduce_issue`, `apply_patch_sandbox`, `run_tests`, `revert_sandbox_changes`, `create_pr`).
  2. Implement `AGT-BUG` (`PRM-BUG-001..004`) including: compliance rule check -> `reclassification_trigger` (Scenario 3), passing fix -> `create_pr` + `APPROVE`/`CREATE_PR` gate (Scenario 1), failing test -> mandatory `git checkout -- .` rollback + hypothesis revision up to 3 attempts -> `EscalationPacket` ticket (Scenario 5).
  3. Expose `/investigations`, `/approvals`, `/approvals/{id}/decide`.
- **Testing & Exit Criteria:** `TST-SEC-02`, `TST-SEC-03`, `TST-TOL-01` pass; Scenarios 1, 3, and 5 execute end-to-end via API against live `CredCollect Sandbox`.

---

## Phase 5 — `prd_manager_service`, `AGT-PM`, `ownership_scheduler`, `AGT-FOLLOWUP` & `AGT-KNOWLEDGE` (Days 5–6)
- **Dependencies:** Phase 3.
- **Objectives:** Complete autonomous Product Management (Scenarios 2 & 4), post-ticket ownership & validation/reopening, and feedback learning.
- **Tasks:**
  1. Implement `prd_manager_service` with immutable `prd_versions`, unique active `prd_decisions` guard, and `prd_conflicts` blocking.
  2. Implement `AGT-PM` (`PRM-PM-001..004`) + conflict mediation endpoint (`POST /prds/{id}/conflicts/{cid}/resolve`) + approved PRD ticket breakdown.
  3. Implement `ownership_scheduler` + `AGT-FOLLOWUP` (`PRM-FOLLOWUP-001..002`) + `/tickets`, `/followups/run-cycle`, `/validate-resolution` (confirm close vs reopen).
  4. Implement `AGT-KNOWLEDGE` (`PRM-KNOWLEDGE-001`) + `POST /api/v1/feedback` + async learning on case closure.
- **Testing & Exit Criteria:** `TST-PRD-01`, `TST-PRD-02`, `TST-OWN-01`, `TST-KNO-02` pass; Scenarios 2 & 4 pass end-to-end.

---

## Phase 6 — `frontend` Web Console (Day 6)
- **Dependencies:** Phases 3–5 APIs.
- **Objectives:** Build clean, responsive React + TypeScript console surfacing every autonomous capability, HITL gate, and audit trace.
- **Tasks:**
  1. Scaffold `frontend/` (Vite + React 19 + TypeScript + Tailwind), Auth login + dev persona switcher (`REPORTER`, `PRODUCT_MANAGER`, `ENGINEER`, `ADMIN`).
  2. Build **Case Workspace** (multi-turn chat, live SSE Agent Trace panel, classification badge & history modal, validation banner).
  3. Build **PRD & Conflict Studio** (structured PRD viewer, version selector/diff, Agreed Decisions lock list, Conflict Resolution UI).
  4. Build **Bug Investigation & Approvals Queue** (RCA evidence, Git diff viewer, pytest log viewer, PR/PRD approval buttons, Tickets tracker).
  5. Build **Knowledge, Audit & Evals Console** (KB search/status toggle, feedback form, audit events & token/USD cost summary, Eval runner trigger + scorecards, plus quick links to **Grafana `:3001`**, **Prometheus `:9090`**, and **LangSmith** traces per [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md)).
- **Testing & Exit Criteria:** `npm run build` succeeds cleanly; `TST-FE-01` Playwright smoke passes across Scenarios 1–5.

---

## Phase 7 — AI Evaluation Harness, Stress Testing & Final Deliverables (Day 7)
- **Dependencies:** Phases 1–6.
- **Objectives:** Execute full AI eval suite, record real benchmark numbers, write setup & limitations guides, polish commit history, and record demonstration video.
- **Tasks:**
  1. Implement `evals/datasets/` (`mandatory_scenarios.jsonl`, `pillar_regression.jsonl`, `adversarial_security.jsonl`), `evals/scorers/`, and `evals/run_evals.py` + `POST /api/v1/evals/*`.
  2. Run full live eval suite; update [EVALUATION_AND_BENCHMARKS.md](EVALUATION_AND_BENCHMARKS.md) with real measured scores, latency, and token costs!
  3. Update `README.md` (repo root + `docs/`), `PROJECT_STATE.md`, and `CHANGELOG.md` with exact verified commands and known limitations.
  4. Record short demonstration video covering all 5 mandatory scenarios, HITL approvals, live audit trail, and eval results.
- **Exit Criteria:** All 8 deliverables (`FR-DEL-01..08`) complete, verified end-to-end in clean `docker compose up` environment.
