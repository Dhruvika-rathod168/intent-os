from typing import Any

from fastapi import APIRouter

from app.services.actions import load_action_registry

router = APIRouter(prefix="/intent", tags=["intent"])


@router.get("/registry")
def get_intent_registry() -> list[dict[str, Any]]:
    """Return the shared Action Registry metadata as JSON."""
    return load_action_registry()
