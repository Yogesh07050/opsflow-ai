"""E-mail delivery for notifications through the organisation's SMTP integration.

Falls back to the global SMTP settings (the Mailpit sandbox) outside production only, so no
message can leave a production system without an explicitly configured integration.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import smtplib
import uuid
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.time import utcnow
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.auth.models import User
from app.modules.notifications.models import EmailStatus, Notification
from app.modules.organizations.models import Organization

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SMTPSettings:
    host: str
    port: int
    username: str | None
    password: str | None
    from_email: str
    from_name: str | None
    use_tls: bool
    use_ssl: bool
    source: str  # "integration" | "sandbox"


def _send_sync(smtp: SMTPSettings, message: EmailMessage) -> None:
    if smtp.use_ssl:
        client: smtplib.SMTP = smtplib.SMTP_SSL(smtp.host, smtp.port, timeout=15)
    else:
        client = smtplib.SMTP(smtp.host, smtp.port, timeout=15)
    try:
        client.ehlo()
        if smtp.use_tls and not smtp.use_ssl:
            client.starttls()
            client.ehlo()
        if smtp.username and smtp.password:
            client.login(smtp.username, smtp.password)
        client.send_message(message)
    finally:
        with contextlib.suppress(smtplib.SMTPException):
            client.quit()


async def send_email(
    smtp: SMTPSettings, *, to_email: str, to_name: str | None, subject: str, text: str
) -> None:
    message = EmailMessage()
    message["From"] = formataddr((smtp.from_name or "OpsFlow AI", smtp.from_email))
    message["To"] = formataddr((to_name or to_email, to_email))
    message["Subject"] = subject
    message.set_content(text)
    html = "<br>".join(
        line.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        for line in text.splitlines()
    )
    message.add_alternative(
        f'<html><body style="font-family:Inter,Arial,sans-serif;color:#0f172a;line-height:1.5">'
        f'<p>{html}</p><p style="color:#64748b;font-size:12px">Sent by OpsFlow AI</p></body></html>',
        subtype="html",
    )
    await asyncio.to_thread(_send_sync, smtp, message)


async def resolve_smtp(
    session: AsyncSession, organization_id: uuid.UUID, settings: Settings | None = None
) -> SMTPSettings | None:
    """The organisation's SMTP integration, or the sandbox relay when not in production."""
    from app.modules.integrations.service import IntegrationService

    settings = settings or get_settings()
    configured = await IntegrationService(session, settings=settings).active_smtp(organization_id)
    if configured is not None:
        return configured
    if settings.is_production or not settings.smtp_host:
        return None
    return SMTPSettings(
        host=settings.smtp_host,
        port=settings.smtp_port,
        username=settings.smtp_username or None,
        password=settings.smtp_password or None,
        from_email=settings.smtp_from_email,
        from_name="OpsFlow AI",
        use_tls=settings.smtp_use_tls,
        use_ssl=False,
        source="sandbox",
    )


async def deliver_notification_email(
    session: AsyncSession, notification_id: uuid.UUID
) -> Notification | None:
    notification = (
        await session.execute(
            select(Notification).where(Notification.id == notification_id).with_for_update()
        )
    ).scalar_one_or_none()
    if notification is None:
        return None
    if notification.email_status in (EmailStatus.SENT, EmailStatus.SKIPPED):
        return notification

    settings = get_settings()
    smtp = await resolve_smtp(session, notification.organization_id, settings)
    if smtp is None:
        notification.email_status = EmailStatus.SKIPPED
        await session.commit()
        return notification

    user = await session.get(User, notification.user_id)
    organization = await session.get(Organization, notification.organization_id)
    if user is None or organization is None:
        notification.email_status = EmailStatus.FAILED
        notification.email_error = "recipient or organisation no longer exists"
        await session.commit()
        return notification

    audit = AuditService(session)
    try:
        await send_email(
            smtp,
            to_email=user.email,
            to_name=user.full_name,
            subject=f"[{organization.name}] {notification.title}",
            text=f"Hello {user.full_name.split(' ')[0]},\n\n{notification.body}\n\n{settings.frontend_url}",
        )
    except (smtplib.SMTPException, OSError) as exc:
        notification.email_status = EmailStatus.FAILED
        notification.email_error = f"{exc.__class__.__name__}: {exc}"[:1000]
        await audit.record(
            event_type=AuditEvent.NOTIFICATION_EMAIL_FAILED,
            entity_type=AuditEntity.NOTIFICATION,
            entity_id=notification.id,
            organization_id=notification.organization_id,
            details={
                "kind": notification.kind.value,
                "error": notification.email_error[:300],
                "via": smtp.source,
            },
        )
        await session.commit()
        logger.warning("E-mail delivery failed for notification %s: %s", notification.id, exc)
        return notification

    notification.email_status = EmailStatus.SENT
    notification.email_sent_at = utcnow()
    notification.email_error = None
    await audit.record(
        event_type=AuditEvent.NOTIFICATION_SENT,
        entity_type=AuditEntity.NOTIFICATION,
        entity_id=notification.id,
        organization_id=notification.organization_id,
        details={"kind": notification.kind.value, "channel": "email", "via": smtp.source},
    )
    await session.commit()
    return notification
