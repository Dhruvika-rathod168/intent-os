from collections.abc import Generator
import time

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
def auth_headers(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/auth/login",
        json={"email": "analyst@webintentos.dev", "password": "demo123"},
    )
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _request(
    client: TestClient,
    headers: dict[str, str],
    utterance: str,
    **state_overrides,
):
    state = {
        "route": "/",
        "filters": {},
        "selectedTransactionId": None,
        "selectedProductIds": [],
        "activeReportId": None,
    }
    state.update(state_overrides)
    return client.post(
        "/intent/parse",
        headers=headers,
        json={"utterance": utterance, "currentAppState": state, "userRole": "analyst"},
    )


def test_parse_requires_authentication(client: TestClient) -> None:
    response = client.post(
        "/intent/parse",
        json={
            "utterance": "show failed transactions",
            "currentAppState": {"route": "/", "filters": {}},
            "userRole": "viewer",
        },
    )
    assert response.status_code == 401


def test_valid_llm_plan_is_returned_as_llm(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm",
        lambda *_: {
            "intent": "show failed transactions",
            "confidence": 0.91,
            "steps": [
                {
                    "action": "navigate_to",
                    "params": {"path": "/transactions"},
                    "reason": "Open transactions.",
                },
                {
                    "action": "find_failed_transactions",
                    "params": {},
                    "reason": "Filter to failed payments.",
                },
            ],
            "needs_clarification": False,
            "clarification_question": None,
            "missing_params": [],
        },
    )
    response = _request(client, auth_headers, "show failed transactions")
    assert response.status_code == 200
    assert response.json()["source"] == "llm"
    assert [step["action"] for step in response.json()["steps"]] == [
        "navigate_to",
        "find_failed_transactions",
    ]


def test_unknown_llm_action_uses_fallback(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm",
        lambda *_: {
            "intent": "show failed transactions",
            "confidence": 0.9,
            "steps": [{"action": "invented_action", "params": {}, "reason": "No."}],
            "needs_clarification": False,
        },
    )
    response = _request(client, auth_headers, "show failed transactions")
    assert response.status_code == 200
    assert response.json()["source"] == "fallback"
    assert response.json()["steps"][-1]["action"] == "find_failed_transactions"


def test_invalid_llm_params_use_fallback(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm",
        lambda *_: {
            "intent": "show failed transactions",
            "confidence": 0.9,
            "steps": [
                {
                    "action": "navigate_to",
                    "params": {"path": "/not-a-route"},
                    "reason": "Open the page.",
                }
            ],
            "needs_clarification": False,
        },
    )
    response = _request(client, auth_headers, "show failed transactions")
    assert response.status_code == 200
    assert response.json()["source"] == "fallback"


def test_invalid_llm_json_uses_fallback(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm", lambda *_: "{not json"
    )
    response = _request(client, auth_headers, "show failed transactions")
    assert response.status_code == 200
    assert response.json()["source"] == "fallback"


def test_llm_timeout_uses_fallback(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    def slow_llm(*_args):
        time.sleep(0.1)
        return {}

    monkeypatch.setattr("app.routers.intent.LLM_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr("app.routers.intent.llm_client.parse_with_llm", slow_llm)
    response = _request(client, auth_headers, "show failed transactions")
    assert response.status_code == 200
    assert response.json()["source"] == "fallback"


def test_fallback_mode_does_not_call_llm(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.routers.intent.LLM_MODE", "fallback")

    def unexpected_llm_call(*_args):
        raise AssertionError("LLM should not be called in fallback mode.")

    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm", unexpected_llm_call
    )
    response = _request(client, auth_headers, "show failed transactions")
    assert response.status_code == 200
    assert response.json()["source"] == "fallback"


@pytest.mark.parametrize(
    ("utterance", "state", "expected_actions"),
    [
        (
            "find why payment TXN-123 failed",
            {},
            ["navigate_to", "open_transaction", "get_root_cause"],
        ),
        ("show failed transactions", {}, ["navigate_to", "find_failed_transactions"]),
        ("open transaction 123", {}, ["navigate_to", "open_transaction"]),
        (
            "compare top 3 products by rating",
            {},
            ["navigate_to", "select_products", "compare_products"],
        ),
        (
            "compare the top 3 rated products",
            {},
            ["navigate_to", "select_products", "compare_products"],
        ),
        (
            "compare selected products",
            {"selectedProductIds": [3, 5]},
            ["navigate_to", "select_products", "compare_products"],
        ),
        (
            "generate a report for last month",
            {},
            ["navigate_to", "generate_report"],
        ),
        (
            "prepare a report using last month's data",
            {},
            ["navigate_to", "generate_report", "export_report"],
        ),
        (
            "export the active report",
            {"activeReportId": 7},
            ["navigate_to", "export_report"],
        ),
    ],
)
def test_fallback_rules(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
    utterance: str,
    state: dict,
    expected_actions: list[str],
) -> None:
    def unavailable(*_args):
        raise RuntimeError("LLM unavailable")

    monkeypatch.setattr("app.routers.intent.llm_client.parse_with_llm", unavailable)
    response = _request(client, auth_headers, utterance, **state)
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "fallback"
    assert [step["action"] for step in body["steps"]] == expected_actions


def test_fallback_extracts_the_latest_failed_transaction_date_range(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm",
        lambda *_: (_ for _ in ()).throw(RuntimeError("LLM unavailable")),
    )
    response = _request(
        client,
        auth_headers,
        "show failed transactions from 2099-01-01 to 2099-01-02",
    )
    assert response.status_code == 200
    assert response.json()["steps"][-1]["params"] == {
        "date_from": "2099-01-01",
        "date_to": "2099-01-02",
    }


def test_ambiguous_utterance_requests_clarification(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm",
        lambda *_: (_ for _ in ()).throw(RuntimeError("No API key")),
    )
    response = _request(client, auth_headers, "help me with this")
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "fallback"
    assert body["needs_clarification"] is True
    assert body["clarification_question"]
    assert body["missing_params"] == ["goal"]


def test_find_why_uses_selected_transaction(
    client: TestClient, auth_headers: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm",
        lambda *_: (_ for _ in ()).throw(RuntimeError("No API key")),
    )
    response = _request(
        client,
        auth_headers,
        "find why this payment failed",
        selectedTransactionId=42,
        route="/transactions",
    )
    assert response.status_code == 200
    assert [step["action"] for step in response.json()["steps"]] == [
        "open_transaction",
        "get_root_cause",
    ]


def test_force_fallback_request_does_not_call_llm(
    client: TestClient,
    auth_headers: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def unexpected_llm_call(*_args):
        raise AssertionError("LLM should not be called when fallback is forced.")

    monkeypatch.setattr(
        "app.routers.intent.llm_client.parse_with_llm", unexpected_llm_call
    )
    response = client.post(
        "/intent/parse",
        headers=auth_headers,
        json={
            "utterance": "show failed transactions",
            "currentAppState": {
                "route": "/",
                "filters": {},
                "selectedTransactionId": None,
                "selectedProductIds": [],
                "activeReportId": None,
            },
            "userRole": "analyst",
            "force_fallback": True,
        },
    )

    assert response.status_code == 200
    assert response.json()["source"] == "fallback"
