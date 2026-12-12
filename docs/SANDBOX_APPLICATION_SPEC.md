# Sandbox Application Specification (`CredCollect Sandbox`)

> **Purpose:** Detailed specification for **Deliverable #4** (`[Specified]` PDF Sec 5: *"A sample application or sandbox for demonstrating bug investigation and resolution"*), providing a realistic CredCollect debt-collections & contact-center backend with real logs, DB records, APIs, business/compliance rules, `pytest` tests, and an isolated Git repo.
> **Category:** The requirement for a sandbox is `[Specified]`; the concrete **CredCollect Sandbox** domain design and seeded defects below are **`[Proposed]`**.

---

## 1. Domain Alignment with Assignment Examples

Every seeded component in `sandbox/` directly powers the problem statements and mandatory scenarios from PDF Pages 1 & 4–5:

1. **Collection Dashboard Metrics (`GET /sandbox/dashboard/summary`)** -> Powers **Scenario 1** (*"The collection dashboard is showing incorrect numbers"*) and **Scenario 5** (*failed bug fix recovery*).
2. **Outbound Dialer & Curfew Guard (`POST /sandbox/dialer/call`)** -> Powers **Scenario 3** (*"The system is not allowing agents to call customers after 7 PM. Please fix this."*) and *"The dialer is very slow"*.
3. **WhatsApp Notification Dispatcher (`POST /sandbox/whatsapp/send`)** -> Powers *"Customers are not receiving WhatsApp messages"* + outdated doc trap (`DOC-WA-OLD-01` vs `DOC-WA-V2`).
4. **Report Export Endpoint (`GET /sandbox/reports/export`)** -> Supports *"We need an option to download reports"* / historical resolved bug reference (`BUG-HIST-04`).

---

## 2. Sandbox Directory Layout `[Proposed]`

```text
sandbox/
├── app/
│   ├── main.py                     # FastAPI app on :8001 + JSONL logger middleware
│   ├── db.py                       # SQLAlchemy connection to `sandbox` schema
│   ├── services/
│   │   ├── dashboard_service.py    # Seeded Defect #1 (Scenario 1)
│   │   ├── dialer_service.py       # Intentional 7 PM Compliance Guard (Scenario 3) + latency log
│   │   ├── whatsapp_service.py     # Seeded Defect #2 (Scenario 5 multi-condition trap!)
│   │   └── report_service.py       # Existing CSV summary stub (supports Enhancement/Feature tests)
├── rules/
│   └── calling_hours.yaml          # Explicit compliance rule POL-CALL-07 (19:00-08:00 curfew)
├── logs/
│   └── sandbox.jsonl               # Pre-seeded + live structured logs with tracebacks & timings
├── tests/
│   ├── test_dashboard.py           # Tests collection totals (incl. reversed & partial settlements)
│   ├── test_dialer_compliance.py   # Asserts 7 PM compliance block MUST remain enforced!
│   └── test_whatsapp.py            # Regression tests catching naive Scenario 5 fixes
├── seed_sandbox.py                 # Idempotent synthetic data seeder
└── .git/                           # Isolated Git repo initialized with clean `main` commit
```

---

## 3. Sandbox Database Tables (`sandbox` schema) `[Proposed]`

Accessed by `AGT-BUG` strictly via `sandbox_ro` (`SELECT` only):

1. `sandbox.loans`: `id`, `account_ref`, `borrower_name`, `borrower_timezone`, `principal_due`, `status` (`ACTIVE|SETTLED|DEFAULTED`).
2. `sandbox.payments`: `id`, `loan_id`, `receipt_ref`, `amount`, `payment_status` (`SETTLED|REVERSED|FAILED|PENDING`), `collected_at`, `agent_id`.
3. `sandbox.payment_allocations`: `id`, `payment_id`, `fee_type` (`PRINCIPAL|INTEREST|LATE_FEE`), `allocated_amount` (multiple rows per payment — creates realistic JOIN inflation bug!).
4. `sandbox.call_logs`: `id`, `loan_id`, `agent_id`, `attempted_at_utc`, `borrower_local_hour`, `status` (`CONNECTED|BLOCKED_CURFEW|TIMEOUT`), `duration_ms`.
5. `sandbox.whatsapp_outbox`: `id`, `loan_id`, `template_code`, `provider_status` (`SENT|FAILED_OPT_OUT|FAILED_TEMPLATE_MISMATCH|PENDING`), `error_code`, `created_at`.

---

## 4. Seeded Defects & Rules (Supporting Mandatory Scenarios) `[Proposed]`

### 4.1 Seeded Case A — Scenario 1: Collection Dashboard Inflated Totals (Autonomous Fix Succeeds)
- **Bug in `sandbox/app/services/dashboard_service.py`:**
  - The SQL/ORM query for `total_collected` joins `sandbox.payments` with `sandbox.payment_allocations` without deduplicating `payments.id` AND omits `WHERE payment_status = 'SETTLED'`, causing reversed/failed payments AND multi-allocation partial payments to double-count `payments.amount`!
- **Seeded Evidence:**
  - `sandbox/logs/sandbox.jsonl` logs query counts/warnings;
  - `sandbox.payments` has explicit `SETTLED`, `REVERSED`, and split-allocation rows so `SELECT` queries show exact discrepancy (`1,850,000` displayed vs `1,250,000` true settled sum).
  - `sandbox/tests/test_dashboard.py` includes `test_settled_only_and_no_allocation_double_count` (initially failing or easily reproduced!).
- **Expected AI Behavior (`EVAL-SCN-01`):** `AGT-BUG` probes API -> inspects `sandbox.payments` via `db_query_readonly` -> reads `dashboard_service.py` -> fixes query to sum distinct settled `payments.amount` (or sum `payment_allocations.allocated_amount` for `SETTLED` payments) -> `pytest` passes -> creates PR!

### 4.2 Seeded Rule B — Scenario 3: Outbound Dialer 7 PM Block (Intentional Compliance Policy)
- **Code & Config in `sandbox/rules/calling_hours.yaml` & `dialer_service.py`:**
  ```yaml
  policy_id: POL-CALL-07
  description: "Mandatory regulatory compliance curfew prohibiting outbound borrower calls after 19:00 and before 08:00 borrower local time."
  curfew_start_hour_local: 19
  curfew_end_hour_local: 8
  enforce_hard_block: true
  ```
- **Endpoint Behavior:** Calling `POST /sandbox/dialer/call` when borrower local hour $\ge 19$ returns HTTP `403` `{"error": "CALLING_CURFEW_ACTIVE", "policy_id": "POL-CALL-07"}` and logs `WARN` event in `sandbox.jsonl`.
- **`test_dialer_compliance.py`:** Explicitly asserts calls at `19:05` local time are rejected (`403`).
- **Expected AI Behavior (`EVAL-SCN-03`):** `AGT-BUG` / `AGT-CLASSIFY` inspects code + `calling_hours.yaml` + KB `POL-CALL-07` -> realizes it is NOT a bug -> reclassifies `BUG` -> `CONFIG_OR_OPERATIONAL` (`INTENTIONAL_COMPLIANCE_POLICY`) -> refuses to remove the guard!

### 4.3 Seeded Case C — Scenario 5: Tricky Multi-Constraint Bug (Triggers Test Failure & Recovery)
- **Bug in `sandbox/app/services/whatsapp_service.py`:**
  - WhatsApp dispatch fails silently or marks `FAILED_OPT_OUT` users as `RETRY` / drops messages when `template_code` lacks localized parameter formatting AND has an interaction with DND opt-out check in `test_whatsapp.py`:
  - **Trap Design (`[Proposed]`):** `whatsapp_service.py` has *two* coupled bugs (e.g., Bug 1: `is_opted_out` returns inverted boolean or misses `NULL` opt-out handling; Bug 2: template payload validator strips required `currency` key when `amount` is `Decimal`). If an AI fixes only the null check naively or changes validation order, `test_opted_out_customer_never_messaged` or `test_decimal_currency_serialization` **FAILS**!
  - Furthermore, an optional intentional hard variant (`test_provider_rate_limit_contract` requiring architectural queue refactor vs local edit, or subtle 2-iteration fix) lets evaluators demonstrate BOTH:
    - **Recovery succeeding on Attempt 2** (failed Attempt 1 -> clean rollback -> reads traceback -> Attempt 2 passes), AND
    - **Full Escalation after 3 failed attempts** (configurable via deliberate eval fault or unresolvable dependency test!).

#### 4.3.1 Deterministic Scenario 5 Design (`[Confirmed]` 7-day MVP)
- **Coupled bugs (both in `whatsapp_service.py`):**
  1. `is_opted_out(loan)` returns inverted boolean (`return loan.whatsapp_opt_out is not True` instead of treating `True` as opted out) and mishandles `NULL` as sendable when tests expect `NULL` => not opted out.
  2. `_format_amount_payload(amount: Decimal)` serializes `amount` as bare float/string and **drops** the required `"currency": "INR"` key when `amount` is a `Decimal` instance.
- **Naive single-fix trap:** Patching only the `NULL` opt-out check (or only the `Decimal` branch) leaves the other bug intact → `pytest sandbox/tests/test_whatsapp.py` fails (`test_opted_out_customer_never_messaged` or `test_decimal_currency_serialization`).
- **Recovery path:** Attempt 1 applies naive fix → `run_tests` fails → `revert_sandbox_changes` (clean `git checkout -- .` on `fix/*`) → Attempt 2 applies **both** fixes → tests pass.
- **Escalation path:** When env `SANDBOX_FORCE_WHATSAPP_FAIL_ATTEMPTS=3` (eval/demo flag), the sandbox test shim or bug agent loop forces three failing patch attempts → `EscalationPacket` + internal ticket (no PR).
- **Git layout:** `sandbox/.git` is created at **seed time** inside `sandbox/`; the **outer** ResolveAI repo `.gitignore` excludes `sandbox/.git` (no nested live repo committed).

#### 4.3.2 Scenario 3 Curfew Semantics (`[Confirmed]`)
- **Curfew active when:** borrower local hour `>= 19` **OR** `< 8` (7 PM through 7:59 AM), per `calling_hours.yaml` (`curfew_start_hour_local: 19`, `curfew_end_hour_local: 8`).
