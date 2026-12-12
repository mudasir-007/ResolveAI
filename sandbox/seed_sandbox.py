"""Idempotent sandbox schema seed + optional local git init."""

import asyncio
import subprocess
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select

from app.db import Base, SessionLocal, engine, ensure_sandbox_schema
from app.models import Loan, Payment, PaymentAllocation

REPO_ROOT = Path(__file__).resolve().parent


async def seed() -> None:
    async with engine.begin() as conn:
        await ensure_sandbox_schema(conn)
        await conn.run_sync(Base.metadata.create_all)

    async with SessionLocal() as session:
        existing = await session.scalar(select(Loan).limit(1))
        if existing:
            print("sandbox seed: already populated")
            return

        loan = Loan(
            id=uuid.UUID("11111111-1111-1111-1111-111111111101"),
            account_ref="LN-1001",
            borrower_name="Ravi Kumar",
            principal_due=Decimal("50000"),
            status="ACTIVE",
            whatsapp_opt_out=None,
        )
        loan_opt = Loan(
            id=uuid.UUID("11111111-1111-1111-1111-111111111102"),
            account_ref="LN-1002",
            borrower_name="Opted Out User",
            principal_due=Decimal("12000"),
            status="ACTIVE",
            whatsapp_opt_out=True,
        )
        session.add_all([loan, loan_opt])
        await session.flush()

        # Settled payments sum = 1,250,000 but buggy dashboard shows 1,850,000
        p1 = Payment(
            id=uuid.uuid4(),
            loan_id=loan.id,
            receipt_ref="RCPT-1",
            amount=Decimal("1000000"),
            payment_status="SETTLED",
            collected_at=datetime.now(timezone.utc),
            agent_id="A1",
        )
        p2 = Payment(
            id=uuid.uuid4(),
            loan_id=loan.id,
            receipt_ref="RCPT-2",
            amount=Decimal("250000"),
            payment_status="SETTLED",
            collected_at=datetime.now(timezone.utc),
            agent_id="A1",
        )
        p3 = Payment(
            id=uuid.uuid4(),
            loan_id=loan.id,
            receipt_ref="RCPT-3",
            amount=Decimal("600000"),
            payment_status="REVERSED",
            collected_at=datetime.now(timezone.utc),
            agent_id="A1",
        )
        session.add_all([p1, p2, p3])
        await session.flush()
        for pay in (p1, p2, p3):
            session.add(
                PaymentAllocation(
                    payment_id=pay.id,
                    fee_type="PRINCIPAL",
                    allocated_amount=pay.amount * Decimal("0.8"),
                )
            )
            session.add(
                PaymentAllocation(
                    payment_id=pay.id,
                    fee_type="INTEREST",
                    allocated_amount=pay.amount * Decimal("0.2"),
                )
            )
        await session.commit()
        print("sandbox seed: done")


def init_git() -> None:
    git_dir = REPO_ROOT / ".git"
    if git_dir.exists():
        return
    subprocess.run(["git", "init"], cwd=REPO_ROOT, check=True)
    subprocess.run(["git", "add", "-A"], cwd=REPO_ROOT, check=True)
    subprocess.run(["git", "commit", "-m", "Initial CredCollect sandbox"], cwd=REPO_ROOT, check=True)
    print("sandbox git: initialized")


if __name__ == "__main__":
    asyncio.run(seed())
    init_git()