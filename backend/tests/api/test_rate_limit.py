"""Credential endpoints are throttled per IP and per account."""

from __future__ import annotations

from collections.abc import Iterator

import pytest

from app.core.config import get_settings
from app.core.rate_limit import MemoryRateLimitBackend, set_rate_limit_backend
from tests.conftest import API
from tests.helpers import STRONG_PASSWORD, register, unique_email


@pytest.fixture
def throttled() -> Iterator[MemoryRateLimitBackend]:
    settings = get_settings()
    backend = MemoryRateLimitBackend()
    set_rate_limit_backend(backend)
    previous = (
        settings.rate_limit_enabled,
        settings.auth_rate_limit_per_ip,
        settings.login_rate_limit_per_account,
        settings.register_rate_limit_per_ip,
    )
    settings.rate_limit_enabled = True
    settings.auth_rate_limit_per_ip = (100, 60)
    settings.login_rate_limit_per_account = (3, 900)
    settings.register_rate_limit_per_ip = (2, 3600)
    try:
        yield backend
    finally:
        (
            settings.rate_limit_enabled,
            settings.auth_rate_limit_per_ip,
            settings.login_rate_limit_per_account,
            settings.register_rate_limit_per_ip,
        ) = previous
        set_rate_limit_backend(None)


async def test_login_attempts_per_account_are_limited(client, throttled) -> None:  # type: ignore[no-untyped-def]
    throttled_settings = get_settings()
    throttled_settings.register_rate_limit_per_ip = (100, 3600)
    registered = await register(client, email=unique_email("victim"))
    email = registered["user"]["email"]

    for _ in range(3):
        wrong = await client.post(
            f"{API}/auth/login", json={"email": email, "password": "wrong-password-1"}
        )
        assert wrong.status_code == 401

    blocked = await client.post(
        f"{API}/auth/login", json={"email": email, "password": STRONG_PASSWORD}
    )
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "rate_limited"
    assert int(blocked.headers["Retry-After"]) >= 1
    assert blocked.json()["error"]["details"]["retry_after_seconds"] >= 1

    # Other accounts from the same client are unaffected (per-IP limit is generous here).
    other = await register(client, email=unique_email("other"))
    ok = await client.post(
        f"{API}/auth/login", json={"email": other["user"]["email"], "password": STRONG_PASSWORD}
    )
    assert ok.status_code == 200

    # Resetting the window lets the victim back in.
    throttled.reset()
    again = await client.post(
        f"{API}/auth/login", json={"email": email, "password": STRONG_PASSWORD}
    )
    assert again.status_code == 200


async def test_registrations_per_ip_are_limited(client, throttled) -> None:  # type: ignore[no-untyped-def]
    await register(client, email=unique_email("a"))
    await register(client, email=unique_email("b"))
    third = await client.post(
        f"{API}/auth/register",
        json={"email": unique_email("c"), "password": STRONG_PASSWORD, "full_name": "Too Many"},
    )
    assert third.status_code == 429
    assert third.json()["error"]["code"] == "rate_limited"


async def test_forwarded_ip_header_is_used_for_the_bucket(client, throttled) -> None:  # type: ignore[no-untyped-def]
    for index in range(2):
        response = await client.post(
            f"{API}/auth/register",
            json={
                "email": unique_email(f"x{index}"),
                "password": STRONG_PASSWORD,
                "full_name": "X",
            },
            headers={"X-Forwarded-For": "203.0.113.7"},
        )
        assert response.status_code == 201
    blocked = await client.post(
        f"{API}/auth/register",
        json={"email": unique_email("x3"), "password": STRONG_PASSWORD, "full_name": "X"},
        headers={"X-Forwarded-For": "203.0.113.7"},
    )
    assert blocked.status_code == 429
    different_ip = await client.post(
        f"{API}/auth/register",
        json={"email": unique_email("y"), "password": STRONG_PASSWORD, "full_name": "Y"},
        headers={"X-Forwarded-For": "203.0.113.8"},
    )
    assert different_ip.status_code == 201
