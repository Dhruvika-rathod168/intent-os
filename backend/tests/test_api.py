from collections.abc import Generator
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.main import app
from app.seed import seed_database


@pytest.fixture(scope="module")
def client() -> Generator[TestClient, None, None]:
    """Reset and seed the database, then yield a FastAPI TestClient."""
    with SessionLocal() as db:
        seed_database(db)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="module")
def auth_headers(client: TestClient) -> dict[str, dict[str, str]]:
    """Return Bearer Authorization headers for viewer, analyst, and admin."""
    headers_by_role: dict[str, dict[str, str]] = {}
    for role in ("viewer", "analyst", "admin"):
        resp = client.post(
            "/auth/login",
            json={"email": f"{role}@webintentos.dev", "password": "demo123"},
        )
        assert resp.status_code == 200
        token = resp.json()["access_token"]
        headers_by_role[role] = {"Authorization": f"Bearer {token}"}
    return headers_by_role


def _assert_403(resp, expected_permission: str, expected_roles: list[str]) -> None:
    assert resp.status_code == 403
    body = resp.json()
    assert body["code"] == "PERMISSION_DENIED"
    assert body["message"]
    assert body["required_permission"] == expected_permission
    assert body["allowed_roles"] == expected_roles


def test_unauthenticated_requests_return_401(client: TestClient) -> None:
    for method, path in [
        ("GET", "/transactions"),
        ("GET", "/transactions/1"),
        ("GET", "/transactions/1/events"),
        ("GET", "/transactions/1/root-cause"),
        ("POST", "/transactions/1/refund"),
        ("GET", "/products"),
        ("POST", "/products/compare"),
        ("GET", "/reports"),
        ("POST", "/reports/generate"),
        ("GET", "/reports/1/export"),
    ]:
        resp = client.request(method, path)
        assert resp.status_code == 401
        assert resp.json()["code"] == "MISSING_TOKEN"


def test_transactions_list_and_filters(
    client: TestClient, auth_headers: dict[str, dict[str, str]]
) -> None:
    # Viewer can list transactions with basic filters (merchant, search, limit, non-failed status)
    resp = client.get(
        "/transactions",
        params={"status": "success", "limit": 10},
        headers=auth_headers["viewer"],
    )
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) == 10
    assert all(tx["status"] == "success" for tx in items)

    # Viewer is denied failed-status filter and advanced filters
    for params in [
        {"status": "failed"},
        {"min_amount": 100},
        {"max_amount": 500},
        {"date_from": "2026-01-01"},
        {"date_to": "2026-12-31"},
    ]:
        denied = client.get(
            "/transactions", params=params, headers=auth_headers["viewer"]
        )
        _assert_403(denied, "filter_advanced", ["analyst", "admin"])

    # Analyst can use failed-status + advanced filters together
    now = datetime.now(timezone.utc)
    date_from = (now - timedelta(days=30)).date().isoformat()
    date_to = now.date().isoformat()
    resp = client.get(
        "/transactions",
        params={
            "status": "failed",
            "min_amount": 100,
            "max_amount": 3000,
            "date_from": date_from,
            "date_to": date_to,
            "search": "Stripe",
            "limit": 25,
        },
        headers=auth_headers["analyst"],
    )
    assert resp.status_code == 200
    filtered = resp.json()
    assert len(filtered) >= 1
    assert all(
        tx["status"] == "failed" and 100 <= tx["amount"] <= 3000 for tx in filtered
    )


def test_transaction_detail_events_and_root_cause(
    client: TestClient, auth_headers: dict[str, dict[str, str]]
) -> None:
    # Viewer can read transaction summary
    resp = client.get("/transactions/1", headers=auth_headers["viewer"])
    assert resp.status_code == 200
    assert resp.json()["id"] == 1
    assert resp.json()["failure_code"] == "GATEWAY_TIMEOUT"

    # Viewer cannot read events or root-cause
    _assert_403(
        client.get("/transactions/1/events", headers=auth_headers["viewer"]),
        "view_failure_details",
        ["analyst", "admin"],
    )
    _assert_403(
        client.get("/transactions/1/root-cause", headers=auth_headers["viewer"]),
        "view_failure_details",
        ["analyst", "admin"],
    )

    # Analyst can read events and root-cause
    ev_resp = client.get("/transactions/1/events", headers=auth_headers["analyst"])
    assert ev_resp.status_code == 200
    events = ev_resp.json()
    assert len(events) == 4
    assert [e["type"] for e in events] == [
        "payment_initiated",
        "3ds_verified",
        "gateway_timeout",
        "retry_exhausted",
    ]

    rc_resp = client.get("/transactions/1/root-cause", headers=auth_headers["analyst"])
    assert rc_resp.status_code == 200
    rc = rc_resp.json()
    assert set(rc.keys()) == {"cause", "evidence", "suggested_resolution"}
    assert "timed out" in rc["cause"].lower()
    assert len(rc["evidence"]) == 4
    assert rc["suggested_resolution"]

    # Not found -> 404 {code: "NOT_FOUND"}
    for path in (
        "/transactions/999999",
        "/transactions/999999/events",
        "/transactions/999999/root-cause",
    ):
        nf = client.get(path, headers=auth_headers["analyst"])
        assert nf.status_code == 404
        assert nf.json()["code"] == "NOT_FOUND"


def test_refund_transaction(
    client: TestClient, auth_headers: dict[str, dict[str, str]]
) -> None:
    # Analyst and viewer cannot refund
    _assert_403(
        client.post("/transactions/1/refund", headers=auth_headers["viewer"]),
        "refund_transaction",
        ["admin"],
    )
    _assert_403(
        client.post("/transactions/1/refund", headers=auth_headers["analyst"]),
        "refund_transaction",
        ["admin"],
    )

    # Not found -> 404
    nf = client.post("/transactions/999999/refund", headers=auth_headers["admin"])
    assert nf.status_code == 404
    assert nf.json()["code"] == "NOT_FOUND"

    # Failed transaction (#1) cannot be refunded -> 422 VALIDATION_ERROR
    err = client.post("/transactions/1/refund", headers=auth_headers["admin"])
    assert err.status_code == 422
    assert err.json()["code"] == "VALIDATION_ERROR"

    # Find a success transaction and refund it
    txs = client.get(
        "/transactions",
        params={"status": "success", "limit": 1},
        headers=auth_headers["admin"],
    ).json()
    success_id = txs[0]["id"]

    ok = client.post(f"/transactions/{success_id}/refund", headers=auth_headers["admin"])
    assert ok.status_code == 200
    assert ok.json()["status"] == "refunded"

    # Refunding the same transaction again returns 422 VALIDATION_ERROR
    again = client.post(
        f"/transactions/{success_id}/refund", headers=auth_headers["admin"]
    )
    assert again.status_code == 422
    assert again.json()["code"] == "VALIDATION_ERROR"


def test_products_and_compare(
    client: TestClient, auth_headers: dict[str, dict[str, str]]
) -> None:
    resp = client.get("/products", headers=auth_headers["viewer"])
    assert resp.status_code == 200
    products = resp.json()
    assert len(products) == 12

    # Compare 2 to 4 products succeeds for viewer
    cmp_resp = client.post(
        "/products/compare",
        json={"ids": [1, 2, 3]},
        headers=auth_headers["viewer"],
    )
    assert cmp_resp.status_code == 200
    cmp_body = cmp_resp.json()
    assert [p["id"] for p in cmp_body["products"]] == [1, 2, 3]
    assert cmp_body["lowest_price_id"] == 2
    assert cmp_body["highest_rated_id"] == 2

    # Validation error for <2 or >4 ids
    for bad_ids in ([1], [1, 2, 3, 4, 5], [1, 1]):
        bad = client.post(
            "/products/compare",
            json={"ids": bad_ids},
            headers=auth_headers["viewer"],
        )
        assert bad.status_code == 422
        assert bad.json()["code"] == "VALIDATION_ERROR"

    # Missing product ID -> 404 NOT_FOUND
    nf = client.post(
        "/products/compare",
        json={"ids": [1, 999999]},
        headers=auth_headers["viewer"],
    )
    assert nf.status_code == 404
    assert nf.json()["code"] == "NOT_FOUND"


def test_reports_list_generate_and_export(
    client: TestClient, auth_headers: dict[str, dict[str, str]]
) -> None:
    # Viewer cannot view, generate, or export reports
    _assert_403(
        client.get("/reports", headers=auth_headers["viewer"]),
        "view_reports",
        ["analyst", "admin"],
    )
    _assert_403(
        client.post(
            "/reports/generate",
            json={"period": "last_30_days", "type": "summary"},
            headers=auth_headers["viewer"],
        ),
        "create_report",
        ["admin"],
    )
    _assert_403(
        client.get("/reports/1/export", headers=auth_headers["viewer"]),
        "export_report",
        ["admin"],
    )

    # Analyst can view reports, but cannot generate or export
    list_resp = client.get("/reports", headers=auth_headers["analyst"])
    assert list_resp.status_code == 200
    assert len(list_resp.json()) >= 2

    _assert_403(
        client.post(
            "/reports/generate",
            json={"period": "last_30_days", "type": "summary"},
            headers=auth_headers["analyst"],
        ),
        "create_report",
        ["admin"],
    )
    _assert_403(
        client.get("/reports/1/export", headers=auth_headers["analyst"]),
        "export_report",
        ["admin"],
    )

    # Admin can generate a report and export it as CSV
    gen_resp = client.post(
        "/reports/generate",
        json={"period": "last_30_days", "type": "failures"},
        headers=auth_headers["admin"],
    )
    assert gen_resp.status_code == 201
    report = gen_resp.json()
    assert report["period"] == "last_30_days"
    assert report["data"]["type"] == "failures"

    export_resp = client.get(
        f"/reports/{report['id']}/export", headers=auth_headers["admin"]
    )
    assert export_resp.status_code == 200
    assert export_resp.headers["content-type"].startswith("text/csv")
    assert f"report-{report['id']}.csv" in export_resp.headers["content-disposition"]
    assert "report_id,name,period,created_by,created_at,metric,value" in export_resp.text

    # Not found -> 404
    nf = client.get("/reports/999999/export", headers=auth_headers["admin"])
    assert nf.status_code == 404
    assert nf.json()["code"] == "NOT_FOUND"

    # Invalid period/type -> 422 VALIDATION_ERROR
    bad_gen = client.post(
        "/reports/generate",
        json={"period": "last_year", "type": "summary"},
        headers=auth_headers["admin"],
    )
    assert bad_gen.status_code == 422
    assert bad_gen.json()["code"] == "VALIDATION_ERROR"


def test_intent_registry_endpoint(client: TestClient) -> None:
    resp = client.get("/intent/registry")
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) == 12
    ids = {item["id"] for item in items}
    assert ids == {
        "navigate_to",
        "filter_transactions",
        "find_failed_transactions",
        "open_transaction",
        "get_root_cause",
        "find_related_events",
        "select_products",
        "compare_products",
        "generate_report",
        "export_report",
        "refund_transaction",
        "ask_clarification",
    }
    for item in items:
        expected_keys = {
            "id",
            "description",
            "params",
            "requiredPermission",
            "preconditions",
            "estimatedCost",
        }
        if item["id"] == "find_related_events":
            expected_keys.add("optional")
            assert item["optional"] is True
        assert set(item.keys()) == expected_keys
