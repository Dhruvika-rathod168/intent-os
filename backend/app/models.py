from datetime import datetime, timezone
from typing import Any, Literal

from sqlalchemy import CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

UserRole = Literal["viewer", "analyst", "admin"]
TransactionStatus = Literal["success", "failed", "pending", "refunded"]


class User(Base):
    """Application user with role-based permissions."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('viewer', 'analyst', 'admin')", name="ck_users_role"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default="viewer")

    reports: Mapped[list["Report"]] = relationship(back_populates="creator")


class Product(Base):
    """Product catalog item sold through merchant transactions."""

    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    category: Mapped[str] = mapped_column(String(80), index=True, nullable=False)
    price: Mapped[float] = mapped_column(Float, nullable=False)
    rating: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    stock: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    features: Mapped[list[str] | dict[str, Any]] = mapped_column(JSON, nullable=False, default=list)

    transactions: Mapped[list["Transaction"]] = relationship(back_populates="product")


class Transaction(Base):
    """Payment transaction record linked to a product and lifecycle events."""

    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('success', 'failed', 'pending', 'refunded')",
            name="ck_transactions_status",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    customer: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    merchant: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, default="USD")
    status: Mapped[str] = mapped_column(String(20), index=True, nullable=False)
    failure_code: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True, nullable=False)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True, nullable=False)

    product: Mapped["Product"] = relationship(back_populates="transactions")
    events: Mapped[list["TransactionEvent"]] = relationship(
        back_populates="transaction",
        cascade="all, delete-orphan",
        order_by="TransactionEvent.timestamp",
    )


class TransactionEvent(Base):
    """Chronological event emitted during a payment transaction lifecycle."""

    __tablename__ = "transaction_events"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    transaction_id: Mapped[int] = mapped_column(
        ForeignKey("transactions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    type: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True, nullable=False)

    transaction: Mapped["Transaction"] = relationship(back_populates="events")


class Report(Base):
    """Generated analytics report stored with structured JSON summary data."""

    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    period: Mapped[str] = mapped_column(String(50), nullable=False)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)

    creator: Mapped["User"] = relationship(back_populates="reports")


class AuditLog(Base):
    """Append-only record of a workflow step or workflow summary."""

    __tablename__ = "audit_logs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('success', 'failed', 'skipped', 'denied', 'cancelled')",
            name="ck_audit_logs_status",
        ),
        CheckConstraint(
            "verification_result IN ('passed', 'failed', 'not_run')",
            name="ck_audit_logs_verification_result",
        ),
        CheckConstraint(
            "recovery_decision IS NULL OR recovery_decision IN "
            "('retry', 'replan', 'skip', 'ask', 'abort')",
            name="ck_audit_logs_recovery_decision",
        ),
        CheckConstraint(
            "row_type IN ('step', 'workflow_summary')",
            name="ck_audit_logs_row_type",
        ),
        Index("ix_audit_logs_workflow_timestamp", "workflow_id", "timestamp"),
        Index("ix_audit_logs_user_timestamp", "user_id", "timestamp"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    workflow_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True, nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    utterance: Mapped[str] = mapped_column(Text, nullable=False)
    step_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    action: Mapped[str | None] = mapped_column(String(100), index=True, nullable=True)
    params: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), index=True, nullable=False)
    permission_result: Mapped[dict[str, str] | None] = mapped_column(JSON, nullable=True)
    verification_result: Mapped[str] = mapped_column(String(20), nullable=False)
    recovery_decision: Mapped[str | None] = mapped_column(String(20), nullable=True)
    error: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    row_type: Mapped[str] = mapped_column(String(20), nullable=False, default="step")
    workflow_outcome: Mapped[str | None] = mapped_column(String(20), nullable=True)
    total_steps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        index=True,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
