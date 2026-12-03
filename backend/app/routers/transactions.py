from datetime import datetime, time, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import String, cast, or_, select
from sqlalchemy.orm import Session, selectinload

from app.auth import ApiError, enforce_permission, require_permission
from app.db import get_db
from app.models import Transaction, TransactionEvent, User
from app.schemas import RootCauseOut, TransactionEventOut, TransactionOut

router = APIRouter(prefix="/transactions", tags=["transactions"])

VALID_STATUSES = frozenset({"success", "failed", "pending", "refunded"})


def _parse_iso_bound(raw: str, is_end: bool = False) -> datetime:
    """Parse an ISO date (YYYY-MM-DD) or datetime string into UTC."""
    text = raw.strip()
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"Invalid date format '{raw}'. Expected ISO date or datetime.",
        ) from exc

    # Extend date-only upper bounds through the end of that day.
    if is_end and len(text) == 10:
        dt = datetime.combine(dt.date(), time.max)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _get_transaction_or_404(
    db: Session, transaction_id: int, with_events: bool = False
) -> Transaction:
    """Fetch a transaction by ID or raise 404 NOT_FOUND."""
    stmt = select(Transaction).where(Transaction.id == transaction_id)
    if with_events:
        stmt = stmt.options(selectinload(Transaction.events))
    tx = db.scalar(stmt)
    if tx is None:
        raise ApiError(404, "NOT_FOUND", f"Transaction {transaction_id} not found.")
    return tx


def _analyze_root_cause(tx: Transaction) -> RootCauseOut:
    """Derive root cause, evidence, and resolution from chronological transaction events."""
    events = sorted(tx.events, key=lambda e: (e.timestamp, e.id))
    evidence = [f"[{ev.type}] {ev.message}" for ev in events]

    if tx.status != "failed":
        return RootCauseOut(
            cause=f"Transaction is in '{tx.status}' state with no failure recorded.",
            evidence=evidence or [f"Transaction status is '{tx.status}'."],
            suggested_resolution="No failure remediation required.",
        )

    event_types = {ev.type for ev in events}
    combined_text = " ".join(ev.message.lower() for ev in events)

    if "gateway_timeout" in event_types or "retry_exhausted" in event_types or "504" in combined_text:
        return RootCauseOut(
            cause="Upstream payment gateway timed out and automatic retry attempts were exhausted.",
            evidence=evidence,
            suggested_resolution=(
                "Check upstream processor latency/status, fail over to a secondary gateway "
                "region if degraded, and safely retry using an idempotency key."
            ),
        )

    if "fraud_check_flagged" in event_types or "payment_blocked" in event_types or tx.failure_code == "FRAUD_SUSPECTED":
        return RootCauseOut(
            cause="Risk engine blocked the charge due to suspected fraud signals (velocity or IP/BIN mismatch).",
            evidence=evidence,
            suggested_resolution=(
                "Verify customer identity via step-up authentication or manual review before "
                "whitelisting or retrying the payment."
            ),
        )

    if "expired" in combined_text or "code 54" in combined_text or tx.failure_code == "CARD_EXPIRED":
        return RootCauseOut(
            cause="Issuing bank declined the transaction because the payment card is expired.",
            evidence=evidence,
            suggested_resolution="Prompt the customer to update their stored card expiry date or use another card.",
        )

    if "insufficient" in combined_text or "code 51" in combined_text or tx.failure_code == "INSUFFICIENT_FUNDS":
        return RootCauseOut(
            cause="Issuing bank declined the charge due to insufficient funds on the customer's card.",
            evidence=evidence,
            suggested_resolution="Notify the customer and request an alternative payment method or retry after funding.",
        )

    return RootCauseOut(
        cause=f"Payment failed with code '{tx.failure_code or 'UNKNOWN'}' during gateway processing.",
        evidence=evidence or [f"Transaction marked failed ({tx.failure_code or 'UNKNOWN'})."],
        suggested_resolution="Inspect gateway logs for this transaction ID and confirm cardholder details.",
    )


@router.get("", response_model=list[TransactionOut])
def list_transactions(
    status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    min_amount: Optional[float] = None,
    max_amount: Optional[float] = None,
    merchant: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_permission("view_transactions")),
    db: Session = Depends(get_db),
) -> list[Transaction]:
    """List transactions with optional filters; advanced/failed filters require filter_advanced."""
    uses_advanced = (
        status == "failed"
        or min_amount is not None
        or max_amount is not None
        or date_from is not None
        or date_to is not None
    )
    if uses_advanced:
        enforce_permission(current_user, "filter_advanced")

    if status is not None and status not in VALID_STATUSES:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"Invalid status '{status}'. Allowed: {', '.join(sorted(VALID_STATUSES))}.",
        )

    if min_amount is not None and max_amount is not None and min_amount > max_amount:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "min_amount cannot be greater than max_amount.",
        )

    start_dt = _parse_iso_bound(date_from, is_end=False) if date_from else None
    end_dt = _parse_iso_bound(date_to, is_end=True) if date_to else None
    if start_dt and end_dt and start_dt > end_dt:
        raise ApiError(422, "VALIDATION_ERROR", "date_from cannot be after date_to.")

    stmt = select(Transaction)
    if status is not None:
        stmt = stmt.where(Transaction.status == status)
    if start_dt is not None:
        stmt = stmt.where(Transaction.created_at >= start_dt)
    if end_dt is not None:
        stmt = stmt.where(Transaction.created_at <= end_dt)
    if min_amount is not None:
        stmt = stmt.where(Transaction.amount >= min_amount)
    if max_amount is not None:
        stmt = stmt.where(Transaction.amount <= max_amount)
    if merchant:
        stmt = stmt.where(Transaction.merchant.ilike(f"%{merchant.strip()}%"))
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Transaction.customer.ilike(pattern),
                Transaction.merchant.ilike(pattern),
                Transaction.failure_code.ilike(pattern),
                Transaction.status.ilike(pattern),
                cast(Transaction.id, String).ilike(pattern),
            )
        )

    stmt = stmt.order_by(Transaction.created_at.desc(), Transaction.id.desc()).limit(limit)
    return list(db.scalars(stmt).all())


@router.get("/{transaction_id}", response_model=TransactionOut)
def get_transaction(
    transaction_id: int,
    _current_user: User = Depends(require_permission("view_transactions")),
    db: Session = Depends(get_db),
) -> Transaction:
    """Fetch a single transaction by ID."""
    return _get_transaction_or_404(db, transaction_id)


@router.get("/{transaction_id}/events", response_model=list[TransactionEventOut])
def get_transaction_events(
    transaction_id: int,
    _current_user: User = Depends(require_permission("view_failure_details")),
    db: Session = Depends(get_db),
) -> list[TransactionEvent]:
    """Fetch chronological lifecycle events for a transaction."""
    tx = _get_transaction_or_404(db, transaction_id, with_events=True)
    return list(tx.events)


@router.get("/{transaction_id}/root-cause", response_model=RootCauseOut)
def get_transaction_root_cause(
    transaction_id: int,
    _current_user: User = Depends(require_permission("view_failure_details")),
    db: Session = Depends(get_db),
) -> RootCauseOut:
    """Analyze transaction events to identify failure root cause and remediation."""
    tx = _get_transaction_or_404(db, transaction_id, with_events=True)
    return _analyze_root_cause(tx)


@router.post("/{transaction_id}/refund", response_model=TransactionOut)
def refund_transaction(
    transaction_id: int,
    current_user: User = Depends(require_permission("refund_transaction")),
    db: Session = Depends(get_db),
) -> Transaction:
    """Refund a successful transaction; returns 422 for any other status."""
    tx = _get_transaction_or_404(db, transaction_id)
    if tx.status != "success":
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"Cannot refund transaction in '{tx.status}' status; only 'success' transactions can be refunded.",
        )

    tx.status = "refunded"
    db.add(
        TransactionEvent(
            transaction_id=tx.id,
            type="refund_initiated",
            message=f"Refund issued by {current_user.email}",
            timestamp=datetime.now(timezone.utc),
        )
    )
    db.commit()
    db.refresh(tx)
    return tx
