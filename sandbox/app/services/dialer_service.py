"""Scenario 3: intentional POL-CALL-07 curfew block."""

from pathlib import Path

import yaml

RULES_PATH = Path(__file__).resolve().parents[2] / "rules" / "calling_hours.yaml"


def _load_rules() -> dict:
    with RULES_PATH.open(encoding="utf-8") as f:
        return yaml.safe_load(f)


def is_curfew_active(borrower_local_hour: int) -> bool:
    rules = _load_rules()
    start = int(rules["curfew_start_hour_local"])
    end = int(rules["curfew_end_hour_local"])
    # Active when hour >= 19 OR hour < 8
    return borrower_local_hour >= start or borrower_local_hour < end


async def attempt_call(agent_id: str, loan_id: str, borrower_local_hour: int) -> dict:
    if is_curfew_active(borrower_local_hour):
        return {
            "ok": False,
            "http_status": 403,
            "error": "CALLING_CURFEW_ACTIVE",
            "policy_id": _load_rules().get("policy_id", "POL-CALL-07"),
        }
    return {
        "ok": True,
        "http_status": 200,
        "status": "CONNECTED",
        "agent_id": agent_id,
        "loan_id": loan_id,
        "duration_ms": 1200,
    }