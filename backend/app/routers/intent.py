import asyncio
import logging
import os
from typing import Any

from fastapi import APIRouter, Depends

from app.auth import ApiError, get_current_user
from app.models import User
from app.schemas import (
    IntentParseRequest,
    IntentParseResponse,
    IntentPlanRequest,
    IntentPlanResponse,
    IntentReplanRequest,
)
from app.services.actions import load_action_registry
from app.services import fallback_parser, llm_client
from app.services.planner import (
    PlanCycleError,
    PlanValidationError,
    plan_workflow,
    validate_intent_plan,
)
from app.services.replanner import fallback_replan, validate_replan

router = APIRouter(prefix="/intent", tags=["intent"])
logger = logging.getLogger(__name__)
LLM_TIMEOUT_SECONDS = 8
LLM_MODE = os.getenv("LLM_MODE", "llm").strip().lower()


@router.get("/registry")
def get_intent_registry() -> list[dict[str, Any]]:
    """Return the shared Action Registry metadata as JSON."""
    return load_action_registry()


@router.post("/parse", response_model=IntentParseResponse)
async def parse_intent(
    payload: IntentParseRequest,
    current_user: User = Depends(get_current_user),
) -> IntentParseResponse:
    """Parse a goal into an authenticated user's registry-validated action plan."""
    registry = load_action_registry()
    state = payload.currentAppState.model_dump()

    if LLM_MODE != "fallback" and not payload.force_fallback:
        try:
            raw_plan = await asyncio.wait_for(
                asyncio.to_thread(
                    llm_client.parse_with_llm,
                    payload.utterance,
                    state,
                    current_user.role,
                ),
                timeout=LLM_TIMEOUT_SECONDS,
            )
            return validate_intent_plan(raw_plan, registry, "llm")
        except Exception as exc:
            logger.warning(
                "Intent LLM plan unavailable or invalid; using fallback: %s", exc
            )

    fallback_plan = fallback_parser.parse_fallback(payload.utterance, state)
    return validate_intent_plan(fallback_plan, registry, "fallback")


@router.post("/plan", response_model=IntentPlanResponse)
def plan_intent(
    payload: IntentPlanRequest,
    current_user: User = Depends(get_current_user),
) -> IntentPlanResponse:
    """Resolve prerequisites and permissions without executing workflow actions."""
    try:
        return plan_workflow(
            [step.model_dump() for step in payload.steps],
            payload.currentAppState.model_dump(),
            current_user.role,
        )
    except PlanCycleError as exc:
        raise ApiError(422, "PLAN_CYCLE", str(exc)) from exc
    except PlanValidationError as exc:
        raise ApiError(422, "PLAN_VALIDATION_ERROR", str(exc)) from exc


@router.post("/replan", response_model=IntentParseResponse)
async def replan_intent(
    payload: IntentReplanRequest,
    current_user: User = Depends(get_current_user),
) -> IntentParseResponse:
    """Create an alternative route and revalidate it against current permissions."""
    registry = load_action_registry()
    state = payload.currentAppState.model_dump()
    failed_step = payload.failedStep.model_dump()
    completed_steps = [
        step.model_dump() for step in payload.completedSteps
    ]

    if LLM_MODE != "fallback":
        try:
            raw_plan = await asyncio.wait_for(
                asyncio.to_thread(
                    llm_client.replan_with_llm,
                    payload.utterance,
                    failed_step,
                    completed_steps,
                    state,
                    current_user.role,
                ),
                timeout=LLM_TIMEOUT_SECONDS,
            )
            raw_plan["intent"] = payload.utterance
            return validate_replan(
                raw_plan,
                "llm",
                registry,
                state,
                current_user.role,
                failed_step,
            )
        except Exception as exc:
            logger.warning(
                "Intent replan unavailable or invalid; using fallback: %s", exc
            )

    fallback_plan = fallback_replan(
        payload.utterance,
        failed_step,
        state,
    )
    return validate_replan(
        fallback_plan,
        "fallback",
        registry,
        state,
        current_user.role,
        failed_step,
    )
