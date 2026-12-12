import uuid
from decimal import Decimal

import pytest

from app.models import Loan
from app.services import whatsapp_service


def test_opted_out_customer_never_messaged():
    loan = Loan(whatsapp_opt_out=True)
    assert whatsapp_service.is_opted_out(loan) is True


def test_null_opt_out_is_not_opted_out():
    loan = Loan(whatsapp_opt_out=None)
    assert whatsapp_service.is_opted_out(loan) is False


def test_decimal_currency_serialization():
    payload = whatsapp_service.build_template_payload("T1", Decimal("99.50"))
    assert payload.get("currency") == "INR"
    assert "amount" in payload


@pytest.mark.asyncio
async def test_send_respects_opt_out(session):
    loan = Loan(
        id=uuid.uuid4(),
        account_ref="X",
        borrower_name="Y",
        principal_due=Decimal("1"),
        whatsapp_opt_out=True,
    )
    session.add(loan)
    await session.commit()
    result = await whatsapp_service.send_whatsapp(
        session, loan_id=loan.id, template_code="T", amount=Decimal("10")
    )
    assert result["ok"] is False