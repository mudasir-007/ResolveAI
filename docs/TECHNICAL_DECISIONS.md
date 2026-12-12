# Technical Decisions Log (Architecture Decision Records)

> **Purpose:** Auditable Architecture Decision Record (ADR) log covering considered, rejected, and proposed approaches with concrete trade-offs and reasoning (directly satisfying PDF Section 6: *"Maintain a decision log covering the approaches you considered, rejected and implemented, along with your reasoning"*).
> **Status Policy:** Per documentation accuracy rules, architectural choices made prior to stakeholder sign-off and implementation carry status **`Proposed`** (none are marked `Accepted` until implemented and verified). Alternatives explicitly ruled out carry status **`Rejected`**.

---

## ADR-001: Explicit Python State-Machine Orchestrator vs. Heavy Agent Frameworks
- **Date:** 2026-12-12
- **Status:** `Proposed`
- **Context:** The platform requires dynamic multi-agent routing, checkpointing, reclassification loops, budget limits, RBAC gates, and the explicit ability to modify a core workflow live during evaluation (PDF Sec 3 & 6).
- **Problem:** Heavy multi-agent frameworks (CrewAI, AutoGen, deep LangChain chains) hide control flow, prompt assembly, and error handling inside framework abstractions, complicating live workflow edits and fine-grained determinism.
- **Chosen Approach:** Build a lightweight, explicit Python 3.12 async orchestrator (`orchestrator_engine`) backed by declarative routing policies (`policies.py`), Pydantic v2 agent I/O contracts, and PostgreSQL `workflow_checkpoints`.
- **Alternatives Considered:**
  1. *CrewAI / AutoGen (`Rejected`)*: Too opinionated around conversational agent-to-agent chatter; harder to enforce deterministic `prd_decisions` locks, exact `git checkout` rollbacks, and live debugging.
  2. *LangGraph (`Rejected`)*: Viable graph abstraction, but adds dependency lock-in when a clean ~250-line async Python loop + Postgres checkpoints is easier to explain from first principles and directly honors the PDF's *"not how many frameworks you use"* philosophy.
- **Reasons:** Total transparency, trivial live workflow modification, deterministic enforcement of RBAC/HITL/budgets around probabilistic LLM calls.
- **Trade-offs & Consequences:** Must maintain our own checkpoint serialization and retry loop (~200–300 LoC), which is well worth the clarity and control.

---

## ADR-002: Single PostgreSQL 16 + `pgvector` vs. Separate Vector Database
- **Date:** 2026-12-12
- **Status:** `Proposed`
- **Context:** Platform needs relational state (cases, checkpoints, PRD versions, conflicts, audit events) AND hybrid semantic + keyword retrieval (`knowledge_items`).
- **Problem:** Adding a dedicated vector DB (Qdrant/Pinecone/Weaviate) introduces sync lag, distributed failures between `status=OUTDATED` updates and search results, and extra containers.
- **Chosen Approach:** Single PostgreSQL 16 instance with `pgvector` (`vector(EMBEDDING_DIM)` + HNSW index) and native `tsvector` GIN full-text index combined via Reciprocal Rank Fusion (RRF), plus schema isolation (`public` vs `sandbox`).
- **Alternatives Considered:**
  1. *Postgres + Qdrant (`Rejected`)*: Unnecessary operational complexity for 7-day scope and risks stale knowledge vectors appearing after DB status updates.
  2. *SQLite + ChromaDB (`Rejected`)*: Weak concurrent optimistic versioning for Scenario 4 multi-stakeholder writes and fragile multi-worker container sharing.
- **Reasons:** ACID consistency between relational status (`ACTIVE`/`OUTDATED`/`CONFLICTING`) and vector retrieval; single backup/migration lifecycle; zero external DB setup friction.
- **Trade-offs & Consequences:** Embedding vector dimension (`EMBEDDING_DIM`) is fixed per migration; changing embedding providers or dimensions requires an Alembic column migration and re-embed script.

---

## ADR-003: Self-Contained `CredCollect Sandbox` vs. Pure Mocks or External Production SaaS
- **Date:** 2026-12-12
- **Status:** `Proposed`
- **Context:** Deliverable #4 requires a sample application/sandbox to demonstrate real bug investigation (logs, DB, APIs, source code), tests, PR creation, and Scenario 5 test failures.
- **Problem:** Mocked tool JSON strings look artificial during live unseen problem testing; relying exclusively on external GitHub/Jira SaaS invites network/credential failures during grading.
- **Chosen Approach:** Build `CredCollect Sandbox` (`sandbox/`) inside the repo—a real FastAPI app with `sandbox` DB tables, structured JSONL logs, `calling_hours.yaml` compliance rule, real `pytest` suite, and an isolated local `.git` repository—wrapped behind clean `Protocol` adapters (`GitPRProtocol`, `TicketProtocol`, `NotificationProtocol`) so GitHub/Jira/Slack can optionally toggle on via `.env`.
- **Alternatives Considered:**
  1. *Pure in-memory mocked tool responses (`Rejected`)*: Fails to demonstrate genuine code patching, `pytest` failures, or unseen bug probing.
  2. *Hard requirement for external GitHub + Jira accounts (`Rejected`)*: Brittle setup and slower feedback loop for local evaluators.
- **Trade-offs & Consequences:** Slightly more Phase 2 build effort (~1 day) to seed realistic collections domain bugs, paying massive dividends in live evaluation authenticity.

---

## ADR-004: Model Tiering (`FAST` vs `REASONING`) + Provider-Agnostic `llm_gateway`
- **Date:** 2026-12-12
- **Status:** `Proposed`
- **Context:** PDF Sec 3 mandates awareness of latency and cost, plus failure handling & recovery.
- **Chosen Approach:** Thin `llm_gateway` routing `AGT-INTAKE`, `AGT-FOLLOWUP`, `AGT-KNOWLEDGE`, and schema repair to a low-latency `FAST_MODEL`, while routing `AGT-BUG` RCA/patching, `AGT-PM` PRD synthesis, and `eval_runner` judge to `REASONING_MODEL`. Includes per-call token/USD accounting and circuit-breaker failover.
- **Alternatives Considered:**
  1. *Using flagship Reasoning model for every turn (`Rejected`)*: 4x–10x higher latency and cost on simple intake/follow-up turns.
  2. *Hardcoding a single vendor SDK directly inside agents (`Rejected`)*: Prevents quick provider failover if quota/outages strike during evaluation.
- **Trade-offs & Consequences:** Slight prompt engineering discipline required so `FAST_MODEL` adheres reliably to strict JSON schemas (mitigated by 1-shot `PRM-GUARD-001` repair).

---

## ADR-005: Immutable `prd_decisions` + Explicit `prd_conflicts` Table for Scenario 4
- **Date:** 2026-12-12
- **Status:** `Proposed`
- **Context:** PDF Sec 2.D & Scenario 4 forbid losing previously agreed decisions or silently overwriting contradictory requirements from two stakeholders.
- **Chosen Approach:** Enforce structural separation between prose (`prd_versions`) and atomic agreed decisions (`prd_decisions` with partial unique index `WHERE status = 'ACTIVE'`), backed by both LLM detection (`PRM-PM-003`) AND deterministic `prd_manager_service` guardrails that halt updates into `prd_conflicts` + `CONFLICT_RESOLUTION`.
- **Alternatives Considered:**
  1. *Prompt-only instruction "please don't overwrite earlier requirements" (`Rejected`)*: Probabilistic LLMs frequently summarize away subtle contradictions under long-context pressure; deterministic DB/service guards make silent overwrites structurally impossible.
- **Trade-offs & Consequences:** Requires explicit PM/Admin resolution API call before PRD can advance past a conflict, which accurately models real governance.

---

## ADR-006: React 19 + Vite + TypeScript + SSE vs. Next.js SSR
- **Date:** 2026-12-12
- **Status:** `Proposed`
- **Context:** Platform needs a fast, interactive multi-view console (streaming reasoning traces, PRD diffs, approval queues, eval dashboard) within a 7-day build.
- **Chosen Approach:** React 19 + Vite + TypeScript + Tailwind CSS consuming FastAPI REST + Server-Sent Events (SSE).
- **Alternatives Considered:**
  1. *Next.js App Router (`Rejected`)*: SSR adds proxy/streaming complexity for SSE and dual-server overhead when SEO isn't needed for an internal enterprise AI console.
  2. *Streamlit / Gradio (`Rejected`)*: Struggles with complex side-by-side PRD diffs, conflict resolution cards, approval queues, and custom SSE trace timelines.
- **Trade-offs & Consequences:** Clean SPA separation; zero SSR complexity; fast container builds via Nginx.

---

## ADR-007: Ordered Multi-Provider LLM Chain (`Groq -> Gemini -> OpenAI`) + Dedicated Embeddings
- **Date:** 2026-12-12
- **Status:** `Accepted` *(Confirmed explicitly by user)*
- **Context:** Platform requires ultra-fast interactive turns (`NFR-PRF-01`), strict resilience against provider `429`/outages (`NFR-REL-01`), and configurable `EMBEDDING_DIM` knowledge embeddings (separate from chat models).
- **Chosen Approach:** Configure `llm_gateway` with ordered fallback chain **Groq API (Primary)** -> **Gemini API (Fallback 1)** -> **OpenAI API (Fallback 2)**, plus dedicated embedding failover (**Gemini -> OpenAI**) because Groq does not expose embedding endpoints.
- **Alternatives Considered:**
  1. *Single-provider lock-in (`Rejected`)*: Vulnerable to Groq TPM rate limits or single-vendor outages during live evaluation.
- **Reasons:** Combines Groq's sub-second token latency for normal turns with Gemini's and OpenAI's resilience and native embedding support.
- **Trade-offs & Consequences:** Must normalize structured JSON output mode across three SDKs and track exact per-provider pricing in `config.py`.

---

## ADR-008: Side-by-Side Observability (`LangSmith + Prometheus + Grafana + Postgres Audit`)
- **Date:** 2026-12-12
- **Status:** `Accepted` *(Confirmed explicitly by user)*
- **Context:** Evaluation and operations require both deep LLM prompt/tool trace debugging and real-time operational/cost metrics alongside tamper-evident DB auditability.
- **Chosen Approach:** Run **LangSmith** (`@traceable` fail-open redacted spans), **Prometheus** (`/metrics` custom `resolveai_*` instrumentation), and **Grafana** (containerized with auto-provisioned dashboards) side by side with PostgreSQL `audit_events` & `llm_usage_logs`.
- **Alternatives Considered:**
  1. *Postgres audit tables alone (`Rejected`)*: Lacks rich nested prompt/tool flamegraphs and real-time time-series alerting/charting.
  2. *Adopting full LangChain just to get LangSmith (`Rejected`)*: Unnecessary coupling; `langsmith` SDK `@traceable` decorators trace our clean custom orchestrator directly without abandoning `ADR-001`.
- **Reasons:** Zero compromise—engineers get LangSmith LLM debugging, SREs get Prometheus/Grafana live metrics, and compliance/in-app UI get immutable Postgres audit logs.
- **Trade-offs & Consequences:** Adds `prometheus` and `grafana` containers to `docker-compose.yml` (~250MB RAM overhead locally) and requires `auth_rbac.redact_sensitive()` prior to LangSmith export.

---

## ADR-009: Optimistic Case Concurrency (No Long `FOR UPDATE` Holds)
- **Date:** 2026-12-12
- **Status:** `Accepted`
- **Context:** Orchestrator turns invoke LLM providers and sandbox `pytest` (seconds to minutes). Holding `SELECT ... FOR UPDATE` on `cases`/`prds` across those calls would pin connections and risk deadlocks.
- **Chosen Approach:** Short transactions for reads/writes; commit updates with `WHERE id = :id AND version = :expected` and increment `version`; retry turn on `409`/stale version (max 3 retries).
- **Alternatives Considered:** Row-level `FOR UPDATE` for entire turn (`Rejected` for latency/tool I/O).
- **Trade-offs:** Rare duplicate work on retry; acceptable for 7-day MVP single-replica Compose.
