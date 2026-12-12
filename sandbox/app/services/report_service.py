from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Payment


async def export_csv_summary(session: AsyncSession) -> str:
    rows = (await session.scalars(select(Payment).limit(100))).all()
    lines = ["receipt_ref,amount,status"]
    for p in rows:
        lines.append(f"{p.receipt_ref},{p.amount},{p.payment_status}")
    return "\n".join(lines)