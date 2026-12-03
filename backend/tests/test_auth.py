from collections.abc import Generator
import pytest
from fastapi import Depends
from fastapi.testclient import TestClient

from app.auth import PERMISSIONS, require_permission
from app.db import SessionLocal
from app.main import app
from app.models import User
from app.seed import seed_database


@app.get("/_test/analyst-only")
def _test_analyst_route(
    current_user: User = Depends(require_permission("view_failure_details")),
) -> dict[str, str]:
    """Temporary test-only route requiring an analyst permission."""
    return {"status": "allowed", "role": current_user.role}


@app.get("/_test/admin-only")
def _test_admin_route(
    current_user: User = Depends(require_permission("refund_transaction")),
) -> dict[str, str]:
    """Temporary test-only route requiring an admin permission."""
    return {"status": "allowed", "role": current_user.role}


@pytest.fixture(scope="module")
def client() -> Generator[TestClient, None, None]:
    """Ensure database is seeded and provide a FastAPI TestClient."""
    with SessionLocal() as db:
        seed_database(db)
    with TestClient(app) as test_client:
        yield test_client


def _login(client: TestClient, email: str, password: str = "demo123") -> tuple[int, dict]:
    resp = client.post("/auth/login", json={"email": email, "password": password})
    return resp.status_code, resp.json()


@pytest.mark.parametrize(
    ("role", "email"),
    [
        ("viewer", "viewer@webintentos.dev"),
        ("analyst", "analyst@webintentos.dev"),
        ("admin", "admin@webintentos.dev"),
    ],
)
def test_login_succeeds_for_demo_users(
    client: TestClient, role: str, email: str
) -> None:
    status_code, body = _login(client, email)
    assert status_code == 200
    assert isinstance(body.get("access_token"), str) and len(body["access_token"]) > 10
    assert body["token_type"] == "bearer"
    assert body["user"]["email"] == email
    assert body["user"]["role"] == role


def test_login_wrong_password_returns_401(client: TestClient) -> None:
    status_code, body = _login(client, "analyst@webintentos.dev", password="wrong-password")
    assert status_code == 401
    assert set(body.keys()) == {"code", "message"}
    assert body["code"] == "INVALID_CREDENTIALS"
    assert body["message"]


@pytest.mark.parametrize(
    ("role", "email"),
    [
        ("viewer", "viewer@webintentos.dev"),
        ("analyst", "analyst@webintentos.dev"),
        ("admin", "admin@webintentos.dev"),
    ],
)
def test_auth_me_valid_token(client: TestClient, role: str, email: str) -> None:
    _, login_body = _login(client, email)
    token = login_body["access_token"]

    resp = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200
    me = resp.json()
    assert me["email"] == email
    assert me["role"] == role
    assert set(me["permissions"]) == PERMISSIONS[role]


def test_auth_me_missing_or_invalid_token_returns_401(client: TestClient) -> None:
    missing_resp = client.get("/auth/me")
    assert missing_resp.status_code == 401
    missing_body = missing_resp.json()
    assert set(missing_body.keys()) == {"code", "message"}
    assert missing_body["code"] == "MISSING_TOKEN"

    invalid_resp = client.get(
        "/auth/me", headers={"Authorization": "Bearer not.a.valid.jwt"}
    )
    assert invalid_resp.status_code == 401
    invalid_body = invalid_resp.json()
    assert set(invalid_body.keys()) == {"code", "message"}
    assert invalid_body["code"] == "INVALID_TOKEN"


def test_permissions_map_matches_spec() -> None:
    expected_viewer = {"view_transactions", "view_products", "compare_products"}
    expected_analyst = expected_viewer | {
        "view_failure_details",
        "filter_advanced",
        "view_reports",
    }
    expected_admin = expected_analyst | {
        "export_report",
        "refund_transaction",
        "create_report",
    }

    assert set(PERMISSIONS.keys()) == {"viewer", "analyst", "admin"}
    assert PERMISSIONS["viewer"] == expected_viewer
    assert PERMISSIONS["analyst"] == expected_analyst
    assert PERMISSIONS["admin"] == expected_admin


def test_require_permission_enforces_roles(client: TestClient) -> None:
    tokens = {
        role: _login(client, f"{role}@webintentos.dev")[1]["access_token"]
        for role in ("viewer", "analyst", "admin")
    }

    # Viewer calling analyst-only route -> 403 {code, message, required_permission, allowed_roles}
    resp = client.get(
        "/_test/analyst-only",
        headers={"Authorization": f"Bearer {tokens['viewer']}"},
    )
    assert resp.status_code == 403
    body = resp.json()
    assert set(body.keys()) == {"code", "message", "required_permission", "allowed_roles"}
    assert body["code"] == "PERMISSION_DENIED"
    assert body["required_permission"] == "view_failure_details"
    assert body["allowed_roles"] == ["analyst", "admin"]

    # Viewer calling admin-only route -> 403 {code, message, required_permission, allowed_roles}
    resp = client.get(
        "/_test/admin-only",
        headers={"Authorization": f"Bearer {tokens['viewer']}"},
    )
    assert resp.status_code == 403
    body = resp.json()
    assert set(body.keys()) == {"code", "message", "required_permission", "allowed_roles"}
    assert body["code"] == "PERMISSION_DENIED"
    assert body["required_permission"] == "refund_transaction"
    assert body["allowed_roles"] == ["admin"]

    # Analyst allowed on analyst route, forbidden on admin route
    resp = client.get(
        "/_test/analyst-only",
        headers={"Authorization": f"Bearer {tokens['analyst']}"},
    )
    assert resp.status_code == 200
    assert resp.json() == {"status": "allowed", "role": "analyst"}

    resp = client.get(
        "/_test/admin-only",
        headers={"Authorization": f"Bearer {tokens['analyst']}"},
    )
    assert resp.status_code == 403

    # Admin allowed on both analyst and admin routes
    for path in ("/_test/analyst-only", "/_test/admin-only"):
        resp = client.get(
            path,
            headers={"Authorization": f"Bearer {tokens['admin']}"},
        )
        assert resp.status_code == 200
        assert resp.json() == {"status": "allowed", "role": "admin"}
