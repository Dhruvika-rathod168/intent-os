from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.main import app
from app.seed import seed_database


@pytest.fixture()
def client() -> Generator[TestClient, None, None]:
    with SessionLocal() as db:
        seed_database(db)
    with TestClient(app) as test_client:
        yield test_client


def _headers(client: TestClient, role: str) -> dict[str, str]:
    response = client.post(
        "/auth/login",
        json={"email": f"{role}@webintentos.dev", "password": "demo123"},
    )
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _post_plan(
    client: TestClient,
    headers: dict[str, str],
    steps: list[dict],
    *,
    route: str = "/",
    selected_transaction_id: int | None = None,
    selected_product_ids: list[int] | None = None,
    active_report_id: int | None = None,
    user_role: str = "viewer",
):
    return client.post(
        "/intent/plan",
        headers=headers,
        json={
            "steps": steps,
            "currentAppState": {
                "route": route,
                "filters": {},
                "selectedTransactionId": selected_transaction_id,
                "selectedProductIds": selected_product_ids or [],
                "activeReportId": active_report_id,
            },
            "userRole": user_role,
        },
    )


def test_plan_requires_authentication(client: TestClient) -> None:
    response = client.post(
        "/intent/plan",
        json={
            "steps": [],
            "currentAppState": {"route": "/", "filters": {}},
            "userRole": "admin",
        },
    )
    assert response.status_code == 401


def test_viewer_exporting_report_is_denied(
    client: TestClient,
) -> None:
    response = _post_plan(
        client,
        _headers(client, "viewer"),
        [{"action": "export_report", "params": {"id": 8}, "reason": "Export report."}],
        route="/reports",
        active_report_id=8,
        user_role="admin",
    )
    assert response.status_code == 200
    body = response.json()
    assert body["blocked"] is True
    assert body["workflow"][0]["status"] == "denied"
    assert body["workflow"][0]["requiredPermission"] == "export_report"
    assert body["workflow"][0]["allowedRoles"] == ["admin"]


def test_get_root_cause_adds_transaction_prerequisite(
    client: TestClient,
) -> None:
    response = _post_plan(
        client,
        _headers(client, "analyst"),
        [{"action": "get_root_cause", "params": {"id": 42}, "reason": "Investigate failure."}],
        route="/transactions",
        user_role="analyst",
    )
    assert response.status_code == 200
    workflow = response.json()["workflow"]
    assert [step["action"] for step in workflow] == ["open_transaction", "get_root_cause"]
    assert workflow[0]["status"] == "auto_added"
    assert workflow[0]["params"] == {"id": 42}
    assert workflow[1]["status"] == "allowed"


def test_satisfied_navigation_is_skipped_and_duplicates_are_removed(
    client: TestClient,
) -> None:
    step = {"action": "navigate_to", "params": {"path": "/"}, "reason": "Open dashboard."}
    response = _post_plan(
        client,
        _headers(client, "viewer"),
        [step, step],
        route="/",
    )
    assert response.status_code == 200
    workflow = response.json()["workflow"]
    assert len(workflow) == 1
    assert workflow[0]["status"] == "skipped_redundant"
    assert response.json()["partial_executable_prefix"] == []


@pytest.mark.parametrize(
    ("step", "route", "filters", "selected_id"),
    [
        (
            {"action": "filter_transactions", "params": {"status": "failed"}, "reason": "Filter."},
            "/transactions",
            {"status": "failed"},
            None,
        ),
        (
            {"action": "open_transaction", "params": {"id": 13}, "reason": "Open transaction."},
            "/transactions",
            {},
            13,
        ),
    ],
)
def test_satisfied_filter_or_transaction_is_skipped(
    client: TestClient,
    step: dict,
    route: str,
    filters: dict,
    selected_id: int | None,
) -> None:
    headers = _headers(client, "analyst")
    response = client.post(
        "/intent/plan",
        headers=headers,
        json={
            "steps": [step],
            "currentAppState": {
                "route": route,
                "filters": filters,
                "selectedTransactionId": selected_id,
                "selectedProductIds": [],
                "activeReportId": None,
            },
            "userRole": "analyst",
        },
    )
    assert response.status_code == 200
    assert response.json()["workflow"][0]["status"] == "skipped_redundant"


def test_denied_dependency_blocks_downstream_and_preserves_safe_prefix(
    client: TestClient,
) -> None:
    response = _post_plan(
        client,
        _headers(client, "viewer"),
        [
            {
                "action": "export_report",
                "params": {},
                "reason": "Export the generated report.",
            },
            {
                "action": "generate_report",
                "params": {"period": "last_30_days", "type": "summary"},
                "reason": "Create a report.",
            },
        ],
        route="/",
    )
    assert response.status_code == 200
    body = response.json()
    assert body["blocked"] is True
    assert [step["action"] for step in body["workflow"]] == [
        "navigate_to",
        "generate_report",
        "export_report",
    ]
    assert body["workflow"][1]["status"] == "denied"
    assert body["workflow"][2]["status"] == "denied"
    assert body["workflow"][2]["reason"] == "depends on a blocked step"
    assert body["partial_executable_prefix"] == [body["workflow"][0]["stepId"]]


def test_cycle_returns_clear_error(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    cyclic_registry = [
        {
            "id": "task_a",
            "params": {"type": "object", "properties": {}, "additionalProperties": False},
            "requiredPermission": None,
            "preconditions": [{"requires": "task_b_ready", "providedBy": ["task_b"]}],
        },
        {
            "id": "task_b",
            "params": {"type": "object", "properties": {}, "additionalProperties": False},
            "requiredPermission": None,
            "preconditions": [{"requires": "task_a_ready", "providedBy": ["task_a"]}],
        },
    ]
    monkeypatch.setattr("app.services.planner.load_action_registry", lambda: cyclic_registry)
    response = _post_plan(
        client,
        _headers(client, "admin"),
        [
            {"action": "task_a", "params": {}, "reason": "A."},
            {"action": "task_b", "params": {}, "reason": "B."},
        ],
    )
    assert response.status_code == 422
    assert response.json()["code"] == "PLAN_CYCLE"
    assert "cycle" in response.json()["message"].lower()


def test_unknown_prerequisite_params_request_clarification(
    client: TestClient,
) -> None:
    response = _post_plan(
        client,
        _headers(client, "admin"),
        [{"action": "export_report", "params": {}, "reason": "Export a report."}],
        route="/reports",
        user_role="admin",
    )
    assert response.status_code == 200
    body = response.json()
    assert body["needs_clarification"] is True
    assert body["missing_params"] == ["period", "type"]
    assert body["clarification_question"]
    assert body["blocked"] is True
