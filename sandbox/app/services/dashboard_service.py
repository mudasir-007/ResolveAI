"""Scenario 1: seeded defect — JOIN inflation + missing SETTLED filter."""

from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Payment, PaymentAllocation


async def total_collected_buggy(session: AsyncSession) -> Decimal:
    # BUG: join allocations duplicates payment rows; no SETTLED filter
    stmt = (
        select(func.coalesce(func.sum(Payment.amount), 0))
        .select_from(Payment)
        .join(PaymentAllocation, PaymentAllocation.payment_id == Payment.id)
    )
    result = await session.scalar(stmt)
    return Decimal(result or 0)


async def total_collected_correct(session: AsyncSession) -> Decimal:
    stmt = select(func.coalesce(func.sum(Payment.amount), 0)).where(
        Payment.payment_status == "SETTLED"
    )
    result = await session.scalar(stmt)
    return Decimal(result or 0)


async def dashboard_summary(session: AsyncSession) -> dict:
    total = await total_collected_buggy(session)
    return {
        "total_collected": str(total),
        "currency": "INR",
        "metric": "total_collected_settled",
    }