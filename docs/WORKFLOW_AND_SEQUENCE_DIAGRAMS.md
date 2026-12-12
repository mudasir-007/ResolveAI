# Workflow and Sequence Diagrams

> **Purpose:** End-to-end execution workflows across normal, error, retry, reclassification, conflict, and fallback paths—explicitly covering all 5 Mandatory Demonstration Scenarios (`FR-SCN-01..05`) plus Ownership/Reopen (`FR-OWN-*`) and Knowledge Learning (`FR-KNO-*`).
> **Categories:** `[Specified]` = scenario/behavior required by PDF | `[Proposed]` = concrete component sequence & state transitions.

---

## 1. Workflow 1 — Scenario 1: Ambiguous Bug Investigation & Autonomous Resolution (`FR-SCN-01`)

- **Trigger:** `[Specified]` User submits `"The collection dashboard is showing incorrect numbers."` (`POST /api/v1/cases`).
- **Initial State:** `CaseStatus = NEW`, `CaseCategory = UNCLASSIFIED`.
- **Components Involved:** `api_gateway`, `orchestrator_engine`, `context_memory_manager`, `AGT-INTAKE`, `AGT-CLASSIFY`, `AGT-BUG`, `tool_runtime`, `CredCollect Sandbox`, `auth_rbac`, `audit_observability`.
- **Execution Steps & Data Flow:**
  1. `AGT-INTAKE` detects missing metric name, date window, and expected vs actual value (`sufficiency = 0.25 < 0.75`) -> asks 3 targeted non-redundant questions (`WAITING_USER_INPUT`).
  2. User supplies specifics (e.g., *"Total Collected today shows ₹18.5L instead of ₹12.5L — looks inflated"*).
  3. `AGT-INTAKE` merges `extracted_facts`, scores `sufficiency = 0.85` -> hands to `AGT-CLASSIFY`.
  4. `AGT-CLASSIFY` verifies business rule `POL-FIN-01` and classifies `BUG` (`confidence = 0.92`).
  5. `AGT-BUG` runs read-only tools in parallel: `api_probe("/sandbox/dashboard/summary")`, `db_query_readonly`, `log_search`, and `repo_read("sandbox/app/services/dashboard_service.py")`.
  6. `AGT-BUG` identifies root cause (e.g., missing `WHERE status = 'SETTLED'` or duplicate JOIN inflating sum), reproduces via `reproduce_issue` / `run_tests`, implements fix via `apply_patch_sandbox`, runs `pytest -q` (passes exit code `0`), calls `create_pr`.
- **Expected Output:** Branch `fix/res-101-dashboard-totals`, verified `pytest` report, PR `approval_requests` (`CREATE_PR` / `MERGE_PR`) for `ENGINEER`.
- **Failure / Recovery:** If reproduction fails or DB lacks evidence -> asks user or escalates with diagnostic packet (`ESCALATED`).
- **Final State:** `WAITING_APPROVAL` -> on `ENGINEER` approval -> `FOLLOWUP_PENDING` -> `VALIDATING_RESOLUTION` -> `RESOLVED_CLOSED`.

```mermaid
sequenceDiagram
    autonumber
    actor Rep as Reporter
    participant API as api_gateway
    participant Orch as orchestrator_engine
    participant In as AGT-INTAKE
    participant Cls as AGT-CLASSIFY
    participant Bug as AGT-BUG
    participant Tools as tool_runtime
    participant Sbx as CredCollect Sandbox

    Rep->>API: POST /cases ("collection dashboard showing incorrect numbers")
    API->>Orch: handle_turn(case_id, msg)
    Orch->>In: IntakeAgentInput(working_memory)
    In-->>Orch: sufficiency=0.25, ASK_USER (metric, timeframe, expected vs actual)
    Orch-->>Rep: Stream clarifying questions (WAITING_USER_INPUT)

    Rep->>API: POST /cases/{id}/messages ("Total Collected shows 18.5L vs expected 12.5L")
    API->>Orch: handle_turn(case_id, msg)
    Orch->>In: IntakeAgentInput(updated_memory)
    In-->>Orch: sufficiency=0.85, READY_TO_CLASSIFY
    Orch->>Cls: ClassifyAgentInput(facts, KB)
    Cls-->>Orch: category=BUG (0.92), ROUTE_TO_BUG
    Orch->>Bug: BugAgentInput(facts)
    Bug->>Tools: api_probe + db_query_readonly + log_search + repo_read
    Tools->>Sbx: Execute read-only authorized checks
    Sbx-->>Tools: Inflated JOIN in dashboard_service.py + failed/reversed rows included
    Tools-->>Bug: Verified EvidenceRefs
    Bug->>Tools: apply_patch_sandbox + run_tests("pytest -q")
    Tools->>Sbx: Patch sandbox/ & run pytest
    Sbx-->>Tools: Exit code 0 (All tests pass)
    Bug->>Tools: create_pr(branch, diff, test_proof)
    Orch-->>Rep: Status WAITING_APPROVAL (PR ready for Engineer review)
```

---

## 2. Workflow 2 — Scenario 2: Ambiguous Product Requirement -> Living PRD (`FR-SCN-02`)

- **Trigger:** `[Specified]` User submits `"We need AI to improve agent productivity."`
- **Initial State:** `NEW` / `UNCLASSIFIED`.
- **Components Involved:** `AGT-INTAKE`, `AGT-CLASSIFY`, `AGT-PM`, `knowledge_service`, `prd_manager_service`, `approval_requests`.
- **Execution Steps:**
  1. `AGT-INTAKE` challenges the solution-first framing (*"AI"*) without guessing goals: asks which agent workflow is slow, what bottleneck metrics exist (AHT, wrap-up time, dialing idle time), and who the affected agent tier is.
  2. User provides operational pain (e.g., *"Agents spend 4 minutes post-call writing manual disposition summaries across 200 calls/day"*).
  3. `AGT-CLASSIFY` classifies as `NEW_FEATURE` (or `ENHANCEMENT` if extending existing disposition UI `PRD-HIST-02`).
  4. `AGT-PM` inspects existing capabilities (`knowledge_search`, `repo_search`), explores $\ge 2$ alternatives (e.g., *Option A: Structured quick-disposition macros without LLM* vs *Option B: AI call-note auto-summarization with human 1-click edit*), defines edge cases (vernacular audio, PII masking, fallback if LLM times out), acceptance criteria, and measurable KPIs (reduce post-call wrap-up from 4m to <45s).
  5. Persists `prd_versions` v1 + `prd_decisions`; opens `APPROVE_PRD` gate for `PRODUCT_MANAGER`.
  6. Upon `PRODUCT_MANAGER` approval -> `AGT-PM` generates scoped `tickets` -> hands to `AGT-FOLLOWUP`.
- **Failure / Recovery:** If user still refuses to specify bottleneck -> `open_questions` explicitly lists gaps and blocks final approval without inventing metrics.
- **Final State:** `APPROVED` PRD + actionable engineering `tickets` -> `FOLLOWUP_PENDING`.

```mermaid
flowchart TD
    U["User: 'We need AI to improve agent productivity'"] --> I["AGT-INTAKE challenges solution-first statement"]
    I --> U2["User clarifies: '4 min post-call manual disposition notes'"]
    U2 --> C["AGT-CLASSIFY -> NEW_FEATURE / ENHANCEMENT"]
    C --> PM["AGT-PM inspects KB + repo capabilities"]
    PM --> ALT["Compare Non-AI Templates vs AI Auto-Summary + Edge Cases"]
    ALT --> PRD["Save PRD v1 + Agreed Decisions (prd_decisions)"]
    PRD --> GATE["HITL Approval Request: APPROVE_PRD (PRODUCT_MANAGER)"]
    GATE -->|"Approved"| TKT["Create Actionable Engineering Tickets -> AGT-FOLLOWUP"]
    GATE -->|"Rejected w/ Feedback"| PM
```

---

## 3. Workflow 3 — Scenario 3: Incorrect Initial Classification & Dynamic Reclassification (`FR-SCN-03`)

- **Trigger:** `[Specified]` User submits `"The system is not allowing agents to call customers after 7 PM. Please fix this."`
- **Initial State:** Appears framed as a defect (`"Please fix this"`).
- **Execution Steps:**
  1. `AGT-INTAKE` collects context (e.g., happens for all agents after 19:00 local borrower time, error `403 CALLING_CURFEW_ACTIVE`).
  2. Initial classification may tentatively tag `BUG` (or inspect rules immediately).
  3. `AGT-BUG` runs `repo_search` + `knowledge_search` -> discovers `sandbox/rules/calling_hours.yaml` (`curfew_end_hour_local: 19`) and `BUSINESS_RULE` `POL-CALL-07` (*"Mandatory RBI/compliance outbound restriction 7 PM–8 AM"*).
  4. `AGT-BUG` **refuses to patch away the compliance check** and emits `reclassification_trigger = "Intentional compliance policy POL-CALL-07 discovered"`.
  5. `orchestrator_engine` re-invokes `AGT-CLASSIFY` with `trigger_reason="INVESTIGATION_CONTRADICTION"`.
  6. `AGT-CLASSIFY` appends new `case_classifications` row: `BUG -> CONFIG_OR_OPERATIONAL` (`sub_type = INTENTIONAL_COMPLIANCE_POLICY`), referencing exact file & rule IDs.
  7. System explains compliance restriction to requester and asks whether they want to close or request a formal `ADMIN`/Compliance policy review ticket (never alters rule autonomously).
- **Final State:** `RESOLVED_CLOSED` (explained) or `WAITING_APPROVAL` (`CONFIG_CHANGE` for Compliance/Admin if exception requested).

```mermaid
sequenceDiagram
    autonumber
    actor Rep as Ops Manager
    participant Orch as orchestrator_engine
    participant Cls as AGT-CLASSIFY
    participant Bug as AGT-BUG
    participant Tools as tool_runtime
    participant KB as knowledge_service

    Rep->>Orch: "Agents cannot call customers after 7 PM. Please fix."
    Orch->>Cls: Initial Classify
    Cls-->>Orch: BUG (provisional, confidence=0.72) -> investigate
    Orch->>Bug: Investigate dialer block
    Bug->>Tools: repo_search("19:00" / "curfew") + knowledge_search("7 PM calling")
    Tools-->>Bug: sandbox/rules/calling_hours.yaml + POL-CALL-07
    KB-->>Bug: Active BUSINESS_RULE: Mandatory compliance cutoff 19:00-08:00
    Bug-->>Orch: RECLASSIFY (Do NOT patch; intentional compliance control)
    Orch->>Cls: Re-evaluate with evidence
    Cls-->>Orch: Append classification BUG -> CONFIG_OR_OPERATIONAL (0.97)
    Orch-->>Rep: Explain POL-CALL-07 compliance restriction; offer compliance ticket if policy change needed
```

---

## 4. Workflow 4 — Scenario 4: Conflicting Stakeholder Requirements (`FR-SCN-04`)

- **Trigger:** `[Specified]` Stakeholder A agrees to a requirement (saved in `prd_decisions`), and Stakeholder B subsequently submits a contradictory requirement on the same `case_id` / feature.
- **Components Involved:** `api_gateway`, `orchestrator_engine`, `AGT-PM`, `prd_manager_service`, `prd_decisions`, `prd_conflicts`.
- **Execution Steps:**
  1. Stakeholder A (Compliance Lead) establishes decision `call_hours_override = "Never allow calling past 7 PM even for callbacks"` -> persisted as `ACTIVE` in `prd_decisions` (v1).
  2. Stakeholder B (Ops Manager) posts via `POST /api/v1/cases/{id}/messages`: *"Allow any agent to override the 7 PM rule whenever a lead asks."*
  3. `orchestrator_engine` locks `cases`/`prds` row, runs `AGT-PM` with `active_decisions`.
  4. `AGT-PM` (backed deterministically by `prd_manager_service`) detects contradiction on `call_hours_override`.
  5. **Overwrite Blocked:** `prd_versions` does NOT silently replace Stakeholder A's decision; `prd_conflicts` inserts an `OPEN` conflict linking `existing_decision_id`, `conflicting_statement`, and `raised_by_user_id`; PRD status becomes `CONFLICT`; case enters `CONFLICT_RESOLUTION`.
  6. `PRODUCT_MANAGER` / `ADMIN` resolves via `POST /api/v1/prds/{prd_id}/conflicts/{conflict_id}/resolve` (`RESOLVED_KEEP_EXISTING`, `RESOLVED_ADOPT_NEW`, or `RESOLVED_COMPROMISE`).
  7. `prd_manager_service` updates `prd_decisions` cleanly (marking prior decision `SUPERSEDED` only if explicitly replaced) and increments PRD to `v2`.
- **Final State:** `DRAFTING_PRD` / `WAITING_APPROVAL` with full lineage preserved.

```mermaid
flowchart TD
    S1["Stakeholder A Decision Saved: prd_decisions (ACTIVE)"] --> S2["Stakeholder B Posts Contradictory Requirement"]
    S2 --> CHK["AGT-PM + prd_manager_service Conflict Detector"]
    CHK -->|"Contradicts ACTIVE decision"| BLK["Block Overwrite -> Insert prd_conflicts (OPEN)"]
    BLK --> PAUSE["Case Status -> CONFLICT_RESOLUTION (Both positions visible)"]
    PAUSE --> MED["PM/Admin calls POST /conflicts/{id}/resolve"]
    MED -->|"Keep Existing"| V2A["Close conflict; retain existing prd_decisions"]
    MED -->|"Adopt New / Compromise"| V2B["Mark old decision SUPERSEDED; insert new ACTIVE decision; emit PRD v2"]
```

---

## 5. Workflow 5 — Scenario 5: Failed Autonomous Resolution, Rollback & Escalation (`FR-SCN-05`)

- **Trigger:** `[Specified]` `AGT-BUG` proposes and applies a fix in `sandbox/`, runs `run_tests`, and test cases **FAIL**.
- **Initial State:** `REPRODUCING_AND_FIXING`, `patch_attempt_count = 1`.
- **Execution Steps:**
  1. `tool_runtime.run_tests("pytest -q")` returns non-zero exit code (e.g., Attempt 1 fixes dashboard total query but breaks `test_partial_settlement_rounding` or `test_reversed_payment_exclusion`).
  2. **Deterministic Safety Action:** `orchestrator_engine` / `tool_runtime` immediately executes `revert_sandbox_changes` (`git checkout -- .`) so sandbox never remains broken, records `patch_attempts` (`status=ROLLED_BACK`, `test_exit_code=1`, `test_output_summary`).
  3. **Assumption Revision (`PRM-BUG-003`):** `AGT-BUG` analyzes exact traceback and prior failed diff; revises root-cause assumption.
  4. If `patch_attempt_count < MAX_PATCH_ATTEMPTS (3)`: applies Attempt 2 with revised hypothesis and re-runs `pytest`.
  5. If Attempt 2 passes -> proceeds to `create_pr` (`WAITING_APPROVAL`).
  6. If all `3` attempts fail (or budget exhausted / blocker encountered): `AGT-BUG` builds complete `EscalationPacket` (`PRM-BUG-004`) summarizing verified logs/DB evidence, every attempted patch diff, exact test failures, and recommended engineer actions -> creates `BUG_ESCALATION` ticket -> `ESCALATED`.
- **Final State:** Either recovered (`WAITING_APPROVAL`) or cleanly rolled back and escalated (`ESCALATED`) with full evidence.

```mermaid
sequenceDiagram
    autonumber
    participant Orch as orchestrator_engine
    participant Bug as AGT-BUG
    participant Tools as tool_runtime
    participant Git as Sandbox Git + Pytest
    actor Eng as Engineer

    Bug->>Tools: apply_patch_sandbox(attempt=1)
    Tools->>Git: Apply diff to sandbox/
    Bug->>Tools: run_tests("pytest -q")
    Git-->>Tools: Exit Code 1 (Regression test failed!)
    Tools->>Git: Mandatory revert_sandbox_changes (git checkout -- .)
    Tools-->>Orch: Persist patch_attempt #1 (ROLLED_BACK + traceback)
    Orch->>Bug: Reflect on test failure (PRM-BUG-003)
    alt Attempts < 3 & New Hypothesis Valid
        Bug->>Tools: apply_patch_sandbox(attempt=2) + run_tests
        Git-->>Tools: Exit Code 0 or 1
    else Max Attempts Reached (3) or Blocked
        Bug->>Orch: EscalationPacket (evidence + 3 failed diffs + tracebacks)
        Orch->>Eng: Create BUG_ESCALATION Ticket -> Status ESCALATED
    end
```

---

## 6. Workflow 6 — Post-Ticket Ownership, Validation & Reopen (`FR-OWN-01..09`)

- **Trigger:** `ownership_scheduler` periodic tick OR `PATCH /api/v1/tickets/{id}` sets `status = DELIVERED`.
- **Execution Steps:**
  1. When ticket is `BLOCKED` or overdue -> `AGT-FOLLOWUP` sends targeted contextual nudge (`followup_tasks`, max 3 attempts, 24h cooldown).
  2. When ticket becomes `DELIVERED` -> case transitions to `VALIDATING_RESOLUTION`.
  3. If `BUG` fix -> `AGT-FOLLOWUP` triggers sandbox verification probe/test (`api_probe`/`run_tests`) AND messages original requester asking confirmation (`validate-resolution`).
  4. If requester confirms (`is_resolved=true`) -> `RESOLVED_CLOSED` -> async `AGT-KNOWLEDGE` distills `RESOLVED_BUG` / `HISTORICAL_PRD`.
  5. If requester rejects (`is_resolved=false`) -> `REOPENED` -> retains all prior context/PRDs/investigations and re-routes to `AGT-BUG` or `AGT-PM`.
