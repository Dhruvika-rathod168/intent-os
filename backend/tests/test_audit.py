from collections.abc import Generator
from datetime import datetime, timezone
import uuid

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
def users(client: TestClient) -> dict[str, dict[str, object]]:
    result: dict[str, dict[str, object]] = {}
    for role in ("viewer", "analyst", "admin"):
        response = client.post(
            "/auth/login",
            json={"email": f"{role}@webintentos.dev", "password": "demo123"},
        )
        body = response.json()
        result[role] = {
            "headers": {"Authorization": f"Bearer {body['access_token']}"},
            "id": body["user"]["id"],
        }
    return result


def _headers(users: dict[str, dict[str, object]], role: str) -> dict[str, str]:
    return users[role]["headers"]  # type: ignore[return-value]


def _row(
    session_id: str,
    workflow_id: str,
    *,
    status: str = "success",
    action: str = "navigate_to",
    row_type: str = "step",
) -> dict:
    if row_type == "workflow_summary":
        return {
            "session_id": session_id,
            "workflow_id": workflow_id,
            "utterance": "Open transactions",
            "step_id": None,
            "action": None,
            "params": {},
            "status": status,
            "permission_result": None,
            "verification_result": "not_run",
            "recovery_decision": None,
            "error": None,
            "duration_ms": 12,
            "row_type": row_type,
            "workflow_outcome": "success",
            "total_steps": 1,
        }
    return {
        "session_id": session_id,
        "workflow_id": workflow_id,
        "utterance": "Open transactions",
        "step_id": "step-1",
        "action": action,
        "params": {"path": "/transactions"},
        "status": status,
        "permission_result": {"result": "allowed", "reason": "Allowed by planner."},
        "verification_result": "passed",
        "recovery_decision": None,
        "error": None,
        "duration_ms": 10,
        "row_type": row_type,
        "workflow_outcome": None,
        "total_steps": None,
    }


def test_post_sets_identity_and_timestamp_from_authenticated_user(
    client: TestClient, users: dict[str, dict[str, object]]
) -> None:
    session_id = str(uuid.uuid4())
    workflow_id = str(uuid.uuid4())
    body = {
        "rows": [
            _row(session_id, workflow_id),
            _row(session_id, workflow_id, row_type="workflow_summary"),
        ]
    }
    response = client.post("/audit", headers=_headers(users, "viewer"), json=body)
    assert response.status_code == 201
    assert response.json() == {"created": 2}

    read = client.get(
        "/audit",
        headers=_headers(users, "viewer"),
        params={"workflow_id": workflow_id},
    )
    assert read.status_code == 200
    rows = read.json()
    assert len(rows) == 2
    assert {row["user_id"] for row in rows} == {users["viewer"]["id"]}
    assert {row["role"] for row in rows} == {"viewer"}
    assert all(row["timestamp"] for row in rows)


def test_client_cannot_supply_server_owned_fields(
    client: TestClient, users: dict[str, dict[str, object]]
) -> None:
    row = _row(str(uuid.uuid4()), str(uuid.uuid4()))
    row.update(
        {
            "user_id": users["admin"]["id"],
            "role": "admin",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    )
    response = client.post(
        "/audit",
        headers=_headers(users, "viewer"),
        json={"rows": [row]},
    )
    assert response.status_code == 422


def test_viewer_is_always_scoped_to_own_rows(
    client: TestClient, users: dict[str, dict[str, object]]
) -> None:
    workflow_id = str(uuid.uuid4())
    for role in ("viewer", "analyst"):
        response = client.post(
            "/audit",
            headers=_headers(users, role),
            json={"rows": [_row(str(uuid.uuid4()), workflow_id)]},
        )
        assert response.status_code == 201

    viewer_rows = client.get(
        "/audit",
        headers=_headers(users, "viewer"),
        params={"workflow_id": workflow_id, "user_id": users["analyst"]["id"]},
    )
    analyst_rows = client.get(
        "/audit",
        headers=_headers(users, "analyst"),
        params={"workflow_id": workflow_id},
    )
    assert viewer_rows.status_code == 200
    assert {row["user_id"] for row in viewer_rows.json()} == {users["viewer"]["id"]}
    assert analyst_rows.status_code == 200
    assert len(analyst_rows.json()) == 2


def test_filters_and_export_formats_require_permissions(
    client: TestClient, users: dict[str, dict[str, object]]
) -> None:
    session_id = str(uuid.uuid4())
    workflow_id = str(uuid.uuid4())
    row = _row(session_id, workflow_id, status="denied", action="export_report")
    row["permission_result"] = {
        "result": "denied",
        "reason": "Role 'viewer' lacks export permission.",
    }
    response = client.post(
        "/audit", headers=_headers(users, "viewer"), json={"rows": [row]}
    )
    assert response.status_code == 201

    filtered = client.get(
        "/audit",
        headers=_headers(users, "viewer"),
        params={
            "session_id": session_id,
            "workflow_id": workflow_id,
            "status": "denied",
            "action": "export_report",
            "date_from": datetime.now(timezone.utc).date().isoformat(),
            "date_to": datetime.now(timezone.utc).date().isoformat(),
        },
    )
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1

    denied_export = client.get(
        "/audit/export",
        headers=_headers(users, "analyst"),
        params={"format": "json", "workflow_id": workflow_id},
    )
    assert denied_export.status_code == 403

    csv_export = client.get(
        "/audit/export",
        headers=_headers(users, "admin"),
        params={"format": "csv", "workflow_id": workflow_id},
    )
    json_export = client.get(
        "/audit/export",
        headers=_headers(users, "admin"),
        params={"format": "json", "workflow_id": workflow_id},
    )
    assert csv_export.status_code == 200
    assert "text/csv" in csv_export.headers["content-type"]
    assert "permission_result" in csv_export.text
    assert json_export.status_code == 200
    assert json_export.json()[0]["workflow_id"] == workflow_id


@pytest.mark.parametrize("method", ["put", "patch", "delete"])
def test_audit_endpoints_are_append_only(
    client: TestClient,
    users: dict[str, dict[str, object]],
    method: str,
) -> None:
    response = client.request(
        method,
        "/audit",
        headers=_headers(users, "admin"),
        json={"rows": []},
    )
    assert response.status_code == 405


def test_audit_endpoints_require_authentication(client: TestClient) -> None:
    row = _row(str(uuid.uuid4()), str(uuid.uuid4()))
    assert client.post("/audit", json={"rows": [row]}).status_code == 401
    assert client.get("/audit").status_code == 401
    assert client.get("/audit/export").status_code == 401
