from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class Loan(Base):
    __tablename__ = "loans"
    __table_args__ = {"schema": "sandbox"}

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_ref: Mapped[str] = mapped_column(String(32), unique=True)
    borrower_name: Mapped[str] = mapped_column(String(120))
    borrower_timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")
    principal_due: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    status: Mapped[str] = mapped_column(String(16), default="ACTIVE")
    whatsapp_opt_out: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = {"schema": "sandbox"}

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("sandbox.loans.id"))
    receipt_ref: Mapped[str] = mapped_column(String(32))
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    payment_status: Mapped[str] = mapped_column(String(16))
    collected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    agent_id: Mapped[str] = mapped_column(String(32))
    loan: Mapped[Loan] = relationship(backref="payments")


class PaymentAllocation(Base):
    __tablename__ = "payment_allocations"
    __table_args__ = {"schema": "sandbox"}

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    payment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("sandbox.payments.id"))
    fee_type: Mapped[str] = mapped_column(String(16))
    allocated_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))


class CallLog(Base):
    __tablename__ = "call_logs"
    __table_args__ = {"schema": "sandbox"}

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    agent_id: Mapped[str] = mapped_column(String(32))
    attempted_at_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    borrower_local_hour: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(32))
    duration_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)


class WhatsAppOutbox(Base):
    __tablename__ = "whatsapp_outbox"
    __table_args__ = {"schema": "sandbox"}

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    loan_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("sandbox.loans.id"))
    template_code: Mapped[str] = mapped_column(String(64))
    provider_status: Mapped[str] = mapped_column(String(32))
    error_code: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    payload_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)