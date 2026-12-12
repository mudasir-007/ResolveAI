import pytest
from decimal import Decimal

from app.services.dashboard_service import total_collected_buggy, total_collected_correct


@pytest.mark.asyncio
async def test_settled_only_and_no_allocation_double_count(session):
    buggy = await total_collected_buggy(session)
    correct = await total_collected_correct(session)
    assert buggy == Decimal("1850000.00")  # seeded defect
    assert correct == Decimal("1250000.00")