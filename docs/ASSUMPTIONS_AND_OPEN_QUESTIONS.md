# Assumptions and Open Questions

> **Purpose:** Explicitly surface all missing information, ambiguous requirements, technical assumptions, unverified decisions, and prioritized questions requiring human/stakeholder clarification—preventing silent assumptions from drifting into implementation.
> **Categories:** `[Unresolved]` = needs human confirmation | `[Proposed]` = working assumption made to unblock Phase 1 architecture.

---

## 1. Prioritized Open Questions Requiring Clarification `[Unresolved]`

### High Impact (Affects Core Integrations, Security, or Deployment Decisions)

| ID | Ambiguity / Missing Detail in PDF | Impact on Implementation | Proposed Default Until Confirmed | Question for Human / Evaluator |
|---|---|---|---|---|
| `OQ-01` | **Preferred LLM Provider & Observability Stack:** PDF allows free choice (Sec 3). | Impacts `llm_gateway`, `.env`, embeddings (`EMBEDDING_DIM` / `vector(N)`), and telemetry stack. | **RESOLVED (`[Confirmed]` by User):** LLM fallback chain **Groq (Primary) -> Gemini (Fallback 1) -> OpenAI (Fallback 2)** + **Gemini/OpenAI** embeddings via separate `EMBEDDING_*` settings; Side-by-side **LangSmith + Prometheus + Grafana**. | *(Resolved; model IDs remain configurable via `.env`.)* |
| `OQ-02` | **Live GitHub/Jira/Slack vs. Self-Contained Sandbox Adapters:** PDF requires *"authorised integrations"* and *"creating a pull request"* (Sec 2.C), and *"a sample application or sandbox"* (Sec 5), without specifying external SaaS accounts. | Determines whether `create_pr` and `create_ticket` must hit external GitHub/Jira APIs or operate locally inside `sandbox/.git` + Postgres `tickets`. | Self-contained local `LocalGitPRAdapter` + `InternalTicketAdapter` by default, with optional `GitHubPRAdapter` / `JiraTicketAdapter` / `SlackWebhookAdapter` via `.env`. | Should the submission target a local Git + built-in PR/ticket UI by default, or do you want live GitHub/Jira/Slack connected for the demo? |
| `OQ-03` | **Permission Scope for Autonomous Bug Fixes (`where permitted`):** PDF Sec 2.C says *"Proposing and, where permitted, implementing a fix"* and *"must not make unauthorised production changes"*. | Defines exact RBAC gate between sandbox auto-patching (`apply_patch_sandbox`) vs requiring human approval *before* even patching a sandbox branch vs before *merging* the PR. | `AGT-BUG` may write and test fixes autonomously on an isolated `fix/*` branch inside `sandbox/`, while **PR creation/merge and any config/prod change strictly require human `ENGINEER`/`ADMIN` approval**. | Should `AGT-BUG` require approval *before* editing a sandbox feature branch, or is autonomous sandbox branching + mandatory human PR review the intended boundary? |
| `OQ-04` | **Scope of "Configuration or Operational Issue" Auto-Fix:** Scenario 3 asks whether a 7 PM block is a bug, intentional compliance rule, or config issue. If it *is* a genuine misconfiguration, may AI propose a config PR or must it only escalate? | Affects `AGT-CLASSIFY` -> `CONFIG_OR_OPERATIONAL` exit path. | Explain intentional policy clearly; for misconfigurations, generate a `CONFIG_CHANGE` approval request (`ADMIN`/`ENGINEER`) without mutating live config autonomously. | For verified misconfigurations (non-compliance), should the agent open a config diff PR for review or file an ops ticket? |

### Medium Impact (Affects Thresholds, UX, & Evaluation Behavior)

| ID | Ambiguity / Missing Detail in PDF | Impact on Implementation | Proposed Default Until Confirmed | Question for Human / Evaluator |
|---|---|---|---|---|
| `OQ-05` | **Requester Validation Timeout / Unresponsive Requester (Pillar E):** PDF Sec 2.E says *"Validate whether the delivered solution addresses the original problem. Reopen issues when resolution is unsuccessful."* | Determines what happens if a requester never clicks confirm/reopen after delivery. | Remains `VALIDATING_RESOLUTION` with automated `AGT-FOLLOWUP` reminders (max 3x, 24h cooldown), then flags for `PRODUCT_MANAGER` manual closure (`[Proposed]`). | Should unanswered post-delivery validation remain open indefinitely or auto-close after $N$ days with requester notice? |
| `OQ-06` | **Definition of "Known Capabilities" & Domain Depth in Sandbox:** PDF lists 6 example problem types (dashboard, WhatsApp, dialer, reports, collections, agent productivity) without specifying tech stack of the target company system. | Determines richness of `CredCollect Sandbox` fixtures. | Seed `CredCollect Sandbox` with Collections Dashboard (Scenario 1), Outbound Dialer + 7 PM Compliance Curfew (Scenario 3), WhatsApp Dispatcher (Scenario 5), and CSV Report stub. | Do you want additional seeded bugs (e.g., slow dialer SQL N+1 query) beyond Scenarios 1, 3, and 5? |
| `OQ-07` | **Authentication Depth for Demo / Evaluation:** PDF Sec 3 requires RBAC, but doesn't require SSO/OAuth. | Affects login UX speed during live demo & Scenario 4 multi-stakeholder testing. | Standard JWT login + fast demo-role user switcher banner in dev mode (`APP_ENV=development` only) so an evaluator can test `REPORTER`, `PRODUCT_MANAGER`, `ENGINEER`, and `ADMIN` roles seamlessly. | Is a local seeded user table + quick dev-mode persona switcher acceptable for demonstrating RBAC and multi-stakeholder conflicts? |

### Low Impact (Operational Tunables)

| ID | Ambiguity / Detail | Proposed Default | Question |
|---|---|---|---|
| `OQ-08` | **Sufficiency, Cost & Retry Thresholds:** No exact numerical limits in PDF. | `sufficiency >= 0.75`, `confidence >= 0.70`, `MAX_STEPS_PER_TURN = 8`, `MAX_PATCH_ATTEMPTS = 3`, `MAX_CASE_COST_USD = $2.00`. | Any specific budget/latency SLAs to enforce? |
| `OQ-09` | **Target Deployment Environment for Demo:** Local laptop Docker Compose vs hosted Cloud URL (`working, deployable application`, Sec 5). | `docker-compose.yml` deployable identically locally or on any Linux Cloud VM (`Railway`/`Render`/`EC2`). | Will evaluation run locally via Docker Compose or expect a public hosted URL? |

---

## 2. Potential Requirement Tensions / Contradictions Identified `[Unresolved]`

1. **Speed of Autonomous Bug Resolution vs. Thorough Context Gathering:**
   - If a user gives an exact stack trace or clear symptom immediately, forcing extra intake turns annoys users; if a user gives an ambiguous complaint (*"dashboard broken"*), skipping intake causes hallucinated guesses.
   - *Design Resolution (`[Proposed]`):* Dynamic `information_sufficiency_score` lets clear reports pass intake in `0–1` turn while vague reports trigger up to `3` targeted clarifying questions.
2. **7-Calendar-Day Timeline vs. Breadth of 6 Pillars + Sandbox + Eval + Video:**
   - PDF Section 7 explicitly instructs: *"Prioritise a working end-to-end solution over feature completeness. Clearly communicate what you have implemented, what you have not implemented and why."*
   - *Design Resolution (`[Proposed]`):* Build rock-solid end-to-end flows covering all 6 pillars + 5 mandatory scenarios locally first; defer live third-party SaaS OAuth integrations (Jira/GitHub/Slack) behind optional adapters unless confirmed in `OQ-02`.

---

## 3. Working Technical Assumptions `[Proposed]`

1. **Docker & Python 3.12+ / Node 20+ Availability:** Local and evaluation environments support running Docker Compose (`postgres:16+pgvector`, Python `backend`, Python `sandbox`, Node `frontend`).
2. **LLM JSON Mode / Tool Calling Support:** The configured primary LLM supports structured JSON output or tool-calling reliably (`>= 95%` first-pass schema compliance with 1-shot `PRM-GUARD-001` repair).
3. **Synthetic Sandbox Data:** All borrower, loan, payment, and phone fixtures in `CredCollect Sandbox` are 100% synthetic (no real customer PII).
4. **Sequential Per-Case Execution:** Two concurrent messages on the same `case_id` serialize via optimistic `cases.version` retry (short transactions; no locks held during LLM/tool work) so Scenario 4 conflict detection stays race-free.

---

## 4. Risks of Unresolved Questions

| Risk | Linked Question | Mitigation Built into Architecture |
|---|---|---|
| Embedding dimension mismatch if provider changes (`1536` vs `768`) | `OQ-01` | Config setting + normalized vector projection / explicit Alembic migration step before changing `EMBEDDING_MODEL`. |
| Evaluator expects real GitHub PR URL vs in-app PR diff | `OQ-02` | Adapter `GitPRProtocol` supports both `LocalGitPRAdapter` (zero setup) and `GitHubPRAdapter` via single `.env` switch. |
| Cost spike during repeated live eval runs | `OQ-08` | Model tiering (`FAST` vs `REASONING`), hard `$2.00` per-case cap, and `FakeLLMProvider` for deterministic CI tests. |
