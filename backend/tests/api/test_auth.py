from __future__ import annotations

import uuid
from datetime import timedelta

import httpx

from app.core.security import create_access_token
from tests.conftest import API
from tests.helpers import (
    STRONG_PASSWORD,
    auth,
    create_organization,
    login,
    register,
    register_and_create_org,
    unique_email,
)


class TestRegister:
    async def test_register_returns_tokens_and_sets_cookie(self, client: httpx.AsyncClient) -> None:
        email = unique_email("New.Person").upper()
        response = await client.post(
            f"{API}/auth/register",
            json={"email": email, "password": STRONG_PASSWORD, "full_name": "  New Person "},
        )
        assert response.status_code == 201, response.text
        body = response.json()
        assert body["token_type"] == "bearer"
        assert body["access_token"]
        assert body["refresh_token"]
        assert body["organization"] is None
        assert body["role"] is None
        assert body["user"]["email"] == email.lower()
        assert body["user"]["full_name"] == "New Person"
        assert "hashed_password" not in body["user"]

        cookie = response.headers.get("set-cookie", "")
        assert "opsflow_refresh=" in cookie
        assert "HttpOnly" in cookie
        assert "Path=/api/v1/auth" in cookie

    async def test_duplicate_email_is_rejected_case_insensitively(
        self, client: httpx.AsyncClient
    ) -> None:
        email = unique_email("dup")
        await register(client, email=email)
        response = await client.post(
            f"{API}/auth/register",
            json={"email": email.upper(), "password": STRONG_PASSWORD, "full_name": "Dup"},
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "email_taken"

    async def test_weak_password_is_rejected(self, client: httpx.AsyncClient) -> None:
        response = await client.post(
            f"{API}/auth/register",
            json={"email": unique_email(), "password": "short1", "full_name": "Weak"},
        )
        assert response.status_code == 422
        body = response.json()
        assert body["error"]["code"] == "validation_error"
        assert any("password" in d["loc"] for d in body["error"]["details"])

    async def test_password_without_digit_is_rejected(self, client: httpx.AsyncClient) -> None:
        response = await client.post(
            f"{API}/auth/register",
            json={"email": unique_email(), "password": "onlyletterslonger", "full_name": "Weak"},
        )
        assert response.status_code == 422

    async def test_invalid_email_is_rejected(self, client: httpx.AsyncClient) -> None:
        response = await client.post(
            f"{API}/auth/register",
            json={"email": "not-an-email", "password": STRONG_PASSWORD, "full_name": "X"},
        )
        assert response.status_code == 422


class TestLogin:
    async def test_login_success(self, client: httpx.AsyncClient) -> None:
        email = unique_email()
        await register(client, email=email)
        response = await login(client, email)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["user"]["email"] == email
        assert body["user"]["last_login_at"] is not None

    async def test_wrong_password(self, client: httpx.AsyncClient) -> None:
        email = unique_email()
        await register(client, email=email)
        response = await login(client, email, password="Wrong-Passw0rd-999")
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "invalid_credentials"
        assert response.headers.get("www-authenticate") == "Bearer"

    async def test_unknown_email_gives_same_error(self, client: httpx.AsyncClient) -> None:
        response = await login(client, unique_email("ghost"))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "invalid_credentials"

    async def test_login_picks_default_organization(self, client: httpx.AsyncClient) -> None:
        org = await register_and_create_org(client)
        response = await login(client, org.owner.email)
        body = response.json()
        assert body["organization"]["id"] == org.id
        assert body["role"] == "OWNER"

    async def test_login_with_explicit_organization_requires_membership(
        self, client: httpx.AsyncClient
    ) -> None:
        org = await register_and_create_org(client)
        outsider = await register(client)
        response = await login(client, outsider["user"]["email"], organization_id=org.id)
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "not_a_member"


class TestMe:
    async def test_requires_token(self, client: httpx.AsyncClient) -> None:
        response = await client.get(f"{API}/auth/me")
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "not_authenticated"

    async def test_rejects_invalid_token(self, client: httpx.AsyncClient) -> None:
        response = await client.get(f"{API}/auth/me", headers=auth("garbage"))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "token_invalid"

    async def test_rejects_expired_token(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        token, _ = create_access_token(
            user_id=uuid.UUID(registered["user"]["id"]),
            organization_id=None,
            role=None,
            expires_delta=timedelta(seconds=-5),
        )
        response = await client.get(f"{API}/auth/me", headers=auth(token))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "token_expired"

    async def test_rejects_token_for_deleted_user(self, client: httpx.AsyncClient) -> None:
        token, _ = create_access_token(user_id=uuid.uuid4(), organization_id=None, role=None)
        response = await client.get(f"{API}/auth/me", headers=auth(token))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "user_not_found"

    async def test_me_without_organization(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        response = await client.get(f"{API}/auth/me", headers=auth(registered["access_token"]))
        assert response.status_code == 200
        body = response.json()
        assert body["organization"] is None
        assert body["permissions"] == []
        assert body["organizations"] == []

    async def test_me_with_organization_lists_permissions(self, client: httpx.AsyncClient) -> None:
        org = await register_and_create_org(client)
        response = await client.get(f"{API}/auth/me", headers=auth(org.owner.token))
        body = response.json()
        assert body["organization"]["id"] == org.id
        assert body["role"] == "OWNER"
        assert "organization:manage" in body["permissions"]
        assert [m["organization"]["id"] for m in body["organizations"]] == [org.id]


class TestRefreshAndLogout:
    async def test_refresh_via_cookie_rotates_token(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        first_refresh = registered["refresh_token"]

        response = await client.post(f"{API}/auth/refresh")
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["refresh_token"] != first_refresh
        assert body["access_token"]

        # The rotated-out token must no longer work ...
        reuse = await client.post(f"{API}/auth/refresh", json={"refresh_token": first_refresh})
        assert reuse.status_code == 401
        assert reuse.json()["error"]["code"] == "refresh_revoked"

        # ... and because reuse was detected, the whole family is revoked.
        after = await client.post(
            f"{API}/auth/refresh", json={"refresh_token": body["refresh_token"]}
        )
        assert after.status_code == 401

    async def test_refresh_via_body(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        client = client_factory()
        registered = await register(client)
        fresh = client_factory()  # no cookies
        response = await fresh.post(
            f"{API}/auth/refresh", json={"refresh_token": registered["refresh_token"]}
        )
        assert response.status_code == 200, response.text

    async def test_refresh_without_token(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        fresh = client_factory()
        response = await fresh.post(f"{API}/auth/refresh")
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "refresh_missing"

    async def test_refresh_with_unknown_token(self, client: httpx.AsyncClient) -> None:
        response = await client.post(
            f"{API}/auth/refresh", json={"refresh_token": "nope-nope-nope"}
        )
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "refresh_invalid"

    async def test_logout_revokes_refresh_token(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        response = await client.post(f"{API}/auth/logout")
        assert response.status_code == 204
        assert 'opsflow_refresh=""' in response.headers.get(
            "set-cookie", ""
        ) or "Max-Age=0" in response.headers.get("set-cookie", "")
        refresh = await client.post(
            f"{API}/auth/refresh", json={"refresh_token": registered["refresh_token"]}
        )
        assert refresh.status_code == 401

    async def test_logout_is_idempotent(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        fresh = client_factory()
        response = await fresh.post(f"{API}/auth/logout")
        assert response.status_code == 204

    async def test_refresh_keeps_organization_scope(self, client: httpx.AsyncClient) -> None:
        org = await register_and_create_org(client)
        response = await client.post(
            f"{API}/auth/refresh", json={"refresh_token": org.owner.refresh_token}
        )
        assert response.status_code == 200
        assert response.json()["organization"]["id"] == org.id


class TestSwitchOrganization:
    async def test_switch_requires_membership(self, client: httpx.AsyncClient) -> None:
        org = await register_and_create_org(client)
        outsider = await register(client)
        response = await client.post(
            f"{API}/auth/switch-organization",
            json={"organization_id": org.id},
            headers=auth(outsider["access_token"]),
        )
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "not_a_member"

    async def test_switch_between_two_organizations(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        token = registered["access_token"]
        first = await create_organization(client, token, name="First Org")
        second = await create_organization(client, token, name="Second Org")

        to_first = await client.post(
            f"{API}/auth/switch-organization",
            json={"organization_id": first["id"]},
            headers=auth(token),
        )
        assert to_first.json()["organization"]["id"] == first["id"]
        to_second = await client.post(
            f"{API}/auth/switch-organization",
            json={"organization_id": second["id"]},
            headers=auth(token),
        )
        assert to_second.json()["organization"]["id"] == second["id"]

        current = await client.get(
            f"{API}/organizations/current", headers=auth(to_second.json()["access_token"])
        )
        assert current.json()["id"] == second["id"]
