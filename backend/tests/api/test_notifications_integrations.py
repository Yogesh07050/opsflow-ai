"""In-app notifications, signed webhooks (outbound + inbound) and SMTP integrations."""

from __future__ import annotations

import json
import socket
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

import httpx
import pytest

from app.modules.integrations.webhooks import (
    DELIVERY_HEADER,
    EVENT_HEADER,
    SIGNATURE_HEADER,
    TIMESTAMP_HEADER,
    emit_event,
    set_http_client_factory,
    sign_payload,
    verify_signature,
)
from tests.conftest import API
from tests.flows import approve, create_purchase, pending_approvals, setup_team, timeline
from tests.helpers import auth

SECRET = "whsec_test_0123456789"


@dataclass
class WebhookSink:
    requests: list[httpx.Request] = field(default_factory=list)
    status_code: int = 200
    raise_error: bool = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.raise_error:
            raise httpx.ConnectError("connection refused", request=request)
        return httpx.Response(self.status_code, json={"ok": self.status_code < 300})

    def bodies(self, event: str) -> list[dict]:  # type: ignore[type-arg]
        return [json.loads(r.content) for r in self.requests if r.headers[EVENT_HEADER] == event]


@pytest.fixture
async def sink() -> AsyncIterator[WebhookSink]:
    sink = WebhookSink()
    set_http_client_factory(lambda: httpx.AsyncClient(transport=httpx.MockTransport(sink.handler)))
    yield sink
    set_http_client_factory(None)


def _closed_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return int(probe.getsockname()[1])


async def _create_webhook(team, **config_overrides):  # type: ignore[no-untyped-def]
    config = {
        "url": "https://partner.example.com/hooks/opsflow",
        "events": [
            "request.submitted",
            "request.completed",
            "approval.requested",
            "approval.decided",
            "integration.test",
        ],
        "accept_inbound": True,
        **config_overrides,
    }
    response = await team.owner.client.post(
        f"{API}/integrations",
        json={"kind": "WEBHOOK", "name": "Partner ERP", "config": config, "secret": SECRET},
        headers=auth(team.owner.token),
    )
    assert response.status_code == 201, response.text
    return response.json()


# ── Notifications ────────────────────────────────────────────────────────────


async def test_notification_inbox_read_state_and_isolation(client_factory) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    await create_purchase(team.employee, submit=True)

    unread = await team.manager.client.get(
        f"{API}/notifications/unread-count", headers=auth(team.manager.token)
    )
    assert unread.json() == {"unread": 1}
    inbox = await team.manager.client.get(
        f"{API}/notifications", params={"unread_only": "true"}, headers=auth(team.manager.token)
    )
    notification = inbox.json()["items"][0]
    assert notification["kind"] == "approval_requested"
    assert notification["read_at"] is None
    assert notification["request_id"]
    assert notification["email_status"] == "skipped"  # no SMTP relay in tests

    # Someone else cannot mark it read.
    denied = await team.employee.client.post(
        f"{API}/notifications/{notification['id']}/read", headers=auth(team.employee.token)
    )
    assert denied.status_code == 404

    read = await team.manager.client.post(
        f"{API}/notifications/{notification['id']}/read", headers=auth(team.manager.token)
    )
    assert read.status_code == 200, read.text
    assert read.json()["read_at"] is not None
    assert (
        await team.manager.client.get(
            f"{API}/notifications/unread-count", headers=auth(team.manager.token)
        )
    ).json() == {"unread": 0}

    await create_purchase(team.employee, amount="120.00", submit=True)
    assert (
        await team.manager.client.get(
            f"{API}/notifications/unread-count", headers=auth(team.manager.token)
        )
    ).json() == {"unread": 1}
    all_read = await team.manager.client.post(
        f"{API}/notifications/read-all", headers=auth(team.manager.token)
    )
    assert all_read.json() == {"unread": 0}
    remaining = await team.manager.client.get(
        f"{API}/notifications", params={"unread_only": "true"}, headers=auth(team.manager.token)
    )
    assert remaining.json()["total"] == 0


# ── Webhooks ─────────────────────────────────────────────────────────────────


async def test_signature_helpers_round_trip() -> None:
    body = b'{"hello":"world"}'
    header = sign_payload("s3cret", 1_700_000_000, body)
    assert header.startswith("t=1700000000,v1=")
    assert verify_signature("s3cret", header, body, now=1_700_000_100)
    assert not verify_signature("other", header, body, now=1_700_000_100)
    assert not verify_signature("s3cret", header, body + b" ", now=1_700_000_100)
    assert not verify_signature("s3cret", header, body, now=1_700_001_000)  # outside tolerance
    assert not verify_signature("s3cret", None, body)
    assert not verify_signature("s3cret", "garbage", body)


async def test_webhooks_are_signed_delivered_logged_and_retried(
    client_factory, sink: WebhookSink
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    for actor in (team.employee, team.manager):
        assert (
            await actor.client.get(f"{API}/integrations", headers=auth(actor.token))
        ).status_code == 403

    missing_secret = await team.owner.client.post(
        f"{API}/integrations",
        json={"kind": "WEBHOOK", "name": "No secret", "config": {"url": "https://x.example.com/h"}},
        headers=auth(team.owner.token),
    )
    assert missing_secret.status_code == 422
    assert missing_secret.json()["error"]["code"] == "secret_required"
    bad_event = await team.owner.client.post(
        f"{API}/integrations",
        json={
            "kind": "WEBHOOK",
            "name": "Bad",
            "config": {"url": "https://x.example.com/h", "events": ["nope"]},
            "secret": "s",
        },
        headers=auth(team.owner.token),
    )
    assert bad_event.status_code == 422

    integration = await _create_webhook(team)
    assert integration["has_secret"] is True
    assert SECRET not in json.dumps(integration)
    events = await team.owner.client.get(
        f"{API}/integrations/events", headers=auth(team.owner.token)
    )
    assert "request.submitted" in events.json()

    # Live test → a signed delivery hits the endpoint.
    tested = await team.owner.client.post(
        f"{API}/integrations/{integration['id']}/test", headers=auth(team.owner.token)
    )
    assert tested.status_code == 200, tested.text
    assert tested.json()["ok"] is True
    assert tested.json()["message"] == "HTTP 200"
    detail = await team.owner.client.get(
        f"{API}/integrations/{integration['id']}", headers=auth(team.owner.token)
    )
    assert detail.json()["last_test_ok"] is True

    request = await create_purchase(team.employee, submit=True)
    approval = (await pending_approvals(team.manager, request["id"]))[0]
    assert (await approve(team.manager, approval["id"])).status_code == 200

    delivered_events = [r.headers[EVENT_HEADER] for r in sink.requests]
    assert delivered_events == [
        "integration.test",
        "request.submitted",
        "approval.requested",
        "approval.decided",
        "request.completed",
    ]
    submitted = sink.requests[1]
    assert submitted.url == httpx.URL("https://partner.example.com/hooks/opsflow")
    assert submitted.headers["content-type"] == "application/json"
    assert verify_signature(
        SECRET,
        submitted.headers[SIGNATURE_HEADER],
        submitted.content,
        now=int(submitted.headers[TIMESTAMP_HEADER]),
    )
    assert not verify_signature(
        "wrong",
        submitted.headers[SIGNATURE_HEADER],
        submitted.content,
        now=int(submitted.headers[TIMESTAMP_HEADER]),
    )
    body = json.loads(submitted.content)
    assert body["event"] == "request.submitted"
    assert body["data"]["reference"] == request["reference"]
    assert body["id"] == submitted.headers[DELIVERY_HEADER]
    decided = sink.bodies("approval.decided")[0]["data"]
    assert decided["decision"] == "approved"
    assert decided["request_id"] == request["id"]

    deliveries = await team.owner.client.get(
        f"{API}/integrations/deliveries", headers=auth(team.owner.token)
    )
    assert deliveries.json()["total"] == 5
    assert all(
        d["status"] == "DELIVERED" and d["attempts"] == 1 and d["response_status"] == 200
        for d in deliveries.json()["items"]
    )

    # Failures are recorded and scheduled for retry with backoff; redelivery succeeds once the endpoint recovers.
    sink.status_code = 503
    failing = await create_purchase(team.employee, amount="99.00", submit=True)
    failed = await team.owner.client.get(
        f"{API}/integrations/deliveries",
        params={"status": "RETRYING"},
        headers=auth(team.owner.token),
    )
    assert failed.json()["total"] == 2  # request.submitted + approval.requested
    retrying = next(d for d in failed.json()["items"] if d["event_type"] == "request.submitted")
    assert retrying["attempts"] == 1
    assert retrying["error"] == "HTTP 503"
    assert retrying["next_attempt_at"] is not None
    assert retrying["max_attempts"] == 5

    sink.status_code = 200
    redelivered = await team.owner.client.post(
        f"{API}/integrations/deliveries/{retrying['id']}/redeliver", headers=auth(team.owner.token)
    )
    assert redelivered.status_code == 200, redelivered.text
    assert redelivered.json()["status"] == "DELIVERED"
    assert redelivered.json()["attempts"] == 2
    assert json.loads(sink.requests[-1].content)["data"]["reference"] == failing["reference"]

    # Network errors are handled the same way.
    sink.raise_error = True
    tested = await team.owner.client.post(
        f"{API}/integrations/{integration['id']}/test", headers=auth(team.owner.token)
    )
    assert tested.json()["ok"] is False
    assert "ConnectError" in tested.json()["message"]
    sink.raise_error = False

    # Disabled integrations receive nothing.
    disabled = await team.owner.client.patch(
        f"{API}/integrations/{integration['id']}",
        json={"is_enabled": False},
        headers=auth(team.owner.token),
    )
    assert disabled.status_code == 200
    before = len(sink.requests)
    await create_purchase(team.employee, amount="42.00", submit=True)
    assert len(sink.requests) == before


async def test_event_emission_is_idempotent_per_dedupe_key(
    client_factory, sink: WebhookSink, db_session
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    await _create_webhook(team)
    org_id = uuid.UUID(team.id)
    first = await emit_event(
        db_session,
        org_id,
        "request.completed",
        {"reference": "PR-9999"},
        dedupe="request.completed:PR-9999",
    )
    second = await emit_event(
        db_session,
        org_id,
        "request.completed",
        {"reference": "PR-9999"},
        dedupe="request.completed:PR-9999",
    )
    assert len(first) == 1 and second == []
    unsubscribed = await emit_event(db_session, org_id, "request.failed", {"reference": "PR-9999"})
    assert unsubscribed == []  # the integration did not subscribe to request.failed
    assert len(sink.requests) == 1


async def test_inbound_webhooks_require_a_valid_signature(
    client_factory, sink: WebhookSink
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    integration = await _create_webhook(team)
    request = await create_purchase(team.employee, submit=True)
    anonymous = client_factory()  # no session at all
    url = f"{API}/integrations/{integration['id']}/inbound"
    payload = {
        "event": "note",
        "request_reference": request["reference"].lower(),
        "message": "PO booked in the ERP",
        "external_reference": "ERP-77",
    }
    raw = json.dumps(payload).encode()

    unsigned = await anonymous.post(url, content=raw, headers={"Content-Type": "application/json"})
    assert unsigned.status_code == 401
    assert unsigned.json()["error"]["code"] == "invalid_signature"

    import time

    now = int(time.time())
    forged = await anonymous.post(
        url,
        content=raw,
        headers={
            "Content-Type": "application/json",
            SIGNATURE_HEADER: sign_payload("wrong", now, raw),
        },
    )
    assert forged.status_code == 401
    stale = await anonymous.post(
        url,
        content=raw,
        headers={
            "Content-Type": "application/json",
            SIGNATURE_HEADER: sign_payload(SECRET, now - 3600, raw),
        },
    )
    assert stale.status_code == 401

    accepted = await anonymous.post(
        url,
        content=raw,
        headers={
            "Content-Type": "application/json",
            SIGNATURE_HEADER: sign_payload(SECRET, now, raw),
        },
    )
    assert accepted.status_code == 202, accepted.text
    assert accepted.json() == {"accepted": True, "request_id": request["id"]}
    entries = await timeline(team.manager, request["id"])
    received = [e for e in entries if e["detail"] == "integration.webhook_received"]
    assert received and received[0]["data"]["external_reference"] == "ERP-77"

    unknown_reference = json.dumps({**payload, "request_reference": "PR-4242"}).encode()
    accepted = await anonymous.post(
        url,
        content=unknown_reference,
        headers={
            "Content-Type": "application/json",
            SIGNATURE_HEADER: sign_payload(SECRET, now, unknown_reference),
        },
    )
    assert accepted.status_code == 202
    assert accepted.json()["request_id"] is None

    # Inbound must be enabled explicitly; unknown ids and other orgs' ids look the same.
    outbound_only = await team.owner.client.post(
        f"{API}/integrations",
        json={
            "kind": "WEBHOOK",
            "name": "Outbound only",
            "config": {"url": "https://o.example.com/h", "accept_inbound": False},
            "secret": SECRET,
        },
        headers=auth(team.owner.token),
    )
    closed = await anonymous.post(
        f"{API}/integrations/{outbound_only.json()['id']}/inbound",
        content=raw,
        headers={
            "Content-Type": "application/json",
            SIGNATURE_HEADER: sign_payload(SECRET, now, raw),
        },
    )
    assert closed.status_code == 404
    assert (
        await anonymous.post(
            f"{API}/integrations/{uuid.uuid4()}/inbound",
            content=raw,
            headers={"Content-Type": "application/json"},
        )
    ).status_code == 404


# ── SMTP ─────────────────────────────────────────────────────────────────────


async def test_smtp_integration_hides_secrets_and_is_used_for_notification_mail(
    client_factory,
) -> None:  # type: ignore[no-untyped-def]
    team = await setup_team(client_factory)
    created = await team.owner.client.post(
        f"{API}/integrations",
        json={
            "kind": "SMTP",
            "name": "Company mail",
            "config": {
                "host": "127.0.0.1",
                "port": _closed_port(),
                "username": "ops",
                "from_email": "ops@example.com",
                "use_tls": False,
            },
            "secret": "smtp-password-123",
        },
        headers=auth(team.owner.token),
    )
    assert created.status_code == 201, created.text
    integration = created.json()
    assert integration["has_secret"] is True
    assert "smtp-password-123" not in created.text
    assert integration["config"]["host"] == "127.0.0.1"

    both_tls = await team.owner.client.post(
        f"{API}/integrations",
        json={
            "kind": "SMTP",
            "name": "Bad TLS",
            "config": {
                "host": "h",
                "from_email": "a@example.com",
                "use_tls": True,
                "use_ssl": True,
            },
        },
        headers=auth(team.owner.token),
    )
    assert both_tls.status_code == 422

    duplicate_name = await team.owner.client.post(
        f"{API}/integrations",
        json={
            "kind": "SMTP",
            "name": "Company mail",
            "config": {"host": "h", "from_email": "a@example.com"},
        },
        headers=auth(team.owner.token),
    )
    assert duplicate_name.status_code == 409
    assert duplicate_name.json()["error"]["code"] == "integration_name_taken"

    # The live test reports the real outcome (nothing listens on that port).
    tested = await team.owner.client.post(
        f"{API}/integrations/{integration['id']}/test", headers=auth(team.owner.token)
    )
    assert tested.status_code == 200, tested.text
    assert tested.json()["ok"] is False
    assert "refused" in tested.json()["message"].lower() or "Error" in tested.json()["message"]
    detail = await team.owner.client.get(
        f"{API}/integrations/{integration['id']}", headers=auth(team.owner.token)
    )
    assert detail.json()["last_test_ok"] is False
    assert detail.json()["last_tested_at"] is not None

    # Notification e-mails now go through the integration and record the failure instead of being skipped.
    await create_purchase(team.employee, submit=True)
    inbox = await team.manager.client.get(f"{API}/notifications", headers=auth(team.manager.token))
    assert inbox.json()["items"][0]["email_status"] == "failed"
    audit = await team.owner.client.get(
        f"{API}/audit-logs",
        params={"event_type": "notification.email_failed"},
        headers=auth(team.owner.token),
    )
    assert audit.status_code == 200, audit.text
    assert audit.json()["total"] >= 1
    assert audit.json()["items"][0]["details"]["via"] == "integration"

    # Rotating the secret and disabling work; deleting removes it.
    rotated = await team.owner.client.patch(
        f"{API}/integrations/{integration['id']}",
        json={"secret": "new-password", "is_enabled": False},
        headers=auth(team.owner.token),
    )
    assert rotated.status_code == 200, rotated.text
    assert rotated.json()["is_enabled"] is False
    assert "new-password" not in rotated.text
    deleted = await team.owner.client.delete(
        f"{API}/integrations/{integration['id']}", headers=auth(team.owner.token)
    )
    assert deleted.status_code == 204
    assert (
        await team.owner.client.get(
            f"{API}/integrations/{integration['id']}", headers=auth(team.owner.token)
        )
    ).status_code == 404
