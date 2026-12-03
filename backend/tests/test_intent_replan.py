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


@pytest.fixture()
def headers(client: TestClient) -> dict[str, dict[str, str]]:
    result: dict[str, dict[str, str]] = {}
    for role in ("viewer", "analyst"):
        response = client.post(
            "/auth/login",
            json={"email": f"{role}@webintentos.dev", "password": "demo123"},
        )
        result[role] = {
            "Authorization": f"Bearer {response.json()['access_token']}"
        }
    return result


def _payload(action: str, params: dict, **overrides) -> dict:
    state = {
        "route": "/",
        "filters": {},
        "selectedTransactionId": None,
        "selectedProductIds": [],
        "activeReportId": None,
        "selectedTransactionStatus": None,
    }
    state.update(overrides.pop("currentAppState", {}))
    return {
        "utterance": "Find why transaction 1 failed",
        "failedStep": {
            "action": action,
            "params": params,
            "error": {"code": "UPSTREAM_DOWN", "message": "Service unavailable"},
        },
        "completedSteps": [],
        "currentAppState": state,
        "userRole": "analyst",
        **overrides,
    }


def _alternative_plan(*steps: tuple[str, dict]) -> dict:
    return {
        "intent": "Find why transaction 1 failed",
        "confidence": 0.9,
        "steps": [
            {"action": action, "params": params, "reason": "Alternative route."}
            for action, params in steps
        ],
        "needs_clarification": False,
        "clarification_question": None,
        "missing_params": [],
    }


def test_replan_uses_llm_plan_and_runs_it_through_planner(
    client: TestClient, headers: dict[str, dict[str, str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.replan_with_llm",
        lambda *_: _alternative_plan(("find_related_events", {"id": 1})),
    )
    response = client.post(
        "/intent/replan",
        headers=headers["analyst"],
        json=_payload(
            "get_root_cause",
            {"id": 1},
            currentAppState={
                "route": "/transactions",
                "selectedTransactionId": 1,
            },
        ),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "llm"
    assert [step["action"] for step in body["steps"]] == ["find_related_events"]


def test_replan_uses_fallback_map_when_llm_fails(
    client: TestClient, headers: dict[str, dict[str, str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.replan_with_llm",
        lambda *_: (_ for _ in ()).throw(RuntimeError("LLM unavailable")),
    )
    response = client.post(
        "/intent/replan",
        headers=headers["analyst"],
        json=_payload("open_transaction", {"id": 1}),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "fallback"
    assert [step["action"] for step in body["steps"]] == [
        "navigate_to",
        "filter_transactions",
        "open_transaction",
    ]


def test_identical_failed_step_uses_fallback_instead(
    client: TestClient, headers: dict[str, dict[str, str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.replan_with_llm",
        lambda *_: _alternative_plan(("open_transaction", {"id": 1})),
    )
    response = client.post(
        "/intent/replan",
        headers=headers["analyst"],
        json=_payload("open_transaction", {"id": 1}),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "fallback"
    assert not (
        len(body["steps"]) == 1
        and body["steps"][0]["action"] == "open_transaction"
        and body["steps"][0]["params"] == {"id": 1}
    )


def test_replan_permissions_are_revalidated(
    client: TestClient, headers: dict[str, dict[str, str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.replan_with_llm",
        lambda *_: _alternative_plan(("export_report", {"id": 1})),
    )
    response = client.post(
        "/intent/replan",
        headers=headers["viewer"],
        json=_payload("get_root_cause", {"id": 1}),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "llm"
    assert body["steps"] == []
    assert body["needs_clarification"] is True
    assert "only admin" in body["clarification_question"].lower()


def test_replan_requires_authentication(client: TestClient) -> None:
    response = client.post(
        "/intent/replan",
        json=_payload("open_transaction", {"id": 1}),
    )
    assert response.status_code == 401
