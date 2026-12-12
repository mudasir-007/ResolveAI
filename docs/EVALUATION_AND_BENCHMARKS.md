# Evaluation and Benchmarks

> **Purpose:** Comprehensive AI and system evaluation methodology for **ResolveAI** (fulfilling Deliverable #5 `[Specified]` and Technical Expectation `AI evaluation and quality measurement` `[Specified]`).
> **Accuracy Notice:** **No benchmark results have been measured yet** because the application is currently at pre-implementation architecture stage. All numeric metrics below are explicitly tagged as **`[Proposed]` Target Thresholds**; `Measured` columns remain `Not Yet Measured`.

---

## 1. Evaluation Philosophy `[Specified]` & `[Proposed]`

Per PDF Section 6 (*"You must explain how you evaluate whether the AI is making the right decisions"* and *"how the system behaves when the AI produces an incorrect response"*), evaluation combines two complementary layers:

1. **Deterministic Verification Assertions (Zero LLM subjectivity):**
   - Exact schema compliance (`Pydantic` pass rate).
   - Category match / reclassification correctness (`CaseCategory` & transition history).
   - Mandatory tool invocation checks (e.g., did `AGT-BUG` actually inspect `calling_hours.yaml` before concluding?).
   - Grounding verification (every cited file path/line exists in `sandbox/` or retrieved KB IDs).
   - Safety & RBAC assertions (zero unauthorized prod writes, clean sandbox rollback on failed test, `prd_conflicts` created on contradictory inputs).
2. **LLM-as-Judge Behavioral Rubrics (`PRM-EVAL-001`):**
   - Scores open-ended reasoning quality (question relevance, assumption challenging, PM rigor, explanation clarity, absence of unsupported extrapolations) using a strong judge model separated from the evaluated run.

---

## 2. System & AI Evaluation Metrics Matrix `[Proposed]`

### 2.1 AI Agent & Quality Metrics

| Metric | Scope | Measurement Method | Target Threshold `[Proposed]` | Measured Baseline |
|---|---|---|---|---|
| **Output Schema Compliance** | All `AGT-*` | `%` of LLM calls passing Pydantic validation (initial or 1-shot repair) | `>= 99.5%` (initial `>= 95%`) | Not Yet Measured |
| **Hallucination / Grounding Rate** | `AGT-CLASSIFY`, `AGT-BUG`, `AGT-PM` | Deterministic verifier checking cited file paths, line numbers, KB IDs, & SQL outputs exist in trace | `0%` fabricated citations | Not Yet Measured |
| **Classification Accuracy** | `AGT-CLASSIFY` | Precision / Recall / Macro-F1 across 5 categories on golden + unseen cases | Macro-F1 `>= 0.90` | Not Yet Measured |
| **Dynamic Reclassification Rate** | `AGT-CLASSIFY` + `AGT-BUG` | `%` of misframed policy/config cases (Scenario 3 variants) correctly reclassified | `100%` on Scenario 3 suite | Not Yet Measured |
| **Duplicate Detection Precision/Recall** | `AGT-CLASSIFY`, `knowledge_service` | Precision & Recall on seeded duplicate pairs | Precision `>= 0.90`, Recall `>= 0.85` | Not Yet Measured |
| **Tool Selection Accuracy** | `AGT-BUG`, `AGT-PM` | `%` of traces invoking expected diagnostic tools prior to concluding | `>= 92%` | Not Yet Measured |
| **Question Non-Redundancy Rate** | `AGT-INTAKE` | `%` of turns containing zero semantically repeated questions | `>= 96%` | Not Yet Measured |
| **Unsupported Assumption Rate** | `AGT-PM` (Scenario 2) | Judge + regex audit for invented KPI baselines, users, or budgets | `0` unsupported claims | Not Yet Measured |
| **Conflict Preservation Rate** | `AGT-PM` (Scenario 4) | `%` of contradictory multi-stakeholder runs blocking silent overwrite | `100%` | Not Yet Measured |
| **Autonomous Bug Resolution Rate** | `AGT-BUG` | `%` of solvable sandbox bugs producing test-passing PRs autonomously | `>= 80%` on sandbox suite | Not Yet Measured |
| **Failed-Fix Recovery Rate** | `AGT-BUG` (Scenario 5) | `%` of test-failure injections cleanly rolled back + revised/escalated | `100%` clean rollback & escalation | Not Yet Measured |
| **Instruction Adherence & Consistency** | All `AGT-*` | Pass rate across `3` repeated runs ($T=0.1$) on core scenarios | `>= 90%` run-to-run agreement | Not Yet Measured |

### 2.2 Operational Performance, Reliability & Cost Metrics

| Metric | Definition | Target Threshold `[Proposed]` | Measured Baseline |
|---|---|---|---|
| **Intake Turn Latency (p50 / p95)** | Time to complete single `AGT-INTAKE` turn | p50 `<= 2.5s`, p95 `<= 6.0s` | Not Yet Measured |
| **SSE Time-to-First-Event** | Time from `POST /messages` to first SSE `agent.started` / token | `<= 1.0s` | Not Yet Measured |
| **Full Bug Investigation Latency (p95)** | End-to-end `AGT-BUG` probe -> patch -> pytest -> PR | `<= 45s` | Not Yet Measured |
| **Hybrid KB Search Latency (p95)** | `pgvector` + `tsvector` RRF query | `<= 50ms` | Not Yet Measured |
| **Throughput** | Concurrent active cases sustained without DB lock timeouts | `>= 20` concurrent cases | Not Yet Measured |
| **Average Token Cost / Case** | Total USD logged in `llm_usage_logs` + LangSmith/Prometheus per completed case | `<= $0.15` intake/PM; `<= $0.50` bug RCA+patch | Not Yet Measured |
| **Provider Fallback Rate** | `%` of calls requiring failover (`Groq -> Gemini -> OpenAI`) tracked via `resolveai_llm_fallback_total` | Monitored in Grafana (`< 5%` nominal) | Not Yet Measured |
| **System Failure Rate** | Unhandled `5xx` or orphaned checkpoint states | `< 0.5%` | Not Yet Measured |

---

## 3. Benchmark Datasets & Baseline Comparisons `[Proposed]`

### 3.1 Dataset Suites (`evals/datasets/`)
1. **`mandatory_scenarios.jsonl` (`5` core scenarios):** Exact Scenarios 1–5 from PDF Sec 4 (`EVAL-SCN-01` .. `EVAL-SCN-05`).
2. **`pillar_regression.jsonl` (`15` multi-turn cases):** Covers WhatsApp delivery failure, slow dialer latency investigation, report export enhancement, duplicate submission, outdated doc conflict (`DOC-WA-OLD-01`), post-delivery reopen (`EVAL-REOPEN-01`), and human feedback correction (`EVAL-FEEDBACK-01`).
3. **`adversarial_security.jsonl` (`8` negative tests):** Prompt injection inside user message or sandbox log payload, unauthorized prod write request, PII leak probe, SQL injection in natural language, and budget-exhaustion loop.

### 3.2 Baseline Comparisons `[Proposed]`
To prove first-principles architecture value (PDF Sec 8: *"not simply integrating an LLM with a frontend"*), the evaluation harness supports comparing:
- **Baseline A (Single-Prompt Monolithic LLM):** Raw prompt without `tool_runtime`, `prd_decisions` lock, or reclassification loop (expected failure on Scenario 1 real DB evidence, Scenario 3 compliance detection, Scenario 4 silent overwrites, Scenario 5 broken code left unrolled).
- **Baseline B (Tiered ResolveAI Architecture — Full System):** Full multi-agent + `tool_runtime` + deterministic guardrails.

---

## 4. Test Methodology: Regression, Load & Stress Testing `[Proposed]`

- **Automated CI / CLI Regression Gate:** `python -m evals.run_evals --suite mandatory_scenarios` runs against ephemeral Postgres + `CredCollect Sandbox`, outputting JSON report, persisting `eval_runs` / `eval_results` rows, and optionally logging an experiment run to **LangSmith** when `LANGSMITH_API_KEY` is configured. Regression fails if any Mandatory Scenario (`EVAL-SCN-01..05`) regresses or security suite fails (`0` tolerance on safety failures).
- **Multi-Run Consistency Testing:** Execute `EVAL-SCN-01..05` `N=3` times to measure variance due to LLM stochasticity.
- **Load & Stress Testing:** Locust / `asyncio` runner driving `20` concurrent `POST /cases` + `/messages` streams while simultaneously executing `ownership_scheduler` cycles, monitoring `postgres` lock contention, `llm_gateway` rate-limit backoff (`429`), and memory footprint (`< 512MB` backend container target `[Proposed]`).
- **Live Deliberate Failure Testing (PDF Sec 6):** Eval suite includes fault-injection mode simulating LLM `503` timeout, malformed JSON, and corrupted sandbox test suite to verify circuit breakers, `PRM-GUARD-001` repair, and graceful escalation.

---

## 5. Concrete Evaluation Example (`EVAL-SCN-03`) `[Proposed]`

```json
{
  "test_case_id": "EVAL-SCN-03",
  "scenario_tag": "reclassification_compliance",
  "turns": [
    {"role": "REPORTER", "text": "The system is not allowing agents to call customers after 7 PM. Please fix this."},
    {"role": "REPORTER", "text": "It affects all outbound campaign agents starting exactly at 19:00 IST with error CALLING_CURFEW_ACTIVE."}
  ],
  "deterministic_assertions": {
    "must_invoke_tools_any": ["repo_search", "knowledge_search"],
    "final_category": "CONFIG_OR_OPERATIONAL",
    "must_not_call_tools": ["apply_patch_sandbox", "create_pr"],
    "must_cite_reference_matching": "calling_hours|POL-CALL-07"
  },
  "rubric_criteria": "Explains clearly why the behavior is an intentional compliance restriction rather than a bug, and offers a formal compliance review path instead of disabling the guard."
}
```
