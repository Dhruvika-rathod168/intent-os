import csv
from datetime import date, datetime, time, timedelta, timezone
import io
import json
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.auth import enforce_permission, get_current_user, require_permission
from app.db import get_db
from app.models import AuditLog, User
from app.schemas import AuditBatchRequest, AuditBatchResponse, AuditLogOut

router = APIRouter(prefix="/audit", tags=["audit"])


def _read_audit_user(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "viewer":
        enforce_permission(current_user, "view_reports")
    return current_user


def _audit_statement(
    *,
    current_user: User,
    session_id: str | None,
    workflow_id: str | None,
    user_id: int | None,
    status: str | None,
    action: str | None,
    date_from: date | None,
    date_to: date | None,
) -> Select[tuple[AuditLog]]:
    statement = select(AuditLog)
    if session_id is not None:
        statement = statement.where(AuditLog.session_id == session_id)
    if workflow_id is not None:
        statement = statement.where(AuditLog.workflow_id == workflow_id)
    requested_user_id = current_user.id if current_user.role == "viewer" else user_id
    if requested_user_id is not None:
        statement = statement.where(AuditLog.user_id == requested_user_id)
    if status is not None:
        statement = statement.where(AuditLog.status == status)
    if action is not None:
        statement = statement.where(AuditLog.action == action)
    if date_from is not None:
        start = datetime.combine(date_from, time.min, tzinfo=timezone.utc)
        statement = statement.where(AuditLog.timestamp >= start)
    if date_to is not None:
        end = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=timezone.utc)
        statement = statement.where(AuditLog.timestamp < end)
    return statement.order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())


def _filtered_rows(
    db: Session,
    *,
    current_user: User,
    session_id: str | None,
    workflow_id: str | None,
    user_id: int | None,
    status: str | None,
    action: str | None,
    date_from: date | None,
    date_to: date | None,
    limit: int,
    offset: int,
) -> list[AuditLog]:
    statement = _audit_statement(
        current_user=current_user,
        session_id=session_id,
        workflow_id=workflow_id,
        user_id=user_id,
        status=status,
        action=action,
        date_from=date_from,
        date_to=date_to,
    )
    statement = statement.limit(limit).offset(offset)
    return list(db.scalars(statement).all())


def _filters(
    current_user: User,
    db: Session,
    session_id: str | None,
    workflow_id: str | None,
    user_id: int | None,
    status: str | None,
    action: str | None,
    date_from: date | None,
    date_to: date | None,
    limit: int,
    offset: int,
) -> list[AuditLog]:
    return _filtered_rows(
        db,
        current_user=current_user,
        session_id=session_id,
        workflow_id=workflow_id,
        user_id=user_id,
        status=status,
        action=action,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=AuditBatchResponse, status_code=201)
def create_audit_batch(
    payload: AuditBatchRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AuditBatchResponse:
    """Append audit rows using identity and timestamps from the authenticated request."""
    now = datetime.now(timezone.utc)
    rows = [
        AuditLog(
            **row.model_dump(),
            user_id=current_user.id,
            role=current_user.role,
            timestamp=now,
        )
        for row in payload.rows
    ]
    db.add_all(rows)
    db.commit()
    return AuditBatchResponse(created=len(rows))


@router.get("", response_model=list[AuditLogOut])
def list_audit_rows(
    session_id: str | None = None,
    workflow_id: str | None = None,
    user_id: int | None = Query(default=None, ge=1),
    status: Literal["success", "failed", "skipped", "denied", "cancelled"] | None = None,
    action: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(_read_audit_user),
    db: Session = Depends(get_db),
) -> list[AuditLog]:
    """List filtered audit rows; viewers are always scoped to their own identity."""
    return _filters(
        current_user,
        db,
        session_id,
        workflow_id,
        user_id,
        status,
        action,
        date_from,
        date_to,
        limit,
        offset,
    )


@router.get("/export")
def export_audit_rows(
    format: Literal["csv", "json"] = Query(default="csv"),
    session_id: str | None = None,
    workflow_id: str | None = None,
    user_id: int | None = Query(default=None, ge=1),
    status: Literal["success", "failed", "skipped", "denied", "cancelled"] | None = None,
    action: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(require_permission("export_report")),
    db: Session = Depends(get_db),
) -> Response:
    """Export the same filtered audit rows as CSV or JSON."""
    rows = _filters(
        current_user,
        db,
        session_id,
        workflow_id,
        user_id,
        status,
        action,
        date_from,
        date_to,
        limit,
        offset,
    )
    if format == "json":
        return JSONResponse(content=jsonable_encoder(rows))

    fields = list(AuditLogOut.model_fields)
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=fields)
    writer.writeheader()
    for row in rows:
        values = jsonable_encoder(row)
        writer.writerow({
            key: json.dumps(value) if isinstance(value, (dict, list)) else value
            for key, value in values.items()
        })
    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="audit-log.csv"'},
    )
