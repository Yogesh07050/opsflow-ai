from __future__ import annotations

from tests.conftest import API
from tests.helpers import auth, invite_and_join, login, register_and_create_org


async def test_owner_sees_organization_events_newest_first(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    employee = await invite_and_join(org, "EMPLOYEE", client_factory())

    response = await org.owner.client.get(f"{API}/audit-logs", headers=auth(org.owner.token))
    assert response.status_code == 200
    body = response.json()
    types = [entry["event_type"] for entry in body["items"]]

    assert "organization.created" in types
    assert "organization.member_invited" in types
    assert "organization.invitation_accepted" in types
    assert "user.switched_organization" in types
    # Newest first.
    created = [entry["created_at"] for entry in body["items"]]
    assert created == sorted(created, reverse=True)

    accepted = next(
        e for e in body["items"] if e["event_type"] == "organization.invitation_accepted"
    )
    assert accepted["actor"]["id"] == employee.user_id
    assert accepted["details"]["role"] == "EMPLOYEE"


async def test_employee_only_sees_their_own_events(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    employee = await invite_and_join(org, "EMPLOYEE", client_factory())
    await login(employee.client, employee.email)

    response = await employee.client.get(f"{API}/audit-logs", headers=auth(employee.token))
    assert response.status_code == 200
    items = response.json()["items"]
    assert items, "employee should see at least their own events"
    assert all(entry["actor"]["id"] == employee.user_id for entry in items)
    assert "organization.created" not in {entry["event_type"] for entry in items}

    # Asking for another actor explicitly is silently narrowed to self.
    forced = await employee.client.get(
        f"{API}/audit-logs",
        params={"actor_user_id": org.owner.user_id},
        headers=auth(employee.token),
    )
    assert all(entry["actor"]["id"] == employee.user_id for entry in forced.json()["items"])


async def test_filters(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    response = await org.owner.client.get(
        f"{API}/audit-logs",
        params={"event_type": "organization.created"},
        headers=auth(org.owner.token),
    )
    items = response.json()["items"]
    assert len(items) == 1
    assert items[0]["entity_type"] == "organization"
    assert items[0]["entity_id"] == org.id

    by_entity = await org.owner.client.get(
        f"{API}/audit-logs",
        params={"entity_type": "organization", "entity_id": org.id},
        headers=auth(org.owner.token),
    )
    assert by_entity.json()["total"] >= 1


async def test_failed_login_is_recorded_without_secrets(client_factory) -> None:  # type: ignore[no-untyped-def]
    org = await register_and_create_org(client_factory())
    failed = await login(org.owner.client, org.owner.email, password="Definitely-Wrong-123")
    assert failed.status_code == 401

    # Failed logins have no organisation context, so they are not in the tenant trail ...
    response = await org.owner.client.get(
        f"{API}/audit-logs",
        params={"event_type": "user.login_failed"},
        headers=auth(org.owner.token),
    )
    assert response.json()["total"] == 0

    # ... but a successful login is, and carries no password.
    ok = await login(org.owner.client, org.owner.email)
    assert ok.status_code == 200
    logins = await org.owner.client.get(
        f"{API}/audit-logs", params={"event_type": "user.logged_in"}, headers=auth(org.owner.token)
    )
    assert logins.json()["total"] >= 1
    for entry in logins.json()["items"]:
        assert entry["organization_id"] == org.id
        assert "password" not in entry["details"]
