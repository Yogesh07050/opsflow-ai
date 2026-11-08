from __future__ import annotations

import uuid
from datetime import timedelta

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_token
from app.core.time import utcnow
from app.modules.organizations.models import OrganizationInvitation
from tests.conftest import API
from tests.helpers import (
    auth,
    create_organization,
    invite_and_join,
    register,
    register_and_create_org,
    switch_organization,
    unique_email,
)


class TestCreateOrganization:
    async def test_creator_becomes_owner(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        org = await create_organization(
            client, registered["access_token"], name="Globex Corporation"
        )
        assert org["slug"] == "globex-corporation"
        assert org["settings"] == {}
        assert org["is_active"] is True

        memberships = await client.get(
            f"{API}/organizations", headers=auth(registered["access_token"])
        )
        assert memberships.status_code == 200
        assert memberships.json()[0]["role"] == "OWNER"
        assert memberships.json()[0]["organization"]["id"] == org["id"]

        scoped = await switch_organization(client, registered["access_token"], org["id"])
        assert scoped["role"] == "OWNER"

    async def test_slug_collisions_get_a_suffix(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        first = await create_organization(client, registered["access_token"], name="Same Name")
        second = await create_organization(client, registered["access_token"], name="Same Name")
        assert first["slug"] == "same-name"
        assert second["slug"].startswith("same-name-")
        assert first["slug"] != second["slug"]

    async def test_explicit_slug_must_be_unique(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        await create_organization(
            client, registered["access_token"], name="One", slug="shared-slug"
        )
        response = await client.post(
            f"{API}/organizations",
            json={"name": "Two", "slug": "shared-slug"},
            headers=auth(registered["access_token"]),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "slug_taken"

    async def test_invalid_slug_rejected(self, client: httpx.AsyncClient) -> None:
        registered = await register(client)
        response = await client.post(
            f"{API}/organizations",
            json={"name": "Bad Slug", "slug": "Not Valid!"},
            headers=auth(registered["access_token"]),
        )
        assert response.status_code == 422

    async def test_requires_authentication(self, client: httpx.AsyncClient) -> None:
        response = await client.post(f"{API}/organizations", json={"name": "Nope"})
        assert response.status_code == 401


class TestCurrentOrganization:
    async def test_token_without_org_cannot_access_org_endpoints(
        self, client: httpx.AsyncClient
    ) -> None:
        registered = await register(client)
        response = await client.get(
            f"{API}/organizations/current", headers=auth(registered["access_token"])
        )
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "no_active_organization"

    async def test_owner_can_update(self, client: httpx.AsyncClient) -> None:
        org = await register_and_create_org(client)
        response = await client.patch(
            f"{API}/organizations/current",
            json={"name": "Renamed Inc", "settings": {"currency": "USD"}},
            headers=auth(org.owner.token),
        )
        assert response.status_code == 200, response.text
        assert response.json()["name"] == "Renamed Inc"
        assert response.json()["settings"] == {"currency": "USD"}

    async def test_employee_cannot_update(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        employee = await invite_and_join(org, "EMPLOYEE", client_factory())
        response = await employee.client.patch(
            f"{API}/organizations/current", json={"name": "Hijacked"}, headers=auth(employee.token)
        )
        assert response.status_code == 403
        body = response.json()
        assert body["error"]["code"] == "insufficient_permissions"
        assert body["error"]["details"]["missing"] == ["organization:manage"]

    async def test_summary_counts_members_and_invitations(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        await invite_and_join(org, "MANAGER", client_factory())
        await invite_and_join(org, "EMPLOYEE", client_factory())
        await org.owner.client.post(
            f"{API}/organizations/members",
            json={"email": unique_email("pending"), "role": "EMPLOYEE"},
            headers=auth(org.owner.token),
        )
        response = await org.owner.client.get(
            f"{API}/organizations/current/summary", headers=auth(org.owner.token)
        )
        assert response.status_code == 200
        body = response.json()
        assert body["members_total"] == 3
        assert body["members_by_role"] == {"OWNER": 1, "ADMIN": 0, "MANAGER": 1, "EMPLOYEE": 1}
        assert body["pending_invitations"] == 1


class TestInvitations:
    async def test_owner_invites_and_user_accepts(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        email = unique_email("invitee")
        invite = await org.owner.client.post(
            f"{API}/organizations/members",
            json={"email": email.upper(), "role": "MANAGER"},
            headers=auth(org.owner.token),
        )
        assert invite.status_code == 201, invite.text
        body = invite.json()
        assert body["email"] == email
        assert body["status"] == "PENDING"
        assert body["token"]
        assert body["accept_url"].endswith(f"/invitations/{body['token']}")
        assert body["invited_by"]["id"] == org.owner.user_id

        # Public preview works without authentication.
        preview = await client_factory().get(
            f"{API}/organizations/invitations/{body['token']}/preview"
        )
        assert preview.status_code == 200
        assert preview.json()["organization"]["id"] == org.id
        assert preview.json()["role"] == "MANAGER"

        invitee_client = client_factory()
        registered = await register(invitee_client, email=email)
        accepted = await invitee_client.post(
            f"{API}/organizations/invitations/accept",
            json={"token": body["token"]},
            headers=auth(registered["access_token"]),
        )
        assert accepted.status_code == 200, accepted.text
        assert accepted.json()["role"] == "MANAGER"
        assert accepted.json()["organization"]["id"] == org.id

        members = await org.owner.client.get(
            f"{API}/organizations/members", headers=auth(org.owner.token)
        )
        emails = {m["user"]["email"]: m for m in members.json()["items"]}
        assert emails[email]["role"] == "MANAGER"
        assert emails[email]["invited_by"]["id"] == org.owner.user_id
        assert members.json()["total"] == 2

        # Accepting a second time is rejected.
        again = await invitee_client.post(
            f"{API}/organizations/invitations/accept",
            json={"token": body["token"]},
            headers=auth(registered["access_token"]),
        )
        assert again.status_code == 409
        assert again.json()["error"]["code"] == "invitation_used"

    async def test_admin_cannot_invite(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        admin = await invite_and_join(org, "ADMIN", client_factory())
        response = await admin.client.post(
            f"{API}/organizations/members",
            json={"email": unique_email(), "role": "EMPLOYEE"},
            headers=auth(admin.token),
        )
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "insufficient_permissions"

    async def test_cannot_invite_existing_member(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        response = await org.owner.client.post(
            f"{API}/organizations/members",
            json={"email": org.owner.email, "role": "ADMIN"},
            headers=auth(org.owner.token),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "already_member"

    async def test_duplicate_pending_invitation_rejected(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        email = unique_email()
        first = await org.owner.client.post(
            f"{API}/organizations/members",
            json={"email": email, "role": "EMPLOYEE"},
            headers=auth(org.owner.token),
        )
        assert first.status_code == 201
        second = await org.owner.client.post(
            f"{API}/organizations/members",
            json={"email": email, "role": "MANAGER"},
            headers=auth(org.owner.token),
        )
        assert second.status_code == 409
        assert second.json()["error"]["code"] == "invitation_pending"

    async def test_accept_with_different_email_is_forbidden(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        invite = await org.owner.client.post(
            f"{API}/organizations/members",
            json={"email": unique_email("intended"), "role": "EMPLOYEE"},
            headers=auth(org.owner.token),
        )
        other_client = client_factory()
        other = await register(other_client)
        response = await other_client.post(
            f"{API}/organizations/invitations/accept",
            json={"token": invite.json()["token"]},
            headers=auth(other["access_token"]),
        )
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "invitation_email_mismatch"

    async def test_revoked_invitation_cannot_be_accepted(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        email = unique_email()
        invite = await org.owner.client.post(
            f"{API}/organizations/members",
            json={"email": email, "role": "EMPLOYEE"},
            headers=auth(org.owner.token),
        )
        revoke = await org.owner.client.delete(
            f"{API}/organizations/invitations/{invite.json()['id']}", headers=auth(org.owner.token)
        )
        assert revoke.status_code == 204

        listing = await org.owner.client.get(
            f"{API}/organizations/invitations",
            params={"status": "REVOKED"},
            headers=auth(org.owner.token),
        )
        assert [i["id"] for i in listing.json()["items"]] == [invite.json()["id"]]

        invitee_client = client_factory()
        registered = await register(invitee_client, email=email)
        response = await invitee_client.post(
            f"{API}/organizations/invitations/accept",
            json={"token": invite.json()["token"]},
            headers=auth(registered["access_token"]),
        )
        assert response.status_code == 410
        assert response.json()["error"]["code"] == "invitation_revoked"

    async def test_expired_invitation_cannot_be_accepted(
        self, client_factory, db_session: AsyncSession
    ) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        email = unique_email()
        invite = await org.owner.client.post(
            f"{API}/organizations/members",
            json={"email": email, "role": "EMPLOYEE"},
            headers=auth(org.owner.token),
        )
        token = invite.json()["token"]
        await db_session.execute(
            update(OrganizationInvitation)
            .where(OrganizationInvitation.token_hash == hash_token(token))
            .values(expires_at=utcnow() - timedelta(minutes=1))
        )
        await db_session.commit()

        invitee_client = client_factory()
        registered = await register(invitee_client, email=email)
        response = await invitee_client.post(
            f"{API}/organizations/invitations/accept",
            json={"token": token},
            headers=auth(registered["access_token"]),
        )
        assert response.status_code == 410
        assert response.json()["error"]["code"] == "invitation_expired"
        stored = (
            await db_session.execute(
                select(OrganizationInvitation).where(
                    OrganizationInvitation.token_hash == hash_token(token)
                )
            )
        ).scalar_one()
        assert stored.status.value == "EXPIRED"

    async def test_unknown_invitation_token(self, client: httpx.AsyncClient) -> None:
        response = await client.get(f"{API}/organizations/invitations/{'x' * 40}/preview")
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "invitation_not_found"


class TestMemberManagement:
    async def test_owner_changes_role(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        employee = await invite_and_join(org, "EMPLOYEE", client_factory())
        members = (
            await org.owner.client.get(
                f"{API}/organizations/members", headers=auth(org.owner.token)
            )
        ).json()
        member_id = next(m["id"] for m in members["items"] if m["user"]["id"] == employee.user_id)

        response = await org.owner.client.patch(
            f"{API}/organizations/members/{member_id}",
            json={"role": "MANAGER"},
            headers=auth(org.owner.token),
        )
        assert response.status_code == 200, response.text
        assert response.json()["role"] == "MANAGER"

        # The promoted user's next request reflects the new role (membership is authoritative).
        me = await employee.client.get(f"{API}/auth/me", headers=auth(employee.token))
        assert me.json()["role"] == "MANAGER"
        assert "approvals:decide" in me.json()["permissions"]

    async def test_last_owner_cannot_be_demoted_or_removed(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        members = (
            await org.owner.client.get(
                f"{API}/organizations/members", headers=auth(org.owner.token)
            )
        ).json()
        owner_member_id = members["items"][0]["id"]

        demote = await org.owner.client.patch(
            f"{API}/organizations/members/{owner_member_id}",
            json={"role": "ADMIN"},
            headers=auth(org.owner.token),
        )
        assert demote.status_code == 409
        assert demote.json()["error"]["code"] == "last_owner"

        remove = await org.owner.client.delete(
            f"{API}/organizations/members/{owner_member_id}", headers=auth(org.owner.token)
        )
        assert remove.status_code == 409
        assert remove.json()["error"]["code"] == "last_owner"

    async def test_second_owner_allows_demotion(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        await invite_and_join(org, "OWNER", client_factory())
        members = (
            await org.owner.client.get(
                f"{API}/organizations/members", headers=auth(org.owner.token)
            )
        ).json()
        original = next(m["id"] for m in members["items"] if m["user"]["id"] == org.owner.user_id)
        response = await org.owner.client.patch(
            f"{API}/organizations/members/{original}",
            json={"role": "ADMIN"},
            headers=auth(org.owner.token),
        )
        assert response.status_code == 200
        assert response.json()["role"] == "ADMIN"

    async def test_removed_member_loses_access_immediately(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        employee = await invite_and_join(org, "EMPLOYEE", client_factory())
        members = (
            await org.owner.client.get(
                f"{API}/organizations/members", headers=auth(org.owner.token)
            )
        ).json()
        member_id = next(m["id"] for m in members["items"] if m["user"]["id"] == employee.user_id)

        removed = await org.owner.client.delete(
            f"{API}/organizations/members/{member_id}", headers=auth(org.owner.token)
        )
        assert removed.status_code == 204

        # Their still-valid access token no longer grants organisation access ...
        blocked = await employee.client.get(
            f"{API}/organizations/current", headers=auth(employee.token)
        )
        assert blocked.status_code == 403
        assert blocked.json()["error"]["code"] == "not_a_member"

        # ... and refreshing falls back to "no organisation" rather than failing.
        refreshed = await employee.client.post(
            f"{API}/auth/refresh", json={"refresh_token": employee.refresh_token}
        )
        assert refreshed.status_code == 200
        assert refreshed.json()["organization"] is None

    async def test_manager_cannot_manage_members(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        manager = await invite_and_join(org, "MANAGER", client_factory())
        members = (
            await manager.client.get(f"{API}/organizations/members", headers=auth(manager.token))
        ).json()
        assert members["total"] == 2  # managers may view the directory
        target = members["items"][0]["id"]
        response = await manager.client.patch(
            f"{API}/organizations/members/{target}",
            json={"role": "EMPLOYEE"},
            headers=auth(manager.token),
        )
        assert response.status_code == 403

    async def test_unknown_member(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        response = await org.owner.client.patch(
            f"{API}/organizations/members/{uuid.uuid4()}",
            json={"role": "ADMIN"},
            headers=auth(org.owner.token),
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "member_not_found"

    async def test_member_search_and_pagination(self, client_factory) -> None:  # type: ignore[no-untyped-def]
        org = await register_and_create_org(client_factory())
        await invite_and_join(org, "EMPLOYEE", client_factory(), full_name="Zelda Searchable")
        await invite_and_join(org, "MANAGER", client_factory(), full_name="Yannick Other")

        page = await org.owner.client.get(
            f"{API}/organizations/members",
            params={"page": 1, "page_size": 2},
            headers=auth(org.owner.token),
        )
        assert page.json()["total"] == 3
        assert page.json()["pages"] == 2
        assert len(page.json()["items"]) == 2

        search = await org.owner.client.get(
            f"{API}/organizations/members",
            params={"search": "zelda"},
            headers=auth(org.owner.token),
        )
        assert [m["user"]["full_name"] for m in search.json()["items"]] == ["Zelda Searchable"]
