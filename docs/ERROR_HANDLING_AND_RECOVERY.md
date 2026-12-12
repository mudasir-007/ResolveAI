# Error Handling and Recovery

> **Purpose:** Failure taxonomy, error codes, timeout/retry/circuit-breaker policies, sandbox patch rollback, state checkpoint recovery, and dead-letter handling for **ResolveAI**.
> **Categories:** `[Specified]` = failure recovery / failed-fix requirements in PDF | `[Proposed]` = concrete resilience engineering parameters.

---

## 1. Error Categories & Canonical Error Codes `[Proposed]`

| Category | Error Code | HTTP Status | Description | Recoverable? |
|---|---|---|---|---|
| **Auth / RBAC** | `AUTH_UNAUTHORIZED` | `401` | Missing, malformed, or expired JWT token. | User re-authenticates |
| **Auth / RBAC** | `PERMISSION_DENIED` | `403` | Human role or AI agent attempted unauthorized action/tool/path/SQL. | No (Audit logged) |
| **Validation** | `VALIDATION_ERROR` | `422` | Invalid request body, unknown enum, or payload bounds exceeded. | User corrects input |
| **Concurrency** | `CASE_LOCK_CONFLICT` | `409` | Optimistic version mismatch or closed/decided state conflict. | Client refreshes & retries |
| **LLM Gateway** | `LLM_SCHEMA_INVALID` | `502` / Internal | Model output failed Pydantic validation even after 1-shot repair. | Yes (Fallback response) |
| **LLM Gateway** | `LLM_RATE_LIMITED` | `503` / Internal | Upstream provider `429` after backoff retries exhausted. | Yes (Fallback model / queue) |
| **LLM Gateway** | `LLM_CIRCUIT_OPEN` | `503` | Circuit breaker tripped after 5 consecutive provider errors. | Auto half-open in 30s |
| **Tool Runtime** | `TOOL_TIMEOUT` | Internal | Sandbox probe or `pytest` exceeded execution timeout. | Yes (Agent notified -> retry/escalate) |
| **Tool Runtime** | `TOOL_EXECUTION_ERROR` | Internal | Sandbox app down, invalid SQL syntax, or git apply failure. | Yes (Rollback + agent adapts) |
| **Bug Resolution** | `PATCH_TESTS_FAILED` | Internal | Proposed fix failed sandbox `pytest` suite (Scenario 5). | Yes (`git checkout`, revise up to 3x, else Escalate) |
| **Governance** | `BUDGET_EXCEEDED` | Internal | Case exceeded `MAX_CASE_STEPS_PER_TURN` or `MAX_CASE_COST_USD`. | Graceful Escalation |
| **System** | `DB_UNAVAILABLE` | `503` | PostgreSQL connection pool failure. | Readiness fails; reconnect backoff |

---

## 2. Retry Policies, Exponential Backoff & Timeouts `[Proposed]`

| Operation | Timeout | Max Retries | Backoff Strategy |
|---|---|---|---|
| **LLM API Call (`llm_gateway`)** | `30s` (`FAST`), `60s` (`REASONING`) | `3` attempts (`429`/`5xx`/network) | Exponential `1s -> 2s -> 4s` + full jitter (`0..500ms`) |
| **LLM Schema Validation Repair** | `20s` | `1` automatic repair call (`PRM-GUARD-001`) | Immediate |
| **Sandbox HTTP Probe (`api_probe`)** | `5s` | `2` attempts (connection/502) | `0.5s -> 1.5s` |
| **Sandbox DB Query (`db_query_readonly`)** | `5s` (`SET statement_timeout = 5000`) | `0` (agent fixes query on syntax err) | N/A |
| **Sandbox Pytest (`run_tests`)** | `45s` | `0` per patch (retries via new hypothesis) | N/A |
| **External Notification / Webhook** | `5s` | `3` scheduler cycles | `1m -> 5m -> 15m` |

---

## 3. Circuit Breaker Design (`llm_gateway` & External Adapters) `[Proposed]`

- **States:** `CLOSED` -> `OPEN` -> `HALF_OPEN` (tracked independently per provider: `groq`, `gemini`, `openai` and exported via `resolveai_llm_circuit_breaker_state` Prometheus gauge).
- **Trip Threshold:** `5` consecutive transient/`429`/`5xx` failures within `60s` window opens that provider's breaker for `30s`.
- **Ordered Fallback Chain (`[Confirmed]`):**
  1. Attempt **Groq** first (`FAST` or `REASONING`). On `429`, `5xx`, timeout, or `OPEN` breaker -> automatically fall back to **Gemini**, then **OpenAI** (recording `resolveai_llm_fallback_total` + LangSmith fallback tag).
  2. For vector embeddings (`embed()`), chain runs **Gemini -> OpenAI** directly (Groq has no embedding endpoint).
  3. If ALL three providers are exhausted or `OPEN`: pause turn cleanly at last persisted `workflow_checkpoints` row, return friendly status (`"All configured AI providers temporarily degraded; case state saved safely"`), emit `LLM_CIRCUIT_OPEN` audit event, and allow seamless resume once any provider recovers.
- **Observability Fail-Open Rule:** LangSmith tracing errors or network timeouts NEVER fail or delay user/orchestrator requests—failures log a local warning and continue cleanly.

---

## 4. Partial Failure Handling & Sandbox Rollback `[Specified]` & `[Proposed]`

### 4.1 Failed Bug Patch Recovery (Scenario 5, `[Specified]`)
When `AGT-BUG` applies a patch and `run_tests` fails (or raises timeout/crash):
1. `tool_runtime` executes deterministic `git checkout -- .` + `git clean -fd` inside `sandbox/` inside a `try/finally` guarantee—zero broken code can remain on disk.
2. `patch_attempts` records `status = ROLLED_BACK`, exact `git_diff`, `test_exit_code`, and truncated traceback.
3. If `attempt < 3`, `orchestrator_engine` re-invokes `AGT-BUG` (`PRM-BUG-003`) with prior failed diffs & stderr so it revises assumptions.
4. At `attempt == 3`, triggers `PRM-BUG-004` (`EscalationPacket`) and files `BUG_ESCALATION` ticket containing full diagnostic history.

### 4.2 Partial Tool Failure During Investigation
If one probe fails (e.g., `api_probe` gets `ConnectionRefused` because `sandbox-app` restarted) while `log_search` and `repo_read` succeed:
- `tool_runtime` returns `ToolExecutionResult(success=False, error_code="TOOL_EXECUTION_ERROR", data={"detail": ...})` instead of raising an unhandled exception.
- Agent receives structured error, continues using available evidence or explicitly tells the user/escalation packet *"Live API probe unavailable; diagnosis based on logs and code inspection"*, preventing fabricated confidence!

### 4.3 Mid-Turn Process Crash & State Restoration (`workflow_checkpoints`)
Every agent invocation inside `orchestrator_engine` saves an atomic `workflow_checkpoints` snapshot after completion. On startup or turn retry:
- `orchestrator_engine` inspects latest checkpoint for `case_id` (`step_number`, `next_agent`, `state_json`).
- Resumes cleanly without re-sending duplicate user notifications or duplicating `prd_versions`.

---

## 5. Dead-Letter Handling (Background Tasks) `[Proposed]`

Background jobs (`followup_tasks` and async `AGT-KNOWLEDGE` distillation) track `attempt_count`:
- After `3` consecutive execution failures (e.g., notification adapter unreachable or knowledge LLM failure):
  - Task transitions to `status = FAILED_DEAD_LETTER` (or `CANCELLED` with `error_detail` in `audit_events`).
  - Does **NOT** silently vanish or crash the `ownership_scheduler` loop; surfaced in `/api/v1/audit-events?action=DEAD_LETTER` and Admin dashboard for inspection/re-queue.
