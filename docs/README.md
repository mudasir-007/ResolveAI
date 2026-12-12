# ResolveAI — Autonomous AI Product & Engineering Agent Documentation

> **Entry Point for Engineers and AI Coding Agents**
> **Current Implementation Status:** **Phase 0 Complete (Architecture & Engineering Documentation Package)** | Application Source Code: **Not Started** (ready for Phase 1 implementation).

---

## 1. Project Name, Problem & Solution

- **Project Name:** **ResolveAI** (`[Proposed]` platform name) + **CredCollect Sandbox** (`[Proposed]` Deliverable #4 target sandbox application).
- **Problem Being Solved (`[Specified]`):** Business and operations teams in fast-growing organizations raise incomplete, ambiguous requests (*"The dashboard is not working"*, *"Customers are not receiving WhatsApp messages"*, *"The system is not allowing agents to call customers after 7 PM. Please fix this"*, *"We need AI to improve agent productivity"*), requiring excessive manual back-and-forth by product and engineering teams.
- **High-Level Solution (`[Specified]` + `[Proposed]`):** An AI-native platform where users describe issues in natural language and the platform takes autonomous end-to-end ownership: gathering missing context dynamically (no rigid questionnaires), performing explainable & revisitable classification, reproducing & fixing safe sandbox bugs via authorized tools + tests + human-reviewed PRs, acting as an autonomous Product Manager with versioned living PRDs that preserve prior agreements and surface stakeholder conflicts, tracking post-ticket ownership/validation/reopening, and continuously learning from history and human corrections.

---

## 2. Main Features (`[Specified]`)

1. **Intelligent Requirement Gathering (`AGT-INTAKE`):** Dynamic non-scripted clarifying dialogue, ambiguity/assumption challenging, cross-turn memory, zero redundant questions, dynamic sufficiency scoring.
2. **Intelligent Classification (`AGT-CLASSIFY`):** 5-category classification (`BUG`, `NEW_FEATURE`, `ENHANCEMENT`, `CONFIG_OR_OPERATIONAL`, `DUPLICATE`) with grounded rationale and dynamic reclassification on contradicting evidence.
3. **Autonomous Bug Resolution (`AGT-BUG`):** Reproduces bugs, inspects logs/DB/APIs/code via authorized read-only integrations, patches safely in `CredCollect Sandbox`, runs `pytest`, recovers/rolls back on test failures, opens PRs for review, and escalates unresolved bugs with full diagnostic packets—never making unauthorized production changes.
4. **Autonomous Product Management (`AGT-PM`):** Challenges solution-first pitches, identifies affected users/impact/dependencies/alternatives/edge cases, creates living versioned PRDs, protects agreed decisions (`prd_decisions`), surfaces contradictory stakeholder inputs (`prd_conflicts`), routes approvals, and generates engineering tickets.
5. **Ownership & Follow-ups (`AGT-FOLLOWUP` + `ownership_scheduler`):** Tracks tickets/blockers/pending approvals, nudges stakeholders, updates requesters, validates delivered fixes, reopens unsuccessful resolutions, and keeps an immutable audit trail.
6. **Knowledge & Continuous Learning (`AGT-KNOWLEDGE` + `knowledge_service`):** Indexes resolved bugs, product docs, historical PRDs, duplicates, business rules, and human feedback corrections while excluding outdated docs and flagging conflicts.

---

## 3. Technology Stack

- **Specified by PDF:** Free choice of technology stack, AI models, and architecture; must demonstrate multi-conversation context, dynamic decision-making, tool calling, persistent state, HITL, RBAC, observability/auditability, failure recovery, AI evaluation, and latency/cost awareness.
- **Proposed Architecture Stack (`[Proposed]`):**
  - **Backend / Orchestrator:** Python `3.12+`, FastAPI, Pydantic v2, SQLAlchemy 2.0 (async) + Alembic.
  - **Database & Vector Memory:** PostgreSQL `16` + `pgvector` (`vector(EMBEDDING_DIM)` HNSW + native `tsvector` GIN hybrid search).
  - **AI Orchestration & LLM Gateway (`[Confirmed]`):** Custom transparent typed state-machine (`orchestrator_engine`) + tiered `llm_gateway` with ordered fallback chain **Groq API (Primary) -> Gemini API (Fallback 1) -> OpenAI API (Fallback 2)** plus **Gemini/OpenAI** embeddings.
  - **Observability Stack (`[Confirmed]`):** Side-by-side **LangSmith** (`@traceable` redacted spans), **Prometheus** (`/metrics` custom counters/histograms), **Grafana** (auto-provisioned dashboards), `structlog` JSON logs, and PostgreSQL `audit_events`.
  - **Frontend Console:** React `19`, TypeScript, Vite, Tailwind CSS, REST + Server-Sent Events (SSE) (detailed in [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md)).
  - **Target Sandbox (`Deliverable #4`):** Python FastAPI **CredCollect Sandbox** (`sandbox/`) with seeded defects, compliance rules, JSONL logs, read-only DB role `sandbox_ro`, `pytest` suite, and local `.git` repo.
  - **Evaluation Framework (`Deliverable #5`):** Python `evals/` deterministic + LLM-as-judge runner persisted to PostgreSQL.

---

## 4. Architecture Overview

**ResolveAI** strictly isolates probabilistic AI agents (`AGT-*`) from deterministic software infrastructure (`orchestrator_engine`, `auth_rbac`, `tool_runtime`, `prd_manager_service`, `llm_gateway`, `audit_observability`). Agents emit validated Pydantic proposals and invoke RBAC-scoped tools; deterministic code enforces permissions, SQL/path boundaries, immutable decision protection, sandbox `git checkout` rollbacks on test failure, token/cost caps, and HITL approval gates.

---

## 5. Instructions for a New AI Agent (Start Here!)

If you are a new AI coding agent picking up this project without access to prior chat sessions or the original PDF:

1. **Read [PROJECT_STATE.md](PROJECT_STATE.md) FIRST** — gives current build progress, pending tasks in exact execution order, blockers, and handoff rules.
2. **Read [MASTER_BUILD_PROMPT.md](MASTER_BUILD_PROMPT.md), [SYSTEM_BLUEPRINT.md](SYSTEM_BLUEPRINT.md), [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md), and [CODEBASE_FILE_BLUEPRINT.md](CODEBASE_FILE_BLUEPRINT.md)** — understand the separation between modules, agents, observability, frontend, and exact file layout.
3. **Read [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md)** — execute Phase 1 -> Phase 7 strictly in dependency order.
4. **Before coding any component**, read its detailed spec below (`DATABASE_DESIGN.md`, `API_SPECIFICATIONS.md`, `AGENT_SPECIFICATIONS.md`, `SANDBOX_APPLICATION_SPEC.md`, `OBSERVABILITY_AND_TELEMETRY.md`, `FRONTEND_ARCHITECTURE.md`, `PROMPT_LIBRARY.md`, `SECURITY_AND_GUARDRAILS.md`).
5. **Check [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md)** for remaining `[Unresolved]` decisions (`OQ-02..09`) before assuming external SaaS credentials.
6. **Update `PROJECT_STATE.md` and `CHANGELOG.md`** after every meaningful milestone you implement and verify.

---

## 6. Complete Documentation Directory Guide

| Document | Purpose |
|---|---|
| [README.md](README.md) | Documentation entry point, navigation, and onboarding guide (this file) |
| [PROJECT_STATE.md](PROJECT_STATE.md) | **Persistent AI handoff state, implemented inventory, and exact next tasks** |
| [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) | Plain-language & technical overview, actors, scope, and deliverables |
| [REQUIREMENTS.md](REQUIREMENTS.md) | Full `FR-*` and `NFR-*` traceability matrix mapped to PDF pages |
| [SYSTEM_BLUEPRINT.md](SYSTEM_BLUEPRINT.md) | End-to-end topology, data flows, lifecycle & deployment Mermaid diagrams |
| [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) | Implementation-level design for every software module & trade-offs |
| [CODEBASE_FILE_BLUEPRINT.md](CODEBASE_FILE_BLUEPRINT.md) | **Exact target file-by-file tree across `backend/`, `sandbox/`, `frontend/`, `infra/`, `evals/`** |
| [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) | React 19 + TypeScript + Vite SPA layout, SSE streaming hook & all 6 console screens |
| [OBSERVABILITY_AND_TELEMETRY.md](OBSERVABILITY_AND_TELEMETRY.md) | **Side-by-side LangSmith + Prometheus + Grafana + Postgres audit architecture** |
| [MASTER_BUILD_PROMPT.md](MASTER_BUILD_PROMPT.md) | Copy-pasteable kickoff prompt & guardrails for the implementing Pro model |
| [AGENT_SPECIFICATIONS.md](AGENT_SPECIFICATIONS.md) | 21-point behavioral contracts for all 6 AI agents & orchestration rules |
| [API_SPECIFICATIONS.md](API_SPECIFICATIONS.md) | Proposed REST `/api/v1/*` and SSE contracts, JSON examples & status codes |
| [DATABASE_DESIGN.md](DATABASE_DESIGN.md) | 21-table PostgreSQL + `pgvector` schema, ER diagram, indexes & DDL |
| [DATA_DESIGN.md](DATA_DESIGN.md) | Pydantic v2 DTOs, JSON schemas, privacy rules & seed/eval datasets |
| [SANDBOX_APPLICATION_SPEC.md](SANDBOX_APPLICATION_SPEC.md) | Deliverable #4 CredCollect Sandbox spec with seeded Scenarios 1, 3, & 5 |
| [WORKFLOW_AND_SEQUENCE_DIAGRAMS.md](WORKFLOW_AND_SEQUENCE_DIAGRAMS.md) | Sequence & flow diagrams for Scenarios 1–5, ownership & validation |
| [PROMPT_LIBRARY.md](PROMPT_LIBRARY.md) | 16 versioned prompt templates (`PRM-*`) with variables and schemas |
| [EVALUATION_AND_BENCHMARKS.md](EVALUATION_AND_BENCHMARKS.md) | Deterministic + LLM-judge eval framework, target metrics & datasets |
| [SECURITY_AND_GUARDRAILS.md](SECURITY_AND_GUARDRAILS.md) | RBAC matrix, sandbox locks, prompt injection defenses & threat model |
| [ERROR_HANDLING_AND_RECOVERY.md](ERROR_HANDLING_AND_RECOVERY.md) | Error codes, retries, circuit breakers, patch rollback & checkpoints |
| [INTEGRATION_SPECIFICATIONS.md](INTEGRATION_SPECIFICATIONS.md) | Adapter contracts for LLM, Sandbox, Git/PR, Ticketing & Notifications |
| [DEPLOYMENT_AND_INFRASTRUCTURE.md](DEPLOYMENT_AND_INFRASTRUCTURE.md) | Proposed Docker Compose, env vars, CI/CD & scaling topology |
| [TESTING_STRATEGY.md](TESTING_STRATEGY.md) | Multi-layer test plan & concrete test cases per module |
| [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md) | ADR decision log covering proposed & rejected approaches |
| [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md) | Prioritized ambiguities, assumptions, risks & questions |
| [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) | Dependency-ordered 7-day execution plan (Phases 0–7) |
| [CHANGELOG.md](CHANGELOG.md) | Chronological change record |
