import asyncio
import os
import uuid
from decimal import Decimal

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.db import Base
from app.models import Loan, Payment, PaymentAllocation

DATABASE_URL = os.getenv(
    "TEST_DATABASE_URL",
    os.getenv("DATABASE_URL", "postgresql+asyncpg://resolveai_app:devpass@localhost:15432/resolveai"),
)


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest_asyncio.fixture
async def session():
    engine = create_async_engine(DATABASE_URL, pool_pre_ping=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with maker() as s:
        loan = Loan(
            id=uuid.uuid4(),
            account_ref="T-LOAN",
            borrower_name="Test",
            principal_due=Decimal("1"),
        )
        s.add(loan)
        await s.flush()
        p1 = Payment(
            id=uuid.uuid4(),
            loan_id=loan.id,
            receipt_ref="R1",
            amount=Decimal("1000000"),
            payment_status="SETTLED",
            collected_at=__import__("datetime").datetime.now(__import__("datetime").timezone.utc),
            agent_id="A",
        )
        p2 = Payment(
            id=uuid.uuid4(),
            loan_id=loan.id,
            receipt_ref="R2",
            amount=Decimal("250000"),
            payment_status="SETTLED",
            collected_at=__import__("datetime").datetime.now(__import__("datetime").timezone.utc),
            agent_id="A",
        )
        p3 = Payment(
            id=uuid.uuid4(),
            loan_id=loan.id,
            receipt_ref="R3",
            amount=Decimal("600000"),
            payment_status="REVERSED",
            collected_at=__import__("datetime").datetime.now(__import__("datetime").timezone.utc),
            agent_id="A",
        )
        s.add_all([p1, p2, p3])
        await s.flush()
        for pay in (p1, p2, p3):
            s.add(
                PaymentAllocation(
                    payment_id=pay.id, fee_type="PRINCIPAL", allocated_amount=pay.amount
                )
            )
        await s.commit()
        yield s
    await engine.dispose()