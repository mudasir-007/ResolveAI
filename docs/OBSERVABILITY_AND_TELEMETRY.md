# Observability and Telemetry Architecture

> **Purpose:** Complete side-by-side observability architecture combining **LangSmith** (LLM & agent tracing), **Prometheus** (real-time time-series metrics), **Grafana** (auto-provisioned visual dashboards), and **PostgreSQL Audit Logs** (`audit_events` + `llm_usage_logs` + `structlog`) for **ResolveAI**.
> **Categories:** `[Confirmed]` = explicitly selected by user (`LangSmith`, `Prometheus`, `Grafana`, `Groq -> Gemini -> OpenAI` telemetry) | `[Specified]` = PDF Sec 3 observability & auditability | `[Proposed]` = concrete instrumentation, metric names, and provisioning configs.

---

## 1. Side-by-Side Observability Architecture `[Confirmed]` & `[Proposed]`

Rather than relying solely on opaque external traces or bare stdout logs, ResolveAI implements **four complementary telemetry planes** operating simultaneously without coupling core logic to any single tool:

```mermaid
flowchart TB
    subgraph Backend["ResolveAI Backend - FastAPI"]
        ORCH["orchestrator_engine + Agents"]
        LLM["llm_gateway (Groq -> Gemini -> OpenAI)"]
        TOOL["tool_runtime"]
        OBS["audit_observability"]
        MET["metrics.py (prometheus_client)"]
        LS["langsmith_tracer (@traceable)"]
    end

    ORCH --> OBS
    LLM --> OBS
    TOOL --> OBS
    OBS -->|"Redacts PII/Secrets First"| LS
    OBS --> MET
    OBS -->|"Append-Only SQL"| PG[("Postgres: audit_events + llm_usage_logs")]
    OBS -->|"JSON Logs"| STDOUT["Container Stdout (structlog)"]

    LS -->|"HTTPS Async Batched Spans"| LS_CLOUD["LangSmith Cloud / Self-Hosted"]
    PROM["Prometheus :9090"] -->|"Scrape GET /metrics every 15s"| MET
    GRAF["Grafana :3001"] -->|"PromQL Queries"| PROM
    GRAF -->|"Optional SQL Datasource"| PG
```

---

## 2. Plane 1 — LangSmith Integration (`[Confirmed]`)

Even though ResolveAI uses an explicit custom Python orchestrator (`ADR-001` — no LangChain/LangGraph dependency bloat), the official **`langsmith` Python SDK** works cleanly via `@traceable`, `RunTree`, and `wrap_openai` / custom run wrappers (`[Proposed]`).

### 2.1 Trace Hierarchy & Span Mapping
- **Root Run (`chain`):** `case_turn` (one per `POST /cases` or `POST /cases/{id}/messages` execution, tagged with `case_id`, `case_key`, `trace_id`, `user_role`, `case_category`).
- **Child Runs (`agent` / `chain`):** Each agent invocation (`AGT-INTAKE`, `AGT-CLASSIFY`, `AGT-BUG`, `AGT-PM`, `AGT-FOLLOWUP`, `AGT-KNOWLEDGE`) with `prompt_id` and `prompt_version` metadata.
- **Grandchild LLM Runs (`llm`):** Every `llm_gateway` call (including fallback retries `Groq -> Gemini -> OpenAI` and `PRM-GUARD-001` schema repair!), recording `provider`, `model_name`, `tier`, `input_tokens`, `output_tokens`, `latency_ms`, and `cost_usd`.
- **Grandchild Tool Runs (`tool`):** Every `tool_runtime` call (`log_search`, `db_query_readonly`, `api_probe`, `repo_read`, `apply_patch_sandbox`, `run_tests`, `create_pr`) recording `success`, `latency_ms`, and `truncated`.
- **Feedback Sync:** When a human submits `POST /api/v1/feedback` or approves/rejects a PR/PRD, `audit_observability` invokes `langsmith.Client.create_feedback(run_id=..., key="human_approval", score=...)` (best-effort async, never blocking the API response!).

### 2.2 Privacy, Graceful Degradation & Configuration `[Proposed]`
- **Mandatory Redaction:** All span inputs/outputs pass through `auth_rbac.redact_sensitive()` BEFORE leaving the backend so API keys, JWTs, or unmasked phone numbers never reach LangSmith.
- **Non-Blocking / Fail-Open:** If `LANGSMITH_API_KEY` is blank or LangSmith Cloud is unreachable, `LANGSMITH_TRACING` degrades gracefully to a no-op without failing user turns.
- **UI Deep Linking:** Store `langsmith_run_id` / URL inside `audit_events.details_json` (when tracing active) so the frontend Audit Inspector links directly to the exact LangSmith trace!

---

## 3. Plane 2 — Prometheus Instrumentation (`[Confirmed]` & `[Proposed]`)

### 3.1 Endpoint & Libraries
- **Packages:** `prometheus-client` + `prometheus-fastapi-instrumentator`.
- **Exposed Endpoint:** `GET /metrics` on `backend:8000` (and `GET /metrics` on `sandbox:8001`).
- **Scrape Config (`infra/prometheus/prometheus.yml`):** Scrapes `backend:8000/metrics` and `sandbox:8001/metrics` every `15s`.

### 3.2 Custom AI & Domain Metrics Catalog `[Proposed]`

| Metric Name | Type | Labels | Purpose |
|---|---|---|---|
| `resolveai_http_requests_total` | Counter | `method`, `path`, `status_code` | API traffic & HTTP error rates (via instrumentator) |
| `resolveai_http_request_duration_seconds` | Histogram | `method`, `path` | API latency percentiles (p50/p95/p99) |
| `resolveai_cases_created_total` | Counter | `initial_channel` | Total incoming cases |
| `resolveai_cases_by_category_total` | Counter | `category`, `is_reclassification` | Classification distribution & Scenario 3 reclassification rate |
| `resolveai_case_resolution_outcome_total` | Counter | `outcome` (`PR_CREATED`, `PRD_APPROVED`, `ESCALATED`, `POLICY_EXPLAINED`, `DUPLICATE`, `REOPENED`, `RESOLVED_CLOSED`) | End-to-end autonomy & reopen funnel |
| `resolveai_agent_execution_duration_seconds` | Histogram | `agent_id`, `status` | Latency per agent step |
| `resolveai_llm_requests_total` | Counter | `provider` (`groq`/`gemini`/`openai`), `model`, `tier`, `status` (`success`/`rate_limit`/`error`/`schema_fail`) | Provider reliability & error tracking |
| `resolveai_llm_fallback_total` | Counter | `from_provider`, `to_provider`, `reason` | Tracks Groq -> Gemini -> OpenAI failovers! |
| `resolveai_llm_latency_seconds` | Histogram | `provider`, `model`, `tier` | Buckets `[0.2, 0.5, 1, 2, 5, 10, 20, 45]` |
| `resolveai_llm_tokens_total` | Counter | `provider`, `model`, `direction` (`input`/`output`) | Token throughput & budgeting |
| `resolveai_llm_cost_usd_total` | Counter | `provider`, `model`, `agent_id` | Cumulative spend visibility |
| `resolveai_llm_circuit_breaker_state` | Gauge | `provider` (`0=CLOSED`, `1=HALF_OPEN`, `2=OPEN`) | Live provider circuit health |
| `resolveai_tool_executions_total` | Counter | `tool_name`, `agent_id`, `success` | Tool accuracy & error monitoring |
| `resolveai_sandbox_patch_attempts_total` | Counter | `outcome` (`PASSED`, `FAILED_ROLLED_BACK`) | Tracks Scenario 5 patch failures & rollbacks |
| `resolveai_prd_conflicts_total` | Counter | `resolution_status` (`OPEN`, `RESOLVED_*`) | Tracks Scenario 4 stakeholder conflict volume |
| `resolveai_active_sse_connections` | Gauge | — | Live SSE stream concurrency |

---

## 4. Plane 3 — Grafana Provisioned Dashboards (`[Confirmed]` & `[Proposed]`)

Grafana runs in `docker-compose.yml` on port `3001` with **zero-click auto-provisioning** via `infra/grafana/provisioning/`:
- **Datasource (`infra/grafana/provisioning/datasources/prometheus.yml`):** Auto-configures `http://prometheus:9090` as default Prometheus datasource (+ optional read-only Postgres datasource for relational case tables).
- **Pre-Built Provisioned Dashboards (`infra/grafana/dashboards/`):**
  1. **`resolveai_llm_gateway.json` — LLM Gateway, Latency & Cost:**
     - Requests/sec by provider (`Groq` vs `Gemini` vs `OpenAI`)
     - Fallback rate gauge (`Groq -> Gemini -> OpenAI`) & circuit breaker state panels
     - p50/p95 LLM latency by provider/model
     - Cumulative USD cost & tokens/min by `agent_id`
     - Schema validation failure & repair count
  2. **`resolveai_agent_workflows.json` — Autonomous Product & Engineering Operations:**
     - Case outcome funnel (`PR_CREATED`, `ESCALATED`, `POLICY_EXPLAINED`, `REOPENED`, `RESOLVED_CLOSED`)
     - Classification & dynamic reclassification counts
     - Sandbox patch success vs `FAILED_ROLLED_BACK` (Scenario 5 visibility)
     - PRD conflict counts (Scenario 4) & pending HITL approval backlog
     - Tool execution error rates & HTTP p95 latency

---

## 5. Plane 4 — PostgreSQL Audit Trail & Structured Logs `[Specified]` & `[Proposed]`

- **`audit_events` & `llm_usage_logs`:** Guarantees every state transition, reclassification rationale, tool input/output summary, approval decision, and LLM cost remains permanently inspectable inside ResolveAI's own **Audit & Evals UI** (`GET /api/v1/audit-events`, `GET /api/v1/metrics/summary`), even if Grafana or LangSmith is offline.
- **`structlog` JSON Logs:** Every log line carries `trace_id`, `case_id`, `agent_id`, `provider`, and `event`, enabling instant correlation across stdout, Postgres, Prometheus exemplars/timestamps, and LangSmith!
