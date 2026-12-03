"""Intent plan validation against the shared Action Registry."""

from typing import Any

from jsonschema import Draft202012Validator

from app.schemas import IntentParseResponse


def validate_intent_plan(
    plan: dict[str, Any], registry: list[dict[str, Any]], source: str
) -> IntentParseResponse:
    """Validate response shape, action IDs, and each action's registry JSON Schema."""
    candidate = {**plan, "source": source}
    response = IntentParseResponse.model_validate(candidate)
    actions = {action["id"]: action for action in registry}

    for step in response.steps:
        action = actions.get(step.action)
        if action is None:
            raise ValueError(f"Unknown action '{step.action}'.")
        Draft202012Validator(action["params"]).validate(step.params)

    return response
