"""Cross-organisation isolation: a tenant must never see or touch another tenant's data."""

from __future__ import annotations

import uuid

from app.core.security import create_access_token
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


async def test_members_are_scoped_to_the_active_organization(client_factory) -> None:  # type: ignore[no-untyped-def]
    org_a = await register_and_create_org(client_factory(), name="Org A")
    org_b = await register_and_create_org(client_factory(), name="Org B")
    await invite_and_join(org_a, "EMPLOYEE", client_factory())
    await invite_and_join(org_b, "MANAGER", client_factory())
    await invite_and_join(org_b, "EMPLOYEE", client_factory())

    members_a = (
        await org_a.owner.client.get(
            f"{API}/organizations/members", headers=auth(org_a.owner.token)
        )
    ).json()
    members_b = (
        await org_b.owner.client.get(
            f"{API}/organizations/members", headers=auth(org_b.owner.token)
        )
    ).json()

    assert members_a["total"] == 2
    assert members_b["total"] == 3
    ids_a = {m["user"]["id"] for m in members_a["items"]}
    ids_b = {m["user"]["id"] for m in members_b["items"]}
    assert ids_a.isdisjoint(ids_b)


async def test_cannot_modify_members_of_another_organization(client_factory) -> None:  # type: ignore[no-untyped-def]
    org_a = await register_and_create_org(client_factory(), name="Org A")
    org_b = await register_and_create_org(client_factory(), name="Org B")
    await invite_and_join(org_b, "EMPLOYEE", client_factory())
    members_b = (
        await org_b.owner.client.get(
            f"{API}/organizations/members", headers=auth(org_b.owner.token)
        )
    ).json()
    foreign_member_id = members_b["items"][-1]["id"]

    change = await org_a.owner.client.patch(
        f"{API}/organizations/members/{foreign_member_id}",
        json={"role": "OWNER"},
        headers=auth(org_a.owner.token),
    )
    assert change.status_code == 404

    remove = await org_a.owner.client.delete(
        f"{API}/organizations/members/{foreign_member_id}", headers=auth(org_a.owner.token)
    )
    assert remove.status_code == 404

    # Unchanged in org B.
    still = (
        await org_b.owner.client.get(
            f"{API}/organizations/members", headers=auth(org_b.owner.token)
        )
    ).json()
    assert still["total"] == 2


async def test_cannot_revoke_another_organizations_invitation(client_factory) -> None:  # type: ignore[no-untyped-def]
    org_a = await register_and_create_org(client_factory(), name="Org A")
    org_b = await register_and_create_org(client_factory(), name="Org B")
    invite_b = await org_b.owner.client.post(
        f"{API}/organizations/members",
        json={"email": unique_email(), "role": "EMPLOYEE"},
        headers=auth(org_b.owner.token),
    )
    response = await org_a.owner.client.delete(
        f"{API}/organizations/invitations/{invite_b.json()['id']}", headers=auth(org_a.owner.token)
    )
    assert response.status_code == 404

    listing_a = await org_a.owner.client.get(
        f"{API}/organizations/invitations", headers=auth(org_a.owner.token)
    )
    assert listing_a.json()["total"] == 0
    listing_b = await org_b.owner.client.get(
        f"{API}/organizations/invitations", headers=auth(org_b.owner.token)
    )
    assert listing_b.json()["total"] == 1


async def test_audit_logs_are_scoped(client_factory) -> None:  # type: ignore[no-untyped-def]
    org_a = await register_and_create_org(client_factory(), name="Org A")
    org_b = await register_and_create_org(client_factory(), name="Org B")
    logs_a = (
        await org_a.owner.client.get(f"{API}/audit-logs", headers=auth(org_a.owner.token))
    ).json()
    logs_b = (
        await org_b.owner.client.get(f"{API}/audit-logs", headers=auth(org_b.owner.token))
    ).json()
    assert all(entry["organization_id"] == org_a.id for entry in logs_a["items"])
    assert all(entry["organization_id"] == org_b.id for entry in logs_b["items"])
    assert logs_a["total"] > 0 and logs_b["total"] > 0


async def test_user_in_two_organizations_sees_only_the_active_one(client_factory) -> None:  # type: ignore[no-untyped-def]
    client = client_factory()
    registered = await register(client)
    token = registered["access_token"]
    org_a = await create_organization(client, token, name="Alpha")
    org_b = await create_organization(client, token, name="Beta")

    scoped_a = await switch_organization(client, token, org_a["id"])
    scoped_b = await switch_organization(client, token, org_b["id"])

    current_a = await client.get(
        f"{API}/organizations/current", headers=auth(scoped_a["access_token"])
    )
    current_b = await client.get(
        f"{API}/organizations/current", headers=auth(scoped_b["access_token"])
    )
    assert current_a.json()["id"] == org_a["id"]
    assert current_b.json()["id"] == org_b["id"]

    summary_a = await client.get(
        f"{API}/organizations/current/summary", headers=auth(scoped_a["access_token"])
    )
    assert summary_a.json()["members_total"] == 1


async def test_forged_org_claim_without_membership_is_rejected(client_factory) -> None:  # type: ignore[no-untyped-def]
    org_b = await register_and_create_org(client_factory(), name="Org B")
    outsider_client = client_factory()
    outsider = await register(outsider_client)
    # A token minted for the outsider but claiming org B (as if the secret had leaked).
    forged, _ = create_access_token(
        user_id=uuid.UUID(outsider["user"]["id"]), organization_id=uuid.UUID(org_b.id), role="OWNER"
    )
    response = await outsider_client.get(f"{API}/organizations/members", headers=auth(forged))
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "not_a_member"
