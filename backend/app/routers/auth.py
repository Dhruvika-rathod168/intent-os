from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import (
    ApiError,
    create_access_token,
    get_current_user,
    get_permissions_for_role,
    verify_password,
)
from app.db import get_db
from app.models import User
from app.schemas import LoginRequest, TokenResponse, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


def _to_user_out(user: User) -> UserOut:
    """Serialize a User ORM instance with its role permissions."""
    return UserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        role=user.role,
        permissions=get_permissions_for_role(user.role),
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)) -> TokenResponse:
    """Authenticate a user by email and password and issue a JWT."""
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password.")

    token = create_access_token(user)
    return TokenResponse(access_token=token, user=_to_user_out(user))


@router.get("/me", response_model=UserOut)
def read_current_user(current_user: User = Depends(get_current_user)) -> UserOut:
    """Return the currently authenticated user profile and permissions."""
    return _to_user_out(current_user)
