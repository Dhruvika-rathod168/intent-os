from collections import Counter
import csv
from datetime import datetime, timedelta, timezone
import io
import json
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import ApiError, require_permission
from app.db import get_db
from app.models import Report, Transaction, User
from app.schemas import ReportGenerateRequest, ReportOut

router = APIRouter(prefix="/reports", tags=["reports"])

PERIOD_DAYS: dict[str, int] = {
    "last_7_days": 7,
    "7d": 7,
    "last_30_days": 30,
    "30d": 30,
    "last_60_days": 60,
    "60d": 60,
}

VALID_REPORT_TYPES = frozenset({"summary", "failures", "merchants"})


@router.get("", response_model=list[ReportOut])
def list_reports(
    _current_user: User = Depends(require_permission("view_reports")),
    db: Session = Depends(get_db),
) -> list[Report]:
    """List saved analytics reports ordered newest first."""
    stmt = select(Report).order_by(Report.created_at.desc(), Report.id.desc())
    return list(db.scalars(stmt).all())


@router.post("/generate", response_model=ReportOut, status_code=201)
def generate_report(
    payload: ReportGenerateRequest,
    current_user: User = Depends(require_permission("create_report")),
    db: Session = Depends(get_db),
) -> Report:
    """Generate and persist a payments report for the requested period and type."""
    days = PERIOD_DAYS.get(payload.period)
    if days is None:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"Unsupported period '{payload.period}'. Allowed: {', '.join(sorted(PERIOD_DAYS))}.",
        )
    if payload.type not in VALID_REPORT_TYPES:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"Unsupported report type '{payload.type}'. Allowed: {', '.join(sorted(VALID_REPORT_TYPES))}.",
        )

    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)
    txs = list(db.scalars(select(Transaction).where(Transaction.created_at >= cutoff)).all())

    status_counts = Counter(tx.status for tx in txs)
    data: dict[str, Any] = {
        "type": payload.type,
        "total_transactions": len(txs),
        "status_breakdown": dict(status_counts),
    }

    if payload.type == "failures":
        failure_counts = Counter(tx.failure_code or "UNKNOWN" for tx in txs if tx.status == "failed")
        data["failure_codes"] = dict(failure_counts)
    elif payload.type == "merchants":
        merchant_totals: dict[str, float] = {}
        for tx in txs:
            merchant_totals[tx.merchant] = round(merchant_totals.get(tx.merchant, 0.0) + tx.amount, 2)
        data["merchant_volume"] = merchant_totals
    else:
        settled = round(sum(tx.amount for tx in txs if tx.status == "success"), 2)
        data["settled_volume"] = settled

    report = Report(
        name=f"{payload.type.title()} Report ({payload.period})",
        period=payload.period,
        created_by=current_user.id,
        created_at=now,
        data=data,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return report


@router.get("/{report_id}/export")
def export_report_csv(
    report_id: int,
    _current_user: User = Depends(require_permission("export_report")),
    db: Session = Depends(get_db),
) -> Response:
    """Export a report as a downloadable CSV file."""
    report = db.get(Report, report_id)
    if report is None:
        raise ApiError(404, "NOT_FOUND", f"Report {report_id} not found.")

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["report_id", "name", "period", "created_by", "created_at", "metric", "value"])
    for key, value in report.data.items():
        rendered = json.dumps(value) if isinstance(value, (dict, list)) else str(value)
        writer.writerow([
            report.id,
            report.name,
            report.period,
            report.created_by,
            report.created_at.isoformat(),
            key,
            rendered,
        ])

    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="report-{report.id}.csv"'},
    )
