# Integration Specifications

> **Purpose:** Technical contracts for every external and internal integration used by **ResolveAI**, using clean adapter `Protocol` boundaries so local/sandbox defaults run self-contained while real SaaS providers can plug in cleanly.
> **Categories:** `[Specified]` = integration capabilities required by PDF (`logs, APIs, DB, source code, PRs, tickets`) | `[Proposed]` = concrete adapters and contracts.

---

## 1. Integration Overview `[Proposed]`

| Integration | Protocol Interface | Default Local Adapter | Optional SaaS Adapter | Primary Consumers |
|---|---|---|---|---|
| **LLM Provider Chain** | `LLMProviderProtocol` | **Groq** (Primary) -> **Gemini** (Fallback 1) -> **OpenAI** (Fallback 2) `[Confirmed]` | Dedicated Embedding (`Gemini`/`OpenAI`) | `llm_gateway` |
| **Observability Stack** | `TracerProtocol` / HTTP Metrics | **LangSmith** + **Prometheus** + **Grafana** `[Confirmed]` | Side-by-side with Postgres `audit_events` | `audit_observability`, `llm_gateway` |
| **Target App Diagnostics** | `SandboxProbeProtocol` | `CredCollectSandboxAdapter` (HTTP + JSONL + PG `sandbox_ro` + FS) | Custom Staging Adapter | `tool_runtime` (`AGT-BUG`, `AGT-CLASSIFY`, `AGT-FOLLOWUP`) |
| **Git & Pull Requests** | `GitPRProtocol` | `LocalGitPRAdapter` (isolated `sandbox/.git` branches + PR table) | `GitHubPRAdapter` (REST v3) | `tool_runtime` (`AGT-BUG`) |
| **Ticketing System** | `TicketProtocol` | `InternalTicketAdapter` (Postgres `tickets` table) | `JiraTicketAdapter` (REST v3) | `AGT-PM`, `AGT-BUG`, `ownership_scheduler` |
| **Notifications** | `NotificationProtocol` | `InAppNotificationAdapter` (Case timeline + feed) | `SlackWebhookAdapter` | `AGT-FOLLOWUP`, `ownership_scheduler` |

---

## 2. Integration 1 — LLM Provider Gateway (`Groq -> Gemini -> OpenAI`)

- **Purpose:** Ultra-low-latency primary reasoning (`Groq`), high-availability multi-provider fallback (`Gemini -> OpenAI`), vector embeddings, and eval judging.
- **Confirmed Fallback Order (`[Confirmed]`):**
  1. **Primary (`groq`):** `GROQ_API_KEY` (`groq` Python SDK / OpenAI-compatible client at `https://api.groq.com/openai/v1`), configured via `GROQ_FAST_MODEL` & `GROQ_REASONING_MODEL`.
  2. **Fallback 1 (`gemini`):** `GEMINI_API_KEY` (`google-genai` SDK), configured via `GEMINI_FAST_MODEL` & `GEMINI_REASONING_MODEL`.
  3. **Fallback 2 (`openai`):** `OPENAI_API_KEY` (`openai` SDK), configured via `OPENAI_FAST_MODEL` & `OPENAI_REASONING_MODEL`.
- **Important Embedding Routing Rule (`[Proposed]`):** Because **Groq does not host vector embedding endpoints**, `llm_gateway.embed()` uses **`EMBEDDING_PROVIDER` / `EMBEDDING_MODEL` / `EMBEDDING_DIM`** (separate from chat models), with failover per `EMBEDDING_PROVIDER_ORDER`. Postgres `knowledge_items.embedding` column dimension **must equal** `EMBEDDING_DIM` (set `output_dimensionality` on Gemini or `dimensions=` on OpenAI).
- **Failover Triggers:** Immediate failover to next provider in chain on HTTP `429` (rate/TPM limit), `5xx`, network timeout (`30s` FAST / `60s` REASONING), or when provider circuit breaker is `OPEN`. Every failover increments Prometheus `resolveai_llm_fallback_total` and tags the LangSmith span!
- **Data Exchanged:** Redacted prompts & working memory packets; zero raw credentials or unredacted sensitive phone/ID strings.
- **Testing Strategy:** Unit tests mock `LLMProviderProtocol` deterministically (`FakeLLMProvider` simulating Groq `429` -> Gemini `503` -> OpenAI `200` failover!); live eval runs test real keys.

---

## 3. Integration 2 — CredCollect Sandbox (`SandboxProbeProtocol`) `[Proposed]`

*(Full target app design in [SANDBOX_APPLICATION_SPEC.md](SANDBOX_APPLICATION_SPEC.md).)*

- **Purpose:** Provides authorized real application logs, APIs, read-only DB records, source code, and `pytest` execution for `FR-BUG-04..08` and `FR-DEL-04`.
- **Authentication / Isolation:**
  - DB queries connect exclusively as `sandbox_ro` (`SELECT` only on `sandbox.*`).
  - HTTP probes target `SANDBOX_BASE_URL` (`http://sandbox:8001` in Docker, `http://localhost:8001` locally) with optional `X-Sandbox-Observer-Key`.
  - File reads/searches strictly validated under `SANDBOX_REPO_PATH`.
- **Exposed Capabilities:**
  - `log_search(query, level?, since_minutes?) -> list[LogEntry]` (reads `sandbox/logs/sandbox.jsonl`, max 50 lines).
  - `db_query_readonly(sql) -> QueryResult` (AST-validated `SELECT`, max 100 rows, 5s timeout).
  - `api_probe(method="GET", path, params?) -> HTTPProbeResult` (GET-only by default; POST allowed only for explicit seeded `reproduce_issue` test endpoints).
  - `repo_search(pattern, subdir?) -> list[SearchMatch]` (ripgrep/Python regex inside `sandbox/`).
  - `repo_read(file_path, start_line, end_line) -> CodeSlice`.
- **Error Handling:** Timeouts (`5s` probe, `45s` pytest) return structured `ToolExecutionResult(success=False)` without throwing unhandled exceptions.

---

## 4. Integration 3 — Git & Pull Request (`GitPRProtocol`) `[Proposed]`

- **Purpose:** Isolates bug patches on feature branches and generates human-reviewable PRs (`FR-BUG-09`).
- **Default Implementation (`LocalGitPRAdapter`):**
  - Uses `subprocess_exec(["git", ...], cwd=SANDBOX_REPO_PATH)` (never `shell=True`).
  - Creates branch `fix/{case_key}-{attempt}`, stages edits inside `sandbox/`, commits locally, computes full unified diff, and records PR metadata inside `patch_attempts` + `approval_requests` (`CREATE_PR` / `MERGE_PR`).
  - Reverts via `git checkout -- . && git clean -fd` on any test failure.
- **Optional External (`GitHubPRAdapter`):**
  - Triggered only if `GIT_PROVIDER=github` + `GITHUB_TOKEN` + `GITHUB_REPO` are configured; pushes branch & calls `POST /repos/{owner}/{repo}/pulls` (never auto-merges).
- **Testing Strategy:** Integration test verifies branch isolation, clean revert on failed test, and rejection if patch path attempts `../backend/`.

---

## 5. Integration 4 — Ticketing (`TicketProtocol`) `[Proposed]`

- **Purpose:** Persists and tracks actionable engineering/ops tickets created by `AGT-PM` or `AGT-BUG` escalation (`FR-PRD-11`, `FR-OWN-02`).
- **Default (`InternalTicketAdapter`):** Operates on Postgres `tickets` table exposed cleanly via `/api/v1/tickets`.
- **Optional External (`JiraTicketAdapter`):** Maps `tickets` fields to Jira REST API v3 (`/rest/api/3/issue`) authenticated via Basic/Bearer token (`JIRA_BASE_URL`, `JIRA_API_TOKEN`) and syncs status during `ownership_scheduler` ticks.
- **Data Exchanged:** `external_ref`, `title`, `description`, `acceptance_criteria`, `dependencies`, `blockers`, `status`, `assignee`.

---

## 7. Integration 6 — Side-by-Side Observability (`LangSmith + Prometheus + Grafana`) `[Confirmed]`

*(Full specifications in [OBSERVABILITY_AND_TELEMETRY.md](OBSERVABILITY_AND_TELEMETRY.md).)*

- **LangSmith:** `langsmith` SDK captures nested `case_turn -> agent -> llm/tool` spans asynchronously (redacted via `auth_rbac.redact_sensitive()`, fail-open when `LANGSMITH_API_KEY` is omitted or offline).
- **Prometheus:** `GET /metrics` on `backend:8000` and `sandbox:8001` scraped every `15s` per `infra/prometheus/prometheus.yml`.
- **Grafana:** Provisioned dashboards (`infra/grafana/dashboards/*.json`) visualize provider fallback rates, token/USD spend, latency percentiles, and autonomous bug resolution outcomes.
