"""Boot-time demo bootstrap: safe in production, convenient in development."""

from __future__ import annotations

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.seed import DEMO_PASSWORD, bootstrap_password, ensure_people
from tests.conftest import API


def test_bootstrap_password_rules() -> None:
    dev = get_settings()
    prod = dev.model_copy(update={"app_env": "production"})
    assert bootstrap_password(dev, {}) is None
    assert bootstrap_password(dev, {"DEMO_BOOTSTRAP": "true"}) == DEMO_PASSWORD
    assert (
        bootstrap_password(dev, {"DEMO_BOOTSTRAP": "true", "DEMO_PASSWORD": "Custom-Pass-123"})
        == "Custom-Pass-123"
    )
    assert bootstrap_password(prod, {}) is None
    with pytest.raises(SystemExit):  # never a known password on a hosted instance
        bootstrap_password(prod, {"DEMO_BOOTSTRAP": "true"})
    with pytest.raises(SystemExit):
        bootstrap_password(prod, {"DEMO_BOOTSTRAP": "true", "DEMO_PASSWORD": "short"})
    assert (
        bootstrap_password(prod, {"DEMO_BOOTSTRAP": "true", "DEMO_PASSWORD": "x" * 44}) == "x" * 44
    )


async def test_bootstrap_creates_users_that_can_sign_in(client, db_session: AsyncSession) -> None:  # type: ignore[no-untyped-def]
    demo = await ensure_people(db_session, "Generated-By-Render-0123456789")
    assert len(demo.contexts) == 4
    response = await client.post(
        f"{API}/auth/login",
        json={"email": "owner@acme.demo", "password": "Generated-By-Render-0123456789"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["organization"]["slug"] == "acme-demo"
    assert response.json()["role"] == "OWNER"
    # Idempotent: a second boot keeps the existing users (and their password).
    again = await ensure_people(db_session, "A-Different-Password-98765")
    assert again.organization.id == demo.organization.id
    response = await client.post(
        f"{API}/auth/login",
        json={"email": "owner@acme.demo", "password": "Generated-By-Render-0123456789"},
    )
    assert response.status_code == 200
