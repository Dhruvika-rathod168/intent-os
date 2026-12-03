from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
from typing import Any, Callable

import bcrypt
from dotenv import load_dotenv
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

JWT_SECRET: str = os.getenv("JWT_SECRET", "dev-secret-change-me")
JWT_ALGORITHM: str = "HS256"
JWT_EXPIRES_HOURS: int = int(os.getenv("JWT_EXPIRES_HOURS", "24"))

VIEWER_PERMISSIONS: frozenset[str] = frozenset({
    "view_transactions",
    "view_products",
    "compare_products",
})
ANALYST_PERMISSIONS: frozenset[str] = VIEWER_PERMISSIONS | frozenset({
    "view_failure_details",
    "filter_advanced",
    "view_reports",
})
ADMIN_PERMISSIONS: frozenset[str] = ANALYST_PERMISSIONS | frozenset({
    "export_report",
    "refund_transaction",
    "create_report",
})

PERMISSIONS: dict[str, frozenset[str]] = {
    "viewer": VIEWER_PERMISSIONS,
    "analyst": ANALYST_PERMISSIONS,
    "admin": ADMIN_PERMISSIONS,
}

ROLE_ORDER: tuple[str, ...] = ("viewer", "analyst", "admin")

bearer_scheme = HTTPBearer(auto_error=False)


class ApiError(Exception):
    """Structured API error rendered as machine-readable JSON."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        extra: dict[str, Any] | None = None,
    ) -> None:
        self.status_code = status_code
        self.code = code
        self.message = message
        self.extra = extra or {}
        super().__init__(message)


def get_permissions_for_role(role: str) -> list[str]:
    """Return sorted permission names granted to the given role."""
    return sorted(PERMISSIONS.get(role, frozenset()))


def get_allowed_roles(permission: str) -> list[str]:
    """Return ordered role names that grant the given permission."""
    return [role for role in ROLE_ORDER if permission in PERMISSIONS.get(role, frozenset())]


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def create_access_token(user: User) -> str:
    """Issue a signed JWT for the authenticated user."""
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=JWT_EXPIRES_HOURS)).timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode and validate a JWT access token."""
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.InvalidTokenError as exc:
        raise ApiError(401, "INVALID_TOKEN", "Invalid or expired authentication token.") from exc

    if not payload.get("sub"):
        raise ApiError(401, "INVALID_TOKEN", "Authentication token is missing subject.")
    return payload


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    """Authenticate request via Bearer JWT and return the active User."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise ApiError(401, "MISSING_TOKEN", "Authentication token is required.")

    payload = decode_access_token(credentials.credentials)
    try:
        user_id = int(payload["sub"])
    except (TypeError, ValueError) as exc:
        raise ApiError(401, "INVALID_TOKEN", "Invalid token subject.") from exc

    user = db.get(User, user_id)
    if user is None:
        raise ApiError(401, "INVALID_TOKEN", "Authenticated user no longer exists.")
    return user


def enforce_permission(user: User, permission: str) -> None:
    """Raise 403 PERMISSION_DENIED with role metadata if user lacks permission."""
    role_permissions = PERMISSIONS.get(user.role, frozenset())
    if permission not in role_permissions:
        allowed_roles = get_allowed_roles(permission)
        raise ApiError(
            403,
            "PERMISSION_DENIED",
            f"Role '{user.role}' lacks required permission '{permission}'.",
            extra={
                "required_permission": permission,
                "allowed_roles": allowed_roles,
            },
        )


def require_role(*allowed_roles: str) -> Callable[..., User]:
    """Dependency requiring the authenticated user to hold one of allowed_roles."""

    def _check_role(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise ApiError(
                403,
                "PERMISSION_DENIED",
                f"Role '{current_user.role}' is not authorized for this resource.",
                extra={"allowed_roles": list(allowed_roles)},
            )
        return current_user

    return _check_role


def require_permission(permission: str) -> Callable[..., User]:
    """Dependency requiring the authenticated user's role to include permission."""

    def _check_permission(current_user: User = Depends(get_current_user)) -> User:
        enforce_permission(current_user, permission)
        return current_user

    return _check_permission
