"""Dependency resolution and pre-execution permission checks for intent plans."""

from dataclasses import dataclass, field
import json
from typing import Any

from jsonschema import Draft202012Validator, ValidationError as JsonSchemaValidationError

from app.auth import PERMISSIONS, get_allowed_roles
from app.schemas import IntentParseResponse, IntentPlanResponse, PlannedWorkflowStep
from app.services.actions import load_action_registry


def validate_intent_plan(
    plan: dict[str, Any], registry: list[dict[str, Any]], source: str
) -> IntentParseResponse:
    """Validate response shape, registered action IDs, and parameters."""
    candidate = {**plan, "source": source}
    response = IntentParseResponse.model_validate(candidate)
    actions = {action["id"]: action for action in registry}
    for step in response.steps:
        action = actions.get(step.action)
        if action is None:
            raise ValueError(f"Unknown action '{step.action}'.")
        Draft202012Validator(action["params"]).validate(step.params)
    return response


class PlanValidationError(ValueError):
    """Raised when an input plan references invalid actions or parameters."""


class PlanCycleError(ValueError):
    """Raised when registry prerequisites create a cyclic workflow."""


@dataclass
class _PlanNode:
    step_id: str
    action: str
    params: dict[str, Any]
    reason: str
    sequence: int
    auto_added: bool = False
    dependencies: set[str] = field(default_factory=set)
    missing: list[str] = field(default_factory=list)


def _key(action: str, params: dict[str, Any]) -> str:
    return f"{action}:{json.dumps(params, sort_keys=True, separators=(',', ':'))}"


def _state_value(state: dict[str, Any], requirement: str) -> Any:
    state_paths = {
        "currentRoute": "route",
        "selectedTransaction.status": "selectedTransactionStatus",
    }
    return state.get(state_paths.get(requirement, requirement))


def _condition_is_satisfied(
    condition: dict[str, Any], state: dict[str, Any], consumer: _PlanNode
) -> bool:
    requirement = condition["requires"]
    value = _state_value(state, requirement)

    if requirement == "selectedTransactionId":
        target_id = consumer.params.get("id")
        return value is not None and (target_id is None or value == target_id)

    if requirement == "selectedProductIds":
        count = len(value) if isinstance(value, list) else 0
        return (
            count >= condition.get("minCount", 0)
            and count <= condition.get("maxCount", float("inf"))
        )

    if requirement in {"currentRoute", "selectedTransaction.status"}:
        return "equals" not in condition or value == condition["equals"]

    if "equals" in condition and value != condition["equals"]:
        return False
    if "minCount" in condition:
        count = len(value) if isinstance(value, (list, dict, str)) else 0
        if count < condition["minCount"]:
            return False
    if "maxCount" in condition:
        count = len(value) if isinstance(value, (list, dict, str)) else 0
        if count > condition["maxCount"]:
            return False
    return value is not None


def _provider_matches(
    provider: _PlanNode, consumer: _PlanNode, condition: dict[str, Any]
) -> bool:
    if provider.action not in condition.get("providedBy", []):
        return False

    requirement = condition["requires"]
    if provider.action == "navigate_to" and requirement == "currentRoute":
        return provider.params.get("path") == condition.get("equals")
    if provider.action == "open_transaction" and requirement == "selectedTransactionId":
        target_id = consumer.params.get("id")
        return target_id is None or provider.params.get("id") == target_id
    return True


def _missing_for(condition: dict[str, Any]) -> list[str]:
    requirement = condition["requires"]
    missing_names = {
        "currentRoute": ["route"],
        "selectedTransactionId": ["id"],
        "selectedTransaction.status": ["selectedTransactionStatus"],
        "selectedProductIds": ["selectedProductIds"],
        "activeReportId": ["period", "type"],
    }
    return missing_names.get(requirement, [requirement])


def _auto_provider(
    condition: dict[str, Any],
    consumer: _PlanNode,
    state: dict[str, Any],
    action_map: dict[str, dict[str, Any]],
) -> tuple[str, dict[str, Any]] | None:
    for action_id in condition.get("providedBy", []):
        if action_id not in action_map:
            continue
        if action_id == "navigate_to" and condition["requires"] == "currentRoute":
            target_route = condition.get("equals")
            if isinstance(target_route, str):
                return action_id, {"path": target_route}
        elif action_id == "open_transaction" and condition["requires"] == "selectedTransactionId":
            transaction_id = consumer.params.get("id") or state.get("selectedTransactionId")
            if transaction_id is not None:
                return action_id, {"id": transaction_id}
        elif action_id == "select_products" and condition["requires"] == "selectedProductIds":
            product_ids = consumer.params.get("ids") or state.get("selectedProductIds")
            if (
                isinstance(product_ids, list)
                and condition.get("minCount", 0) <= len(product_ids)
                and len(product_ids) <= condition.get("maxCount", float("inf"))
            ):
                return action_id, {"ids": product_ids}
        elif action_id == "generate_report" and condition["requires"] == "activeReportId":
            params = {
                name: consumer.params[name]
                for name in ("period", "type")
                if name in consumer.params
            }
            if {"period", "type"} <= params.keys():
                return action_id, params
    return None


def _is_redundant(node: _PlanNode, state: dict[str, Any]) -> bool:
    if node.action == "navigate_to":
        return state.get("route") == node.params.get("path")

    if node.action == "open_transaction":
        return (
            state.get("route") == "/transactions"
            and state.get("selectedTransactionId") == node.params.get("id")
        )

    if node.action in {"filter_transactions", "find_failed_transactions"}:
        if state.get("route") != "/transactions":
            return False
        filters = state.get("filters", {})
        requested = dict(node.params)
        if node.action == "find_failed_transactions":
            requested["status"] = "failed"
        return bool(requested) and all(filters.get(key) == value for key, value in requested.items())

    if node.action == "select_products":
        ids = node.params.get("ids")
        current_ids = state.get("selectedProductIds", [])
        return (
            state.get("route") == "/products"
            and isinstance(ids, list)
            and len(ids) == len(current_ids)
            and set(ids) == set(current_ids)
        )
    return False


def _topological_order(nodes: list[_PlanNode]) -> list[_PlanNode]:
    remaining = {node.step_id: set(node.dependencies) for node in nodes}
    ordered: list[_PlanNode] = []

    while remaining:
        ready = [
            node
            for node in nodes
            if node.step_id in remaining and not remaining[node.step_id]
        ]
        if not ready:
            raise PlanCycleError("Action prerequisites contain a dependency cycle.")
        ready.sort(key=lambda node: node.sequence)
        selected = ready[0]
        ordered.append(selected)
        del remaining[selected.step_id]
        for dependencies in remaining.values():
            dependencies.discard(selected.step_id)

    return ordered


def _permission_reason(role: str, permission: str) -> str:
    return f"Role '{role}' lacks required permission '{permission}'."


def _action_label(action: str) -> str:
    labels = {
        "export_report": "export reports",
        "refund_transaction": "refund transactions",
        "generate_report": "generate reports",
        "get_root_cause": "view failure details",
    }
    return labels.get(action, action.replace("_", " "))


def _summary(
    workflow: list[PlannedWorkflowStep], needs_clarification: bool, missing: list[str]
) -> str:
    if needs_clarification:
        return f"Clarification required: provide {', '.join(missing)}."

    ready_count = sum(step.status in {"allowed", "auto_added"} for step in workflow)
    denied = next(
        (step for step in workflow if step.status == "denied" and step.reason != "depends on a blocked step"),
        None,
    )
    if denied is not None:
        roles = denied.allowedRoles or []
        if roles:
            role_names = " or ".join(roles)
            message = (
                f"only {role_names} can {_action_label(denied.action)}."
            )
        else:
            message = denied.reason
        return f"{ready_count} step{'s' if ready_count != 1 else ''} ready. {message}"
    if not workflow:
        return "No actions were requested."
    if ready_count == 0:
        return "No steps need to run; the requested state is already satisfied."
    return f"{ready_count} step{'s' if ready_count != 1 else ''} ready."


def plan_workflow(
    steps: list[dict[str, Any]],
    current_app_state: dict[str, Any],
    user_role: str,
    registry: list[dict[str, Any]] | None = None,
) -> IntentPlanResponse:
    """Resolve prerequisites, remove redundant work, and validate every permission."""
    action_registry = registry if registry is not None else load_action_registry()
    action_map = {action["id"]: action for action in action_registry}
    nodes: list[_PlanNode] = []
    nodes_by_key: dict[str, _PlanNode] = {}

    def add_node(
        action: str, params: dict[str, Any], reason: str, auto_added: bool = False
    ) -> _PlanNode:
        identity = _key(action, params)
        existing = nodes_by_key.get(identity)
        if existing is not None:
            return existing
        node = _PlanNode(
            step_id=f"step-{len(nodes) + 1}",
            action=action,
            params=params,
            reason=reason,
            sequence=len(nodes),
            auto_added=auto_added,
        )
        nodes.append(node)
        nodes_by_key[identity] = node
        return node

    for step in steps:
        action = action_map.get(step["action"])
        if action is None:
            raise PlanValidationError(f"Unknown action '{step['action']}'.")
        try:
            Draft202012Validator(action["params"]).validate(step["params"])
        except JsonSchemaValidationError as exc:
            raise PlanValidationError(
                f"Invalid parameters for action '{step['action']}': {exc.message}"
            ) from exc
        add_node(step["action"], dict(step["params"]), step["reason"])

    missing_params: list[str] = []
    processed: set[str] = set()
    position = 0
    while position < len(nodes):
        node = nodes[position]
        position += 1
        if node.step_id in processed:
            continue
        processed.add(node.step_id)

        action = action_map[node.action]
        for condition in action.get("preconditions", []):
            if _condition_is_satisfied(condition, current_app_state, node):
                continue

            providers = [
                candidate
                for candidate in nodes
                if candidate.step_id != node.step_id
                and _provider_matches(candidate, node, condition)
            ]
            if providers:
                provider = min(providers, key=lambda candidate: candidate.sequence)
                node.dependencies.add(provider.step_id)
                continue

            generated = _auto_provider(condition, node, current_app_state, action_map)
            if generated is None:
                for param in _missing_for(condition):
                    if param not in node.missing:
                        node.missing.append(param)
                    if param not in missing_params:
                        missing_params.append(param)
                continue

            provider_action, provider_params = generated
            provider = add_node(
                provider_action,
                provider_params,
                f"Automatically added to satisfy {condition['requires']}.",
                auto_added=True,
            )
            if provider.step_id == node.step_id:
                node.missing.extend(_missing_for(condition))
                missing_params.extend(
                    param for param in _missing_for(condition) if param not in missing_params
                )
            else:
                node.dependencies.add(provider.step_id)

    ordered = _topological_order(nodes)
    permission_map = PERMISSIONS.get(user_role, frozenset())
    workflow: list[PlannedWorkflowStep] = []
    statuses: dict[str, str] = {}
    clarification_question = None

    for node in ordered:
        action = action_map[node.action]
        permission = action.get("requiredPermission")
        allowed_roles = get_allowed_roles(permission) if permission else None
        has_permission = not permission or permission in permission_map
        blocked_dependency = any(statuses.get(dep) == "denied" for dep in node.dependencies)

        if blocked_dependency:
            status = "denied"
            reason = "depends on a blocked step"
        elif not has_permission:
            status = "denied"
            reason = _permission_reason(user_role, permission)
        elif node.missing:
            status = "denied"
            reason = "needs clarification: prerequisite parameters are unknown"
            clarification_question = (
                "I need more information before planning this action: "
                + ", ".join(missing_params)
                + "."
            )
        elif _is_redundant(node, current_app_state):
            status = "skipped_redundant"
            reason = "The current application state already satisfies this step."
        elif node.auto_added:
            status = "auto_added"
            reason = node.reason
        else:
            status = "allowed"
            reason = node.reason

        statuses[node.step_id] = status
        workflow.append(
            PlannedWorkflowStep(
                stepId=node.step_id,
                action=node.action,
                params=node.params,
                status=status,
                reason=reason,
                requiredPermission=permission,
                allowedRoles=allowed_roles if status == "denied" and permission else None,
            )
        )

    blocked = any(step.status == "denied" for step in workflow)
    partial_prefix: list[str] = []
    for step in workflow:
        if step.status == "denied":
            break
        if step.status in {"allowed", "auto_added"}:
            partial_prefix.append(step.stepId)

    clarification_needed = bool(missing_params)
    if clarification_needed and clarification_question is None:
        clarification_question = (
            "I need more information before planning this action: "
            + ", ".join(missing_params)
            + "."
        )
    if clarification_needed:
        blocked = True

    return IntentPlanResponse(
        workflow=workflow,
        blocked=blocked,
        partial_executable_prefix=partial_prefix,
        summary=_summary(workflow, clarification_needed, missing_params),
        needs_clarification=clarification_needed,
        missing_params=missing_params,
        clarification_question=clarification_question,
    )
