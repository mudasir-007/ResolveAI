# Requirements Implementation Status (2026-12-13)

> Authoritative **code reality** snapshot. The main [REQUIREMENTS.md](REQUIREMENTS.md) traceability table still uses row-level `Not Started` from Phase 0; use **this file** for grading.

## Legend

| Status | Meaning |
|---|---|
| **Done** | Implemented and covered by automated test or measured eval |
| **Partial** | Core path exists; acceptance criteria not fully met |
| **Stub** | Endpoint/model only |
| **Not** | Missing |

## Mandatory scenarios (PDF Sec 4)

| ID | Status | Evidence |
|---|---|---|
| FR-SCN-01 | **Partial** | Sandbox bug + `BugAgent` via `tool_runtime`; eval proves seeded pytest fails; API E2E needs Docker |
| FR-SCN-02 | **Partial** | PM discovery challenge + richer PRD; eval needs `--live-api` |
| FR-SCN-03 | **Partial** | Reclassify + KB cite POL-CALL-07; dialer eval **pass** |
| FR-SCN-04 | **Partial** | `prd_conflicts` + messages + resolve API; eval needs live API |
| FR-SCN-05 | **Partial** | Tool-based rollback/retry; eval proves seeded tests **fail** |

## Deliverables (PDF Sec 5)

| ID | Status |
|---|---|
| FR-DEL-01 Deployable app | Partial — Compose present; **not verified** on build host |
| FR-DEL-02 Git history | Done |
| FR-DEL-03 Docs + ADRs | Done |
| FR-DEL-04 Sandbox | Partial — seeded defects + tests |
| FR-DEL-05 Eval + results | Partial — **measured 3/5** static (`evals/last_report.json` pass_rate 0.6) |
| FR-DEL-06 Setup README | Done |
| FR-DEL-07 Demo video | Not |
| FR-DEL-08 Limitations | Done |

## Pillars (summary)

| Pillar | Status |
|---|---|
| A Intake | Partial (intake agent + memory manager; no full PRM templates) |
| B Classify | Partial (classify + reclassify API; no duplicate detection) |
| C Bug resolve | Partial (**tool_runtime**, git/pytest, approvals; not full log/SQL tools in loop) |
| D PRD/PM | Partial (versions, conflicts, resolve; thin approval PRD gate) |
| E Ownership | Partial (`validate-resolution`, follow-up cycle stub) |
| F Knowledge | Partial (seed + search + feedback→knowledge agent; no RRF/pgvector search) |

## API specification coverage

All endpoints in [API_SPECIFICATIONS.md](API_SPECIFICATIONS.md) matrix are now **implemented at stub or functional level** except minor polish (`PATCH /knowledge/{id}/status`, investigations retry, prd version by number — add if needed).

## Tests run (latest)

```text
PYTHONPATH=backend pytest backend/tests/unit -q  → 5 passed
python3 evals/run_evals.py                      → 3/5 passed (0.6 pass_rate)
```