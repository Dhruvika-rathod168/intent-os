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


def _login(client: TestClient, role: str) -> dict[str, str]:
    response = client.post(
        "/auth/login",
        json={"email": f"{role}@webintentos.dev", "password": "demo123"},
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_reset_is_disabled_unless_demo_mode_is_enabled(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DEMO_MODE", "false")

    response = client.post("/demo/reset", headers=_login(client, "admin"))

    assert response.status_code == 404
    assert response.json()["code"] == "DEMO_MODE_DISABLED"


def test_reset_requires_admin_role(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DEMO_MODE", "true")

    response = client.post("/demo/reset", headers=_login(client, "analyst"))

    assert response.status_code == 403
    assert response.json()["code"] == "PERMISSION_DENIED"


def test_admin_can_reset_demo_data(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("DEMO_MODE", "true")

    response = client.post("/demo/reset", headers=_login(client, "admin"))

    assert response.status_code == 200
    assert response.json()["seed"]["users"] == 3
    assert response.json()["seed"]["products"] == 12
    assert len(client.get("/products", headers=_login(client, "admin")).json()) == 12
