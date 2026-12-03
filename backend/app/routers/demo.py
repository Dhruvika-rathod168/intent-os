import os

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth import ApiError, require_role
from app.db import get_db
from app.models import User
from app.seed import seed_database

router = APIRouter(prefix="/demo", tags=["demo"])


@router.post("/reset")
def reset_demo_data(
    _current_user: User = Depends(require_role("admin")),
    db: Session = Depends(get_db),
) -> dict[str, dict[str, int]]:
    """Reseed the demo database when demo mode is enabled."""
    if os.getenv("DEMO_MODE", "false").strip().lower() != "true":
        raise ApiError(404, "DEMO_MODE_DISABLED", "Demo data reset is disabled.")
    db.expunge_all()
    return {"seed": seed_database(db)}
