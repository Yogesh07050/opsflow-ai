"""Small API helpers used across test modules."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Any

import httpx

from tests.conftest import API

STRONG_PASSWORD = "Str0ng-Passw0rd-123"


def unique_email(prefix: str = "user") -> str:
    # ".test" is a reserved TLD that email-validator rejects; example.com is accepted.
    return f"{prefix}-{uuid.uuid4().hex[:10]}@example.com"


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def register(
    client: httpx.AsyncClient,
    *,
    email: str | None = None,
    password: str = STRONG_PASSWORD,
    full_name: str = "Test User",
) -> dict[str, Any]:
    response = await client.post(
        f"{API}/auth/register",
        json={"email": email or unique_email(), "password": password, "full_name": full_name},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def login(
    client: httpx.AsyncClient, email: str, password: str = STRONG_PASSWORD, **extra: Any
) -> httpx.Response:
    return await client.post(
        f"{API}/auth/login", json={"email": email, "password": password, **extra}
    )


async def create_organization(
    client: httpx.AsyncClient, token: str, name: str = "Acme Corp", slug: str | None = None
) -> dict[str, Any]:
    payload: dict[str, Any] = {"name": name}
    if slug:
        payload["slug"] = slug
    response = await client.post(f"{API}/organizations", json=payload, headers=auth(token))
    assert response.status_code == 201, response.text
    return response.json()


async def switch_organization(
    client: httpx.AsyncClient, token: str, organization_id: str
) -> dict[str, Any]:
    response = await client.post(
        f"{API}/auth/switch-organization",
        json={"organization_id": organization_id},
        headers=auth(token),
    )
    assert response.status_code == 200, response.text
    return response.json()


@dataclass
class Actor:
    email: str
    user_id: str
    token: str  # access token scoped to the organisation (if any)
    refresh_token: str
    client: httpx.AsyncClient


@dataclass
class OrgFixture:
    organization: dict[str, Any]
    owner: Actor
    members: dict[str, Actor] = field(default_factory=dict)  # role -> actor

    @property
    def id(self) -> str:
        return str(self.organization["id"])


async def register_and_create_org(client: httpx.AsyncClient, name: str = "Acme Corp") -> OrgFixture:
    """Register a user, create an organisation and return an owner token scoped to it."""
    registered = await register(client, email=unique_email("owner"), full_name="Olivia Owner")
    organization = await create_organization(client, registered["access_token"], name=name)
    scoped = await switch_organization(client, registered["access_token"], organization["id"])
    owner = Actor(
        email=registered["user"]["email"],
        user_id=registered["user"]["id"],
        token=scoped["access_token"],
        refresh_token=scoped["refresh_token"],
        client=client,
    )
    return OrgFixture(organization=organization, owner=owner)


async def invite_and_join(
    org: OrgFixture, role: str, new_client: httpx.AsyncClient, *, full_name: str | None = None
) -> Actor:
    """Owner invites an address with ``role``; a fresh user registers, accepts and switches."""
    email = unique_email(role.lower())
    invite = await org.owner.client.post(
        f"{API}/organizations/members",
        json={"email": email, "role": role},
        headers=auth(org.owner.token),
    )
    assert invite.status_code == 201, invite.text
    token = invite.json()["token"]

    registered = await register(
        new_client, email=email, full_name=full_name or f"{role.title()} Person"
    )
    accepted = await new_client.post(
        f"{API}/organizations/invitations/accept",
        json={"token": token},
        headers=auth(registered["access_token"]),
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["role"] == role

    scoped = await switch_organization(new_client, registered["access_token"], org.id)
    actor = Actor(
        email=email,
        user_id=registered["user"]["id"],
        token=scoped["access_token"],
        refresh_token=scoped["refresh_token"],
        client=new_client,
    )
    org.members[role] = actor
    return actor
