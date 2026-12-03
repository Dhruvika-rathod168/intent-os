"""Deterministic alternative routes for failed intent actions."""

from typing import Any

from app.schemas import IntentParseResponse
from app.services.planner import plan_workflow, validate_intent_plan


def is_unchanged_failed_step(
    steps: list[dict[str, Any]], failed_step: dict[str, Any]
) -> bool:
    """Reject a one-step plan that simply repeats the failed action unchanged."""
    return (
        len(steps) == 1
        and steps[0].get("action") == failed_step.get("action")
        and steps[0].get("params") == failed_step.get("params")
    )


def _step(action: str, params: dict[str, Any], reason: str) -> dict[str, Any]:
    return {"action": action, "params": params, "reason": reason}


def _ask(utterance: str, question: str, missing: list[str]) -> dict[str, Any]:
    return {
        "intent": utterance,
        "confidence": 0.45,
        "steps": [
            _step(
                "ask_clarification",
                {
                    "question": question,
                    "options": ["Provide more details", "Cancel recovery"],
                },
                "Ask for the information needed to continue.",
            )
        ],
        "needs_clarification": True,
        "clarification_question": question,
        "missing_params": missing,
    }


def fallback_replan(
    utterance: str,
    failed_step: dict[str, Any],
    current_app_state: dict[str, Any],
) -> dict[str, Any]:
    """Use a small action-specific map when the LLM cannot re-plan."""
    action = failed_step["action"]
    params = failed_step.get("params", {})

    if action == "open_transaction":
        transaction_id = params.get("id")
        if transaction_id is None:
            return _ask(
                utterance,
                "Which transaction should I open? Provide its transaction ID.",
                ["id"],
            )
        return {
            "intent": utterance,
            "confidence": 0.7,
            "steps": [
                _step(
                    "filter_transactions",
                    {"search": str(transaction_id)},
                    "Find the transaction in the table before opening it.",
                ),
                _step(
                    "open_transaction",
                    {"id": transaction_id},
                    "Open the transaction from the filtered results.",
                ),
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if action == "filter_transactions":
        if params.get("status") != "failed":
            return _ask(
                utterance,
                "The transaction filters failed. Which alternative should I try?",
                ["alternative"],
            )
        alternative = {
            key: value
            for key, value in params.items()
            if key in {"date_from", "date_to", "search", "merchant", "limit"}
        }
        return {
            "intent": utterance,
            "confidence": 0.65,
            "steps": [
                _step(
                    "find_failed_transactions",
                    alternative,
                    "Use the dedicated failed-payment search instead.",
                )
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if action == "find_failed_transactions":
        alternative = {
            key: value
            for key, value in params.items()
            if key in {"date_from", "date_to", "search", "merchant", "limit"}
        }
        alternative["status"] = "failed"
        return {
            "intent": utterance,
            "confidence": 0.65,
            "steps": [
                _step(
                    "filter_transactions",
                    alternative,
                    "Apply the failed status through the transaction filters.",
                )
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        }

    if action == "get_root_cause":
        transaction_id = params.get("id") or current_app_state.get(
            "selectedTransactionId"
        )
        if transaction_id is not None:
            return {
                "intent": utterance,
                "confidence": 0.65,
                "steps": [
                    _step(
                        "find_related_events",
                        {"id": transaction_id},
                        "Inspect the transaction lifecycle events as an alternative.",
                    )
                ],
                "needs_clarification": False,
                "clarification_question": None,
                "missing_params": [],
            }

    return _ask(
        utterance,
        "What alternative should I try for the failed action?",
        ["alternative"],
    )


def validate_replan(
    plan: dict[str, Any],
    source: str,
    registry: list[dict[str, Any]],
    current_app_state: dict[str, Any],
    user_role: str,
    failed_step: dict[str, Any],
) -> IntentParseResponse:
    """Validate a replan and run it through permission/prerequisite planning."""
    if is_unchanged_failed_step(plan.get("steps", []), failed_step):
        raise ValueError("Replan repeated the failed step without an alternative.")

    parsed = validate_intent_plan(plan, registry, source)
    planned = plan_workflow(
        [step.model_dump() for step in parsed.steps],
        current_app_state,
        user_role,
        registry,
    )
    prefix_ids = set(planned.partial_executable_prefix)
    safe_steps = [
        {
            "action": step.action,
            "params": step.params,
            "reason": step.reason,
        }
        for step in planned.workflow
        if step.stepId in prefix_ids
    ]

    denied_step = next(
        (step for step in planned.workflow if step.status == "denied"),
        None,
    )
    needs_clarification = (
        parsed.needs_clarification
        or planned.needs_clarification
        or planned.blocked
    )
    if denied_step is not None and denied_step.allowedRoles:
        roles = " or ".join(denied_step.allowedRoles)
        action_name = denied_step.action.replace("_", " ")
        question = f"Only {roles} can perform {action_name}."
        planned_missing = []
    else:
        question = (
            planned.clarification_question
            or parsed.clarification_question
            or (planned.summary if planned.blocked else None)
        )
        planned_missing = planned.missing_params
    missing_params = list(dict.fromkeys(parsed.missing_params + planned_missing))

    return IntentParseResponse(
        intent=parsed.intent,
        confidence=parsed.confidence,
        source=source,
        steps=safe_steps,
        needs_clarification=needs_clarification,
        clarification_question=question,
        missing_params=missing_params,
    )
