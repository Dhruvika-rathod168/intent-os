"""Single Action Registry loader reading the shared registry definition."""

import json
from pathlib import Path
from typing import Any

from app.auth import PERMISSIONS

REGISTRY_PATH = Path(__file__).resolve().parents[3] / "shared" / "registry.json"
ALL_PERMISSION_NAMES: frozenset[str] = frozenset().union(*PERMISSIONS.values())


def load_action_registry() -> list[dict[str, Any]]:
    """Load and validate action metadata from shared/registry.json."""
    raw = REGISTRY_PATH.read_text(encoding="utf-8")
    actions: list[dict[str, Any]] = json.loads(raw)

    for action in actions:
        perm = action.get("requiredPermission")
        if perm is not None and perm not in ALL_PERMISSION_NAMES:
            raise ValueError(
                f"Action '{action.get('id')}' references unknown permission '{perm}'."
            )
    return actions


def get_action_registry_map() -> dict[str, dict[str, Any]]:
    """Return action metadata keyed by action ID."""
    return {action["id"]: action for action in load_action_registry()}
