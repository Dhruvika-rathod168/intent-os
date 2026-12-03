"""Gemini tool-calling adapter for intent plans."""

import json
import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from app.services.actions import load_action_registry

load_dotenv(Path(__file__).resolve().parents[3] / ".env")


def _call_for_plan(
    utterance: str,
    current_app_state: dict[str, Any],
    user_role: str,
    task_instructions: str,
) -> dict[str, Any]:
    """Ask Gemini for a plan using only the shared registry's action tools."""
    api_key = os.getenv("LLM_API_KEY")
    if not api_key:
        raise RuntimeError("LLM_API_KEY is not configured.")

    from google import genai
    from google.genai import types

    registry = load_action_registry()
    declarations = []
    for action in registry:
        parameters = {
            "type": "OBJECT",
            "properties": {
                "params": action["params"],
                "reason": {"type": "STRING"},
            },
            "required": ["params", "reason"],
            "additionalProperties": False,
        }
        declarations.append(
            types.FunctionDeclaration(
                name=action["id"],
                description=action["description"],
                parameters=types.Schema.model_validate(parameters),
            )
        )

    system_prompt = f"""
Plan the user's goal using only the supplied registered action tools.
Never invent actions or parameters. If the goal is ambiguous or required
parameters are missing, request clarification instead of guessing. Prefer the
fewest steps. Do not evaluate permissions; the planner handles that. Use
registered action function calls for every step. Return a JSON object with
intent, confidence, needs_clarification, clarification_question, and
missing_params as response text.
{task_instructions}
""".strip()
    prompt = (
        f"Goal: {utterance}\n"
        f"Current app state: {json.dumps(current_app_state)}\n"
        f"Authenticated user role: {user_role}"
    )
    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=os.getenv("LLM_MODEL", "gemini-2.0-flash"),
        contents=f"{system_prompt}\n\n{prompt}",
        config=types.GenerateContentConfig(
            tools=[types.Tool(function_declarations=declarations)],
            tool_config=types.ToolConfig(
                function_calling_config=types.FunctionCallingConfig(mode="AUTO")
            ),
        ),
    )

    text = response.text
    metadata: dict[str, Any] = {}
    if text:
        metadata = json.loads(text)
        if not isinstance(metadata, dict):
            raise ValueError("LLM response JSON must be an object.")

    calls = response.function_calls or []
    steps = []
    for call in calls:
        arguments = dict(call.args or {})
        steps.append(
            {
                "action": call.name,
                "params": arguments.get("params", {}),
                "reason": arguments.get("reason", ""),
            }
        )

    if "steps" in metadata:
        if not isinstance(metadata["steps"], list):
            raise ValueError("LLM response steps must be an array.")
        if not calls:
            steps = metadata["steps"]
        elif [step.get("action") for step in metadata["steps"]] != [
            step["action"] for step in steps
        ]:
            raise ValueError("LLM JSON plan does not match its registered tool calls.")

    if not steps and not metadata.get("needs_clarification"):
        raise ValueError("LLM did not return an action plan or clarification.")
    if steps and steps[-1]["action"] == "ask_clarification":
        clarification_params = steps[-1]["params"]
        metadata.setdefault("needs_clarification", True)
        metadata.setdefault("clarification_question", clarification_params.get("question"))

    return {
        "intent": metadata.get("intent", utterance),
        "confidence": metadata.get("confidence", 0.8),
        "steps": steps,
        "needs_clarification": metadata.get("needs_clarification", False),
        "clarification_question": metadata.get("clarification_question"),
        "missing_params": metadata.get("missing_params", []),
    }


def parse_with_llm(
    utterance: str,
    current_app_state: dict[str, Any],
    user_role: str,
) -> dict[str, Any]:
    """Create an initial intent plan using registry-generated Gemini tools."""
    return _call_for_plan(
        utterance,
        current_app_state,
        user_role,
        "Build the shortest valid plan for the stated goal.",
    )


def replan_with_llm(
    utterance: str,
    failed_step: dict[str, Any],
    completed_steps: list[dict[str, Any]],
    current_app_state: dict[str, Any],
    user_role: str,
) -> dict[str, Any]:
    """Create an alternative route after a step failure."""
    instructions = (
        "Re-plan around the failed step and avoid returning it as the sole "
        "unchanged step. Prefer an alternative registered action path; use the "
        "same action only when it follows a meaningful alternative step."
    )
    context = (
        f"Failed step: {json.dumps(failed_step)}\n"
        f"Completed steps: {json.dumps(completed_steps)}\n"
        f"Original goal: {utterance}"
    )
    return _call_for_plan(context, current_app_state, user_role, instructions)
