# Database Design

> **Purpose:** Complete relational and vector database architecture for **ResolveAI**, covering entity definitions, relationships, constraints, indexes, transaction boundaries, migration/backup strategies, read/write ownership matrix, and SQL DDL.
> **Category Notice:** The PDF mandates persistent state, memory, auditability, PRDs without lost decisions, and knowledge learning (`[Specified]`). All concrete PostgreSQL tables, columns, indexes, and types below are **`[Proposed]`** engineering specifications.

---

## 1. Database Technology & Architecture `[Proposed]`

- **Engine:** PostgreSQL 16 with `pgvector` (`vector(EMBEDDING_DIM)` — dimension must match `EMBEDDING_DIM` in `.env`; see `DEPLOYMENT_AND_INFRASTRUCTURE.md`) and `pg_trgm` / native `tsvector` full-text search.
- **ORM / Migration Layer:** SQLAlchemy 2.0 (AsyncIO + `asyncpg`) + Alembic migrations (`backend/alembic/`).
- **Schema Separation:**
  - `public` schema: **ResolveAI Control Plane** (21 tables below).
  - `sandbox` schema (or isolated `credcollect_sandbox` DB): **CredCollect Sandbox Target App** operational tables (accessed by `AGT-BUG` solely via a dedicated `sandbox_ro` read-only DB role!).
- **Core Design Principles:**
  1. **Append-Only Auditability & Decision Preservation:** `case_classifications`, `prd_versions`, `prd_decisions`, `patch_attempts`, `audit_events`, and `llm_usage_logs` never silently overwrite history.
  2. **ACID Transactional State + Vector Consistency:** Hybrid search (`knowledge_items`) lives in the same Postgres database as transactional state, eliminating distributed dual-write drift.
  3. **Concurrency Safety:** Turn handling uses **short DB transactions** plus optimistic concurrency on `cases.version` / `prds.version` (compare-and-swap on commit). Do **not** hold `SELECT ... FOR UPDATE` locks across LLM calls, pytest, or sandbox tool I/O; retry on version mismatch.

---

## 2. Entity-Relationship Diagram `[Proposed]`

```mermaid
erDiagram
    users ||--o{ cases : reports
    cases ||--o{ conversations : has
    conversations ||--o{ messages : contains
    users ||--o{ messages : sends
    cases ||--o{ case_classifications : tracks
    cases ||--o{ investigations : spawns
    investigations ||--o{ patch_attempts : records
    cases ||--o| prds : owns
    prds ||--o{ prd_versions : snapshots
    prds ||--o{ prd_decisions : preserves
    prds ||--o{ prd_conflicts : detects
    prd_decisions ||--o{ prd_conflicts : contests
    cases ||--o{ tickets : generates
    cases ||--o{ approval_requests : gates
    cases ||--o{ followup_tasks : schedules
    cases ||--o{ workflow_checkpoints : checkpoints
    cases ||--o{ audit_events : logs
    cases ||--o{ llm_usage_logs : meters
    cases ||--o{ human_feedback : receives
    knowledge_items ||--o{ human_feedback : distilled_from
    eval_runs ||--o{ eval_results : contains
```

---

## 3. Complete Table Inventory & Service Ownership `[Proposed]`

| # | Table | Primary Writers | Primary Readers | Cascade / Retention |
|---|---|---|---|---|
| 1 | `users` | Seed / `auth_rbac` | All services | Restrict delete if referenced by audit/cases |
| 2 | `cases` | `orchestrator_engine`, `case_service` | All services & UI | Soft-archive only; never hard-delete in prod |
| 3 | `conversations` | `context_memory_manager`, `case_service` | `context_memory_manager` | Cascade on test-only case purge |
| 4 | `messages` | `api_gateway`, `orchestrator_engine`, `AGT-FOLLOWUP` | `context_memory_manager`, UI | Immutable chat history |
| 5 | `case_classifications` | `orchestrator_engine` (`AGT-CLASSIFY` / override) | `orchestrator_engine`, UI | Append-only |
| 6 | `investigations` | `orchestrator_engine` (`AGT-BUG`) | `AGT-BUG`, `AGT-FOLLOWUP`, UI | Preserved for RCA & KB |
| 7 | `patch_attempts` | `orchestrator_engine` (`AGT-BUG`), `tool_runtime` | `AGT-BUG`, UI | Preserved for Scenario 5 recovery & audit |
| 8 | `prds` | `prd_manager_service` | `AGT-PM`, UI | Versioned parent |
| 9 | `prd_versions` | `prd_manager_service` | `AGT-PM`, UI | Immutable version snapshots |
| 10 | `prd_decisions` | `prd_manager_service` | `AGT-PM`, `context_memory_manager`, UI | Never deleted; status `SUPERSEDED` only on explicit resolution |
| 11 | `prd_conflicts` | `prd_manager_service` | `AGT-PM`, UI | Explicit stakeholder conflict log |
| 12 | `tickets` | `orchestrator_engine`, `AGT-PM`, `AGT-BUG`, `api_gateway` | `ownership_scheduler`, `AGT-FOLLOWUP`, UI | Retained permanently |
| 13 | `approval_requests` | `orchestrator_engine`, `api_gateway` | `ownership_scheduler`, UI | Retained permanently |
| 14 | `followup_tasks` | `ownership_scheduler`, `AGT-FOLLOWUP` | `ownership_scheduler`, UI | Retained 1 year `[Proposed]` |
| 15 | `knowledge_items` | `knowledge_service`, `AGT-KNOWLEDGE` | `knowledge_service`, all `AGT-*` | Marked `OUTDATED` (not deleted) when superseded |
| 16 | `human_feedback` | `api_gateway` (`/feedback`) | `AGT-KNOWLEDGE`, `eval_runner` | Retained permanently |
| 17 | `workflow_checkpoints` | `orchestrator_engine` | `orchestrator_engine` | Latest + historical step snapshots |
| 18 | `audit_events` | `audit_observability` | `audit_observability`, UI | Strict append-only (no UPDATE/DELETE grants) |
| 19 | `llm_usage_logs` | `llm_gateway` | `audit_observability`, UI | Strict append-only |
| 20 | `eval_runs` | `eval_runner` | UI, `eval_runner` | Retained across builds |
| 21 | `eval_results` | `eval_runner` | UI, `eval_runner` | Cascade delete if parent `eval_runs` deleted |

---

## 4. Detailed Table-by-Table Schemas `[Proposed]`

### 4.1 `users`
- **Columns:**
  - `id` `UUID PK DEFAULT gen_random_uuid()`
  - `email` `VARCHAR(255) NOT NULL UNIQUE`
  - `full_name` `VARCHAR(150) NOT NULL`
  - `password_hash` `TEXT NOT NULL`
  - `role` `VARCHAR(32) NOT NULL CHECK (role IN ('REPORTER','PRODUCT_MANAGER','ENGINEER','ADMIN'))`
  - `department` `VARCHAR(80) NULL`
  - `is_active` `BOOLEAN NOT NULL DEFAULT TRUE`
  - `created_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Indexes:** `UNIQUE(email)`, `idx_users_role(role)`.

### 4.2 `cases`
- **Columns:**
  - `id` `UUID PK DEFAULT gen_random_uuid()`
  - `case_key` `VARCHAR(24) NOT NULL UNIQUE` (human-friendly e.g. `RES-101`)
  - `title` `VARCHAR(255) NOT NULL`
  - `description` `TEXT NOT NULL`
  - `reporter_id` `UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT`
  - `assigned_owner_id` `UUID NULL REFERENCES users(id) ON DELETE SET NULL`
  - `status` `VARCHAR(40) NOT NULL DEFAULT 'NEW'` (`NEW|GATHERING_CONTEXT|CLASSIFYING|INVESTIGATING_BUG|REPRODUCING_AND_FIXING|DRAFTING_PRD|CONFLICT_RESOLUTION|WAITING_USER_INPUT|WAITING_APPROVAL|TICKET_CREATED|FOLLOWUP_PENDING|VALIDATING_RESOLUTION|ESCALATED|REOPENED|RESOLVED_CLOSED|REJECTED_OR_DUPLICATE`)
  - `current_category` `VARCHAR(32) NOT NULL DEFAULT 'UNCLASSIFIED'` (`UNCLASSIFIED|BUG|NEW_FEATURE|ENHANCEMENT|CONFIG_OR_OPERATIONAL|DUPLICATE`)
  - `classification_confidence` `FLOAT NOT NULL DEFAULT 0.0`
  - `priority` `VARCHAR(16) NOT NULL DEFAULT 'MEDIUM'` (`LOW|MEDIUM|HIGH|CRITICAL`)
  - `duplicate_of_case_id` `UUID NULL REFERENCES cases(id) ON DELETE SET NULL`
  - `extracted_facts_json` `JSONB NOT NULL DEFAULT '{}'`
  - `questions_asked_json` `JSONB NOT NULL DEFAULT '[]'`
  - `information_sufficiency_score` `FLOAT NOT NULL DEFAULT 0.0`
  - `token_budget_used` `INTEGER NOT NULL DEFAULT 0`
  - `cost_usd_total` `NUMERIC(10,6) NOT NULL DEFAULT 0.0`
  - `version` `INTEGER NOT NULL DEFAULT 1` (optimistic concurrency column)
  - `created_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`
  - `updated_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`
  - `closed_at` `TIMESTAMPTZ NULL`
- **Indexes:** `idx_cases_status(status)`, `idx_cases_category(current_category)`, `idx_cases_reporter(reporter_id)`.

### 4.3 `conversations` & `messages`
- **`conversations`:** `id UUID PK`, `case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE`, `channel VARCHAR(32) NOT NULL DEFAULT 'web_ui'`, `participant_ids JSONB NOT NULL DEFAULT '[]'`, `rolling_summary TEXT NOT NULL DEFAULT ''`, `summary_up_to_seq INTEGER NOT NULL DEFAULT 0`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
- **`messages`:** `id UUID PK`, `conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE`, `seq_num INTEGER NOT NULL`, `sender_type VARCHAR(16) NOT NULL CHECK (sender_type IN ('USER','AGENT','SYSTEM'))`, `sender_user_id UUID NULL REFERENCES users(id)`, `agent_id VARCHAR(32) NULL`, `content TEXT NOT NULL`, `extracted_facts_delta JSONB NOT NULL DEFAULT '{}'`, `questions_asked_delta JSONB NOT NULL DEFAULT '[]'`, `trace_id UUID NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `UNIQUE(conversation_id, seq_num)`.

### 4.4 `case_classifications`
- **Columns:** `id UUID PK`, `case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE`, `previous_category VARCHAR(32) NULL`, `new_category VARCHAR(32) NOT NULL`, `sub_type VARCHAR(64) NULL`, `confidence FLOAT NOT NULL`, `rationale TEXT NOT NULL`, `evidence_refs_json JSONB NOT NULL DEFAULT '[]'`, `triggered_by VARCHAR(64) NOT NULL` (`AGT-CLASSIFY|AGT-BUG|HUMAN_OVERRIDE`), `actor_user_id UUID NULL REFERENCES users(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
- **Index:** `idx_cls_case_created(case_id, created_at DESC)`.

### 4.5 `investigations` & `patch_attempts`
- **`investigations`:** `id UUID PK`, `case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE`, `expected_behavior TEXT NOT NULL`, `actual_behavior TEXT NOT NULL`, `reproduction_status VARCHAR(32) NOT NULL` (`PENDING|REPRODUCED|NOT_REPRODUCED|NOT_APPLICABLE`), `reproduction_steps TEXT NULL`, `evidence_json JSONB NOT NULL DEFAULT '{}'`, `root_cause TEXT NULL`, `confidence FLOAT NOT NULL DEFAULT 0.0`, `outcome VARCHAR(32) NOT NULL DEFAULT 'IN_PROGRESS'` (`IN_PROGRESS|PATCH_READY|RECLASSIFIED|ESCALATED`), `escalation_packet_json JSONB NULL`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
- **`patch_attempts`:** `id UUID PK`, `investigation_id UUID NOT NULL REFERENCES investigations(id) ON DELETE CASCADE`, `attempt_number INTEGER NOT NULL`, `hypothesis TEXT NOT NULL`, `target_files_json JSONB NOT NULL`, `git_branch VARCHAR(120) NULL`, `git_diff TEXT NOT NULL`, `test_command VARCHAR(255) NOT NULL`, `test_exit_code INTEGER NULL`, `test_output_summary TEXT NULL`, `failure_analysis TEXT NULL`, `status VARCHAR(32) NOT NULL` (`PROPOSED|TESTS_PASSED|TESTS_FAILED|ROLLED_BACK|PR_CREATED`), `pr_url_or_ref VARCHAR(255) NULL`, `created_at TIMESTAMPTZ`, `UNIQUE(investigation_id, attempt_number)`.

### 4.6 `prds`, `prd_versions`, `prd_decisions`, `prd_conflicts`
- **`prds`:** `id UUID PK`, `case_id UUID NOT NULL UNIQUE REFERENCES cases(id) ON DELETE CASCADE`, `title VARCHAR(255) NOT NULL`, `current_version_number INTEGER NOT NULL DEFAULT 0`, `status VARCHAR(32) NOT NULL DEFAULT 'DRAFT'` (`DRAFT|IN_REVIEW|CONFLICT|APPROVED|SUPERSEDED`), `approved_by_user_id UUID NULL REFERENCES users(id)`, `approved_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
- **`prd_versions`:** `id UUID PK`, `prd_id UUID NOT NULL REFERENCES prds(id) ON DELETE CASCADE`, `version_number INTEGER NOT NULL`, `content_json JSONB NOT NULL`, `rendered_markdown TEXT NOT NULL`, `change_summary TEXT NOT NULL`, `author_type VARCHAR(16) NOT NULL` (`AGENT|USER`), `author_id VARCHAR(64) NOT NULL`, `created_at TIMESTAMPTZ`, `UNIQUE(prd_id, version_number)`.
- **`prd_decisions`:** `id UUID PK`, `prd_id UUID NOT NULL REFERENCES prds(id) ON DELETE CASCADE`, `decision_key VARCHAR(100) NOT NULL`, `statement TEXT NOT NULL`, `agreed_by_user_id UUID NULL REFERENCES users(id)`, `introduced_in_version INTEGER NOT NULL`, `status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE'` (`ACTIVE|CONTESTED|SUPERSEDED`), `superseded_by_decision_id UUID NULL REFERENCES prd_decisions(id)`, `created_at TIMESTAMPTZ`. Partial unique index: `UNIQUE(prd_id, decision_key) WHERE status = 'ACTIVE'`.
- **`prd_conflicts`:** `id UUID PK`, `prd_id UUID NOT NULL REFERENCES prds(id) ON DELETE CASCADE`, `existing_decision_id UUID NULL REFERENCES prd_decisions(id)`, `existing_statement TEXT NOT NULL`, `conflicting_statement TEXT NOT NULL`, `raised_by_user_id UUID NOT NULL REFERENCES users(id)`, `resolution_status VARCHAR(32) NOT NULL DEFAULT 'OPEN'` (`OPEN|RESOLVED_KEEP_EXISTING|RESOLVED_ADOPT_NEW|RESOLVED_COMPROMISE`), `resolution_notes TEXT NULL`, `resolved_by_user_id UUID NULL REFERENCES users(id)`, `resolved_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ`.

### 4.7 `tickets`, `approval_requests`, `followup_tasks`
- **`tickets`:** `id UUID PK`, `case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE`, `external_ref VARCHAR(64) NOT NULL UNIQUE`, `ticket_type VARCHAR(32) NOT NULL` (`BUG_ESCALATION|BUG_PR_REVIEW|FEATURE_TASK|CONFIG_CHANGE`), `title VARCHAR(255) NOT NULL`, `description TEXT NOT NULL`, `acceptance_criteria_json JSONB NOT NULL DEFAULT '[]'`, `dependencies_json JSONB NOT NULL DEFAULT '[]'`, `blockers_json JSONB NOT NULL DEFAULT '[]'`, `status VARCHAR(32) NOT NULL DEFAULT 'OPEN'` (`OPEN|IN_PROGRESS|BLOCKED|DELIVERED|VALIDATED|REOPENED`), `assignee_user_id UUID NULL REFERENCES users(id)`, `sla_due_at TIMESTAMPTZ NULL`, `last_followup_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
- **`approval_requests`:** `id UUID PK`, `case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE`, `action_type VARCHAR(32) NOT NULL` (`CREATE_PR|MERGE_PR|APPROVE_PRD|CONFIG_CHANGE|ESCALATE_PROD`), `required_role VARCHAR(32) NOT NULL`, `payload_json JSONB NOT NULL`, `requested_by_agent VARCHAR(32) NOT NULL`, `status VARCHAR(24) NOT NULL DEFAULT 'PENDING'` (`PENDING|APPROVED|REJECTED|EXPIRED`), `reviewer_id UUID NULL REFERENCES users(id)`, `reviewer_comment TEXT NULL`, `decided_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ`.
- **`followup_tasks`:** `id UUID PK`, `case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE`, `ticket_id UUID NULL REFERENCES tickets(id) ON DELETE CASCADE`, `approval_id UUID NULL REFERENCES approval_requests(id) ON DELETE CASCADE`, `target_user_id UUID NOT NULL REFERENCES users(id)`, `followup_type VARCHAR(32) NOT NULL`, `due_at TIMESTAMPTZ NOT NULL`, `attempt_count INTEGER NOT NULL DEFAULT 0`, `status VARCHAR(24) NOT NULL DEFAULT 'SCHEDULED'` (`SCHEDULED|SENT|ACKNOWLEDGED|COMPLETED|CANCELLED`), `last_message_sent TEXT NULL`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.

### 4.8 `knowledge_items` & `human_feedback`
- **`knowledge_items`:**
  - `id` `UUID PK DEFAULT gen_random_uuid()`
  - `source_type` `VARCHAR(32) NOT NULL` (`RESOLVED_BUG|PRODUCT_DOC|HISTORICAL_PRD|BUSINESS_RULE|HUMAN_CORRECTION`)
  - `title` `VARCHAR(255) NOT NULL`
  - `content` `TEXT NOT NULL`
  - `metadata_json` `JSONB NOT NULL DEFAULT '{}'`
  - `authority_rank` `FLOAT NOT NULL DEFAULT 1.0`
  - `status` `VARCHAR(24) NOT NULL DEFAULT 'ACTIVE'` (`ACTIVE|CONFLICTING|OUTDATED`)
  - `superseded_by_id` `UUID NULL REFERENCES knowledge_items(id)`
  - `source_case_id` `UUID NULL REFERENCES cases(id) ON DELETE SET NULL`
  - `embedding` `vector(EMBEDDING_DIM) NULL` (dimension fixed in Alembic migration; must equal `.env` `EMBEDDING_DIM`)
  - `search_tsv` `tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(content,''))) STORED`
  - `created_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`
  - `updated_at` `TIMESTAMPTZ NOT NULL DEFAULT now()`
- **Indexes:**
  - `idx_knowledge_embedding ON knowledge_items USING hnsw (embedding vector_cosine_ops)`
  - `idx_knowledge_tsv ON knowledge_items USING gin (search_tsv)`
  - `idx_knowledge_status_type(status, source_type)`
- **`human_feedback`:** `id UUID PK`, `case_id UUID NOT NULL REFERENCES cases(id)`, `user_id UUID NOT NULL REFERENCES users(id)`, `target_type VARCHAR(32) NOT NULL` (`CLASSIFICATION|RCA|PRD|RESPONSE`), `target_id VARCHAR(64) NOT NULL`, `is_correct BOOLEAN NOT NULL`, `correction_note TEXT NOT NULL`, `applied_knowledge_id UUID NULL REFERENCES knowledge_items(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`.

### 4.9 `workflow_checkpoints`, `audit_events`, `llm_usage_logs`, `eval_runs`, `eval_results`
- **`workflow_checkpoints`:** `id UUID PK`, `case_id UUID NOT NULL REFERENCES cases(id) ON DELETE CASCADE`, `step_number INTEGER NOT NULL`, `case_status VARCHAR(40) NOT NULL`, `next_agent VARCHAR(32) NULL`, `state_json JSONB NOT NULL`, `trace_id UUID NOT NULL`, `created_at TIMESTAMPTZ`, `UNIQUE(case_id, step_number)`.
- **`audit_events`:** `id UUID PK`, `trace_id UUID NOT NULL`, `case_id UUID NULL REFERENCES cases(id)`, `actor_type VARCHAR(16) NOT NULL` (`USER|AGENT|SYSTEM`), `actor_id VARCHAR(64) NOT NULL`, `action VARCHAR(64) NOT NULL`, `resource_type VARCHAR(32) NOT NULL`, `resource_id VARCHAR(64) NULL`, `details_json JSONB NOT NULL DEFAULT '{}'`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`. Indexes: `idx_audit_case(case_id, created_at)`, `idx_audit_trace(trace_id)`.
- **`llm_usage_logs`:** `id UUID PK`, `trace_id UUID NOT NULL`, `case_id UUID NULL REFERENCES cases(id)`, `agent_id VARCHAR(32) NOT NULL`, `prompt_id VARCHAR(32) NOT NULL`, `prompt_version VARCHAR(16) NOT NULL`, `model_name VARCHAR(64) NOT NULL`, `input_tokens INTEGER NOT NULL`, `output_tokens INTEGER NOT NULL`, `latency_ms INTEGER NOT NULL`, `cost_usd NUMERIC(10,6) NOT NULL`, `schema_valid BOOLEAN NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
- **`eval_runs`:** `id UUID PK`, `suite_name VARCHAR(64) NOT NULL`, `model_config_json JSONB NOT NULL`, `total_cases INTEGER NOT NULL`, `passed_cases INTEGER NOT NULL`, `avg_score FLOAT NOT NULL`, `total_cost_usd NUMERIC(10,6) NOT NULL`, `avg_latency_ms INTEGER NOT NULL`, `status VARCHAR(24) NOT NULL`, `started_at TIMESTAMPTZ`, `completed_at TIMESTAMPTZ NULL`.
- **`eval_results`:** `id UUID PK`, `eval_run_id UUID NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE`, `test_case_id VARCHAR(64) NOT NULL`, `scenario_tag VARCHAR(64) NOT NULL`, `passed BOOLEAN NOT NULL`, `deterministic_scores_json JSONB NOT NULL`, `rubric_scores_json JSONB NOT NULL`, `trace_id UUID NULL`, `failure_reason TEXT NULL`, `latency_ms INTEGER NOT NULL`, `cost_usd NUMERIC(10,6) NOT NULL`.

---

## 5. Key SQL DDL Excerpt (`knowledge_items` & `prd_decisions`) `[Proposed]`

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE prd_decisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    prd_id UUID NOT NULL REFERENCES prds(id) ON DELETE CASCADE,
    decision_key VARCHAR(100) NOT NULL,
    statement TEXT NOT NULL,
    agreed_by_user_id UUID REFERENCES users(id),
    introduced_in_version INTEGER NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'CONTESTED', 'SUPERSEDED')),
    superseded_by_decision_id UUID REFERENCES prd_decisions(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Guarantees only one ACTIVE agreed statement per decision_key per PRD
CREATE UNIQUE INDEX uq_prd_active_decision_key
    ON prd_decisions (prd_id, decision_key)
    WHERE status = 'ACTIVE';

CREATE TABLE knowledge_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type VARCHAR(32) NOT NULL
        CHECK (source_type IN ('RESOLVED_BUG','PRODUCT_DOC','HISTORICAL_PRD','BUSINESS_RULE','HUMAN_CORRECTION')),
    title VARCHAR(255) NOT NULL,
    content TEXT NOT NULL,
    metadata_json JSONB NOT NULL DEFAULT '{}',
    authority_rank FLOAT NOT NULL DEFAULT 1.0,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'CONFLICTING', 'OUTDATED')),
    superseded_by_id UUID REFERENCES knowledge_items(id),
    source_case_id UUID REFERENCES cases(id) ON DELETE SET NULL,
    embedding vector(/* EMBEDDING_DIM from migration — default 768 */),
    search_tsv tsvector GENERATED ALWAYS AS (
        to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, ''))
    ) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_knowledge_embedding
    ON knowledge_items USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_knowledge_tsv
    ON knowledge_items USING gin (search_tsv);
```

---

## 6. Transaction Boundaries, Normalization & Backup Strategy `[Proposed]`

- **Normalization:** 3NF across relational entities (`users`, `cases`, `prds`, `tickets`, `approval_requests`); JSONB used intentionally ONLY for semi-structured evolving payloads (`extracted_facts_json`, `evidence_json`, `prd_versions.content_json`) where strict relational columns would impede dynamic agent flexibility.
- **Transaction Boundaries:** One orchestrator step executes inside an explicit DB transaction for state commits (`workflow_checkpoints` + `cases` + `case_classifications` / `prd_versions` + `audit_events`), while external LLM calls and sandbox subprocess test runs execute *outside* long-held DB row locks (using optimistic `cases.version` checks on commit) so DB connections aren't starved during 10-second LLM/pytest runs!
- **Migration Strategy:** Strictly forward-only Alembic migrations (`alembic upgrade head`) executed automatically by backend entrypoint/CI before starting workers.
- **Backup & Recovery:** Daily `pg_dump --format=custom` snapshot of Postgres (`public` + `sandbox`), plus point-in-time WAL archiving in production environments; `workflow_checkpoints` enables instant in-app crash recovery down to the exact completed step.
