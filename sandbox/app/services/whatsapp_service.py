"""Scenario 5: coupled opt-out + Decimal/currency bugs."""

import json
import os
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Loan, WhatsAppOutbox

FORCE_FAIL = int(os.getenv("SANDBOX_FORCE_WHATSAPP_FAIL_ATTEMPTS", "0"))


def is_opted_out(loan: Loan) -> bool:
    # BUG 1: inverted logic — treats non-True as opted out incorrectly
    return loan.whatsapp_opt_out is not True


def _format_amount_payload(amount: Decimal) -> dict[str, Any]:
    # BUG 2: drops currency key for Decimal amounts
    if isinstance(amount, Decimal):
        return {"amount": float(amount)}
    return {"amount": amount, "currency": "INR"}


def build_template_payload(template_code: str, amount: Decimal) -> dict[str, Any]:
    payload = {"template_code": template_code, **_format_amount_payload(amount)}
    return payload


async def send_whatsapp(
    session: AsyncSession,
    *,
    loan_id,
    template_code: str,
    amount: Decimal,
) -> dict:
    if FORCE_FAIL >= 3:
        raise RuntimeError("forced_failure_for_escalation_demo")

    loan = await session.scalar(select(Loan).where(Loan.id == loan_id))
    if loan is None:
        return {"ok": False, "error": "LOAN_NOT_FOUND"}

    if is_opted_out(loan):
        row = WhatsAppOutbox(
            loan_id=loan_id,
            template_code=template_code,
            provider_status="FAILED_OPT_OUT",
            error_code="OPT_OUT",
            payload_json=None,
        )
        session.add(row)
        await session.commit()
        return {"ok": False, "provider_status": "FAILED_OPT_OUT"}

    payload = build_template_payload(template_code, amount)
    row = WhatsAppOutbox(
        loan_id=loan_id,
        template_code=template_code,
        provider_status="SENT",
        payload_json=json.dumps(payload),
    )
    session.add(row)
    await session.commit()
    return {"ok": True, "provider_status": "SENT", "payload": payload}