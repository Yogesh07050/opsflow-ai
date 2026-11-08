"""Development seed: a demo organisation with users, policies and a realistic operations history.

Run with ``python -m app.seed`` (``make seed`` inside Compose). Refuses to run in production.
Idempotent: existing users and the organisation are left untouched, and the demo requests are
only created when the organisation has none yet. ``--reset`` deletes the demo organisation first.
``--bootstrap`` (used by the container entrypoint when ``DEMO_BOOTSTRAP=true``) creates only the
organisation and its users, with the password from ``DEMO_PASSWORD``; it is the one mode allowed in
production.

Everything goes through the real services, so the seeded history is produced by the same
code paths a user triggers: documents are generated as PDFs and processed by the document
pipeline, requests are submitted through the workflow engine (inline, no Celery needed),
approvals are decided by the demo managers, and the registers/notifications/audit trail fill
up as a consequence. When no AI provider key is configured the requests are created as drafts
only, because the enrichment step cannot run — the seed never fabricates AI output.
"""

from __future__ import annotations

import asyncio
import logging
import os
import sys
import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

# Background work runs in-process so the seed does not need a worker.
os.environ.setdefault("TASKS_INLINE", "true")

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import OrgContext
from app.core.config import Settings, get_settings
from app.core.permissions import Role
from app.core.security import PasswordService
from app.database import registry  # noqa: F401
from app.database.session import dispose_engine, get_sessionmaker
from app.modules.ai.providers import provider_status
from app.modules.approvals.models import ApprovalRequest, ApprovalStatus
from app.modules.approvals.service import ApprovalService
from app.modules.auth.models import User
from app.modules.documents.models import DocumentType
from app.modules.documents.service import DocumentService
from app.modules.operations.models import OperationRequest, RequestStatus, RequestType
from app.modules.operations.schemas import RequestCreate
from app.modules.operations.service import OperationService
from app.modules.organizations.models import (
    MemberStatus,
    Organization,
    OrganizationMember,
)
from app.modules.workflows.definitions import ensure_default_definitions

logger = logging.getLogger("app.seed")

DEMO_ORG_NAME = "Acme Demo Co"
DEMO_ORG_SLUG = "acme-demo"
DEMO_PASSWORD = "OpsFlowDemo2026!"
DEMO_USERS: list[tuple[str, str, Role]] = [
    ("owner@acme.demo", "Olivia Owner", Role.OWNER),
    ("admin@acme.demo", "Adrian Admin", Role.ADMIN),
    ("manager@acme.demo", "Maya Manager", Role.MANAGER),
    ("employee@acme.demo", "Ethan Employee", Role.EMPLOYEE),
]


@dataclass
class Demo:
    organization: Organization
    contexts: dict[Role, OrgContext]

    def ctx(self, role: Role) -> OrgContext:
        return self.contexts[role]


# ── Documents (real PDFs rendered with PyMuPDF) ───────────────────────────────


def make_pdf(lines: list[str]) -> bytes:
    import pymupdf  # untyped library: the calls below are checked at runtime by the tests

    doc = pymupdf.open()  # type: ignore[no-untyped-call]
    page = doc.new_page()
    y = 72
    for line in lines:
        page.insert_text((72, y), line, fontsize=12)
        y += 18
    data = bytes(doc.tobytes())  # type: ignore[no-untyped-call]
    doc.close()  # type: ignore[no-untyped-call]
    return data


def quotation_pdf(vendor: str, items: list[tuple[str, int, Decimal]], quote_date: date) -> bytes:
    total = sum((qty * price for _, qty, price in items), Decimal("0"))
    lines = [
        "QUOTATION",
        f"Vendor: {vendor}",
        f"Quote number: Q-{quote_date:%Y}-{abs(hash(vendor)) % 900 + 100}",
        f"Date: {quote_date.isoformat()}",
        "",
    ]
    for description, qty, price in items:
        lines.append(f"{qty} x {description} at {price:,.2f} USD")
    lines += ["", f"Subtotal {total:,.2f} USD", f"Total {total:,.2f} USD", "Valid for 30 days."]
    return make_pdf(lines)


def receipt_pdf(merchant: str, total: Decimal, when: date, detail: str) -> bytes:
    return make_pdf(
        [
            "RECEIPT",
            f"Merchant: {merchant}",
            f"Date: {when.isoformat()}",
            detail,
            f"Total {total:,.2f} USD",
            "Paid by card",
        ]
    )


def registration_pdf(legal_name: str, number: str, country: str, email: str) -> bytes:
    return make_pdf(
        [
            "CERTIFICATE OF REGISTRATION",
            f"Legal name: {legal_name}",
            f"Company number: {number}",
            f"Country: {country}",
            f"Contact: {email}",
        ]
    )


# ── Users and organisation ───────────────────────────────────────────────────


def bootstrap_password(settings: Settings, environ: Mapping[str, str]) -> str | None:
    """Password for the demo users when the API boots with ``DEMO_BOOTSTRAP=true``.

    Development falls back to the fixed demo password. Production never does: it requires
    ``DEMO_PASSWORD`` (Render generates it) and refuses otherwise, so a hosted instance can never
    ship with a known password.
    """
    if environ.get("DEMO_BOOTSTRAP", "").lower() != "true":
        return None
    configured = environ.get("DEMO_PASSWORD", "").strip()
    if settings.is_production:
        if len(configured) < 12:
            raise SystemExit("DEMO_BOOTSTRAP=true in production requires DEMO_PASSWORD (12+ chars)")
        return configured
    return configured or DEMO_PASSWORD


async def ensure_people(session: AsyncSession, password: str = DEMO_PASSWORD) -> Demo:
    settings = get_settings()
    passwords = PasswordService(settings)
    organization = (
        await session.execute(select(Organization).where(Organization.slug == DEMO_ORG_SLUG))
    ).scalar_one_or_none()
    if organization is None:
        organization = Organization(name=DEMO_ORG_NAME, slug=DEMO_ORG_SLUG, settings={})
        session.add(organization)
        await session.flush()
        logger.info("Created organisation %s", DEMO_ORG_SLUG)
    else:
        logger.info("Organisation %s already exists", DEMO_ORG_SLUG)
    await ensure_default_definitions(session, organization.id)

    contexts: dict[Role, OrgContext] = {}
    for email, full_name, role in DEMO_USERS:
        user = (await session.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if user is None:
            user = User(email=email, full_name=full_name, hashed_password=passwords.hash(password))
            session.add(user)
            await session.flush()
            logger.info("Created user %s (%s)", email, role.value)
        membership = (
            await session.execute(
                select(OrganizationMember).where(
                    OrganizationMember.organization_id == organization.id,
                    OrganizationMember.user_id == user.id,
                )
            )
        ).scalar_one_or_none()
        if membership is None:
            membership = OrganizationMember(
                organization_id=organization.id,
                user_id=user.id,
                role=role,
                status=MemberStatus.ACTIVE,
            )
            session.add(membership)
            await session.flush()
        contexts[role] = OrgContext(user=user, organization=organization, membership=membership)
    await session.commit()
    return Demo(organization=organization, contexts=contexts)


# ── Operations history ───────────────────────────────────────────────────────


async def upload(
    session: AsyncSession,
    ctx: OrgContext,
    *,
    filename: str,
    data: bytes,
    document_type: DocumentType,
    request_id: uuid.UUID | None = None,
) -> uuid.UUID:
    document = await DocumentService(session).upload(
        ctx,
        filename=filename,
        declared_type="application/pdf",
        data=data,
        document_type=document_type,
        request_id=request_id,
    )
    return document.id


async def create_request(
    session: AsyncSession,
    ctx: OrgContext,
    *,
    request_type: RequestType,
    title: str,
    description: str,
    data: dict[str, Any],
    document_ids: list[uuid.UUID] | None = None,
    priority: str = "NORMAL",
    submit: bool,
) -> OperationRequest:
    payload = RequestCreate(
        request_type=request_type,
        title=title,
        description=description,
        priority=priority,
        data=data,
        document_ids=document_ids or [],
        submit=submit,
    )
    request = await OperationService(session).create(ctx, payload)
    logger.info("  %s %-6s %s", request.reference, request.status.value, title)
    return request


async def pending_approvals(session: AsyncSession, request_id: uuid.UUID) -> list[ApprovalRequest]:
    return list(
        (
            await session.execute(
                select(ApprovalRequest)
                .where(
                    ApprovalRequest.request_id == request_id,
                    ApprovalRequest.status == ApprovalStatus.PENDING,
                )
                .order_by(ApprovalRequest.sequence)
            )
        )
        .scalars()
        .all()
    )


async def decide(
    session: AsyncSession,
    demo: Demo,
    request: OperationRequest,
    *,
    approve: bool = True,
    reason: str | None = None,
    comment: str | None = None,
    tiers: int | None = None,
) -> None:
    """Decide the pending tiers in order with the role each tier requires (owners may override)."""
    approvals = ApprovalService(session)
    decided = 0
    while True:
        pending = await pending_approvals(session, request.id)
        if not pending or (tiers is not None and decided >= tiers):
            return
        approval = pending[0]
        role = Role(approval.required_role)
        actor = demo.contexts.get(role) or demo.ctx(Role.OWNER)
        if actor.user.id == request.submitted_by_user_id:
            actor = demo.ctx(Role.OWNER)
        if approve:
            await approvals.approve(actor, approval.id, comment)
        else:
            await approvals.reject(actor, approval.id, reason or "Rejected")
            return
        decided += 1


async def seed_operations(
    session: AsyncSession, demo: Demo, ai_ready: bool
) -> list[OperationRequest]:
    existing = (
        await session.execute(
            select(OperationRequest.id).where(
                OperationRequest.organization_id == demo.organization.id
            )
        )
    ).first()
    if existing is not None:
        logger.info("Organisation already has requests — skipping the operations history")
        return []

    employee, manager = demo.ctx(Role.EMPLOYEE), demo.ctx(Role.MANAGER)
    today = date.today()
    created: list[OperationRequest] = []
    submit = ai_ready

    # 1. Small purchase → approved by the manager → purchase record, completed.
    chairs = await create_request(
        session,
        employee,
        request_type=RequestType.PURCHASE,
        title="Ergonomic chairs for the design team",
        description="Three of the current chairs are broken; replacements for the design pod.",
        data={
            "estimated_amount": "450.00",
            "currency": "USD",
            "category": "Hardware",
            "business_justification": "Replacement equipment for the design team, current units are failing.",
            "vendor_name": "Nimbus Tech Ltd",
            "items": [{"description": "Office chair", "quantity": 3, "unit_price": "150.00"}],
        },
        submit=submit,
    )
    created.append(chairs)
    if chairs.status == RequestStatus.PENDING_APPROVAL:
        await decide(session, demo, chairs, comment="Approved — within the hardware budget.")

    # 2. Large purchase with a quotation → manager approved, waiting for the owner tier.
    laptops_quote = await upload(
        session,
        employee,
        filename="nimbus-quotation-Q-2026-118.pdf",
        data=quotation_pdf(
            "Nimbus Tech Ltd",
            [("MacBook Pro 14", 3, Decimal("2400.00"))],
            today - timedelta(days=4),
        ),
        document_type=DocumentType.PURCHASE_QUOTATION,
    )
    laptops = await create_request(
        session,
        employee,
        request_type=RequestType.PURCHASE,
        title="Laptops for the three new engineers",
        description="Onboarding hardware for the backend hires starting next month.",
        data={
            "estimated_amount": "7200.00",
            "currency": "USD",
            "category": "Hardware",
            "business_justification": "Three engineers start on the 1st and need development machines on day one.",
            "vendor_name": "Nimbus Tech Ltd",
            "needed_by": (today + timedelta(days=21)).isoformat(),
            "items": [{"description": "MacBook Pro 14", "quantity": 3, "unit_price": "2400.00"}],
        },
        document_ids=[laptops_quote],
        priority="HIGH",
        submit=submit,
    )
    created.append(laptops)
    if laptops.status == RequestStatus.PENDING_APPROVAL:
        await decide(session, demo, laptops, tiers=1, comment="Quote matches the request.")

    # 3. Purchase above the quotation threshold without a quote → needs information.
    created.append(
        await create_request(
            session,
            employee,
            request_type=RequestType.PURCHASE,
            title="Conference booth furniture",
            description="Modular stand for the spring trade show.",
            data={
                "estimated_amount": "2400.00",
                "currency": "USD",
                "category": "Marketing",
                "business_justification": "Our current booth was damaged in transit and cannot be reused.",
                "vendor_name": "Expo Builders",
            },
            submit=submit,
        )
    )

    # 4. Purchase rejected by the manager.
    monitors = await create_request(
        session,
        employee,
        request_type=RequestType.PURCHASE,
        title="Second monitors for the support desk",
        description="Four 27-inch monitors for the support agents.",
        data={
            "estimated_amount": "1300.00",
            "currency": "USD",
            "category": "Hardware",
            "business_justification": "Agents switch between the ticketing tool and the knowledge base all day.",
            "vendor_name": "Nimbus Tech Ltd",
            "items": [{"description": "27-inch monitor", "quantity": 4, "unit_price": "325.00"}],
        },
        document_ids=[
            await upload(
                session,
                employee,
                filename="nimbus-quotation-monitors.pdf",
                data=quotation_pdf(
                    "Nimbus Tech Ltd",
                    [("27-inch monitor", 4, Decimal("325.00"))],
                    today - timedelta(days=9),
                ),
                document_type=DocumentType.PURCHASE_QUOTATION,
            )
        ],
        submit=submit,
    )
    created.append(monitors)
    if monitors.status == RequestStatus.PENDING_APPROVAL:
        await decide(
            session,
            demo,
            monitors,
            approve=False,
            reason="Hardware budget is frozen until the next quarter; resubmit in January.",
        )

    # 5. Expense with a receipt → approved → expense register.
    dinner_receipt = await upload(
        session,
        employee,
        filename="hartley-bistro-receipt.pdf",
        data=receipt_pdf(
            "Hartley Bistro", Decimal("184.00"), today - timedelta(days=5), "Dinner for 4"
        ),
        document_type=DocumentType.EXPENSE_RECEIPT,
    )
    dinner = await create_request(
        session,
        employee,
        request_type=RequestType.EXPENSE,
        title="Team dinner after the quarterly review",
        description="Dinner for four after the Q4 planning session.",
        data={
            "amount": "184.00",
            "currency": "USD",
            "merchant": "Hartley Bistro",
            "expense_date": (today - timedelta(days=5)).isoformat(),
            "category": "Meals & entertainment",
            "payment_method": "Corporate card",
        },
        document_ids=[dinner_receipt],
        submit=submit,
    )
    created.append(dinner)
    if dinner.status == RequestStatus.PENDING_APPROVAL:
        await decide(session, demo, dinner)

    # 6. Expense above the receipt threshold without a receipt → needs information.
    created.append(
        await create_request(
            session,
            manager,
            request_type=RequestType.EXPENSE,
            title="Taxi to the client workshop",
            description="Round trip to the client's office for the discovery workshop.",
            data={
                "amount": "64.00",
                "currency": "USD",
                "merchant": "Metro Taxi",
                "expense_date": (today - timedelta(days=2)).isoformat(),
                "category": "Transport",
                "payment_method": "Personal card",
            },
            submit=submit,
        )
    )

    # 7. Expense waiting for approval.
    created.append(
        await create_request(
            session,
            employee,
            request_type=RequestType.EXPENSE,
            title="Design tooling subscription (monthly)",
            description="Monthly seat for the prototyping tool.",
            data={
                "amount": "45.00",
                "currency": "USD",
                "merchant": "Figma",
                "expense_date": (today - timedelta(days=1)).isoformat(),
                "category": "Software",
                "payment_method": "Personal card",
            },
            document_ids=[
                await upload(
                    session,
                    employee,
                    filename="figma-receipt.pdf",
                    data=receipt_pdf(
                        "Figma", Decimal("45.00"), today - timedelta(days=1), "Professional seat"
                    ),
                    document_type=DocumentType.EXPENSE_RECEIPT,
                )
            ],
            submit=submit,
        )
    )

    # 8. Vendor onboarding with registration → approved → vendor register.
    nimbus_registration = await upload(
        session,
        manager,
        filename="nimbus-logistics-registration.pdf",
        data=registration_pdf(
            "Nimbus Logistics GmbH", "HRB-884412", "Germany", "ops@nimbus-logistics.example.com"
        ),
        document_type=DocumentType.VENDOR_REGISTRATION,
    )
    nimbus = await create_request(
        session,
        manager,
        request_type=RequestType.VENDOR_ONBOARDING,
        title="Onboard Nimbus Logistics as freight partner",
        description="Preferred carrier for the Berlin warehouse.",
        data={
            "legal_name": "Nimbus Logistics GmbH",
            "trading_name": "Nimbus",
            "registration_number": "HRB-884412",
            "country": "DE",
            "category": "Logistics",
            "contact_name": "Lena Vogt",
            "contact_email": "ops@nimbus-logistics.example.com",
            "payment_terms": "Net 30",
            "services_description": "Freight forwarding and warehousing across the EU.",
        },
        document_ids=[nimbus_registration],
        submit=submit,
    )
    created.append(nimbus)
    if nimbus.status == RequestStatus.PENDING_APPROVAL:
        await decide(session, demo, nimbus)

    # 9. Vendor onboarding missing its registration document → needs information.
    created.append(
        await create_request(
            session,
            employee,
            request_type=RequestType.VENDOR_ONBOARDING,
            title="Onboard Brightline Studio for brand design",
            description="Agency for the website refresh.",
            data={
                "legal_name": "Brightline Studio LLC",
                "country": "US",
                "category": "Consulting",
                "contact_name": "Sam Ortiz",
                "contact_email": "hello@brightline-studio.example.com",
                "payment_terms": "Net 15",
            },
            submit=submit,
        )
    )

    # 10. A draft the employee has not sent yet.
    created.append(
        await create_request(
            session,
            employee,
            request_type=RequestType.PURCHASE,
            title="Standing desks (draft)",
            description="Collecting quotes before submitting.",
            data={
                "estimated_amount": "3200.00",
                "currency": "USD",
                "category": "Office supplies",
                "business_justification": "Ergonomic improvement requested by six team members.",
            },
            submit=False,
        )
    )
    return created


async def reset_demo_organization(session: AsyncSession) -> None:
    """Delete the demo organisation (and everything it owns) so the seed starts from scratch."""
    from app.modules.documents.models import Document
    from app.modules.documents.storage import get_storage

    organization = (
        await session.execute(select(Organization).where(Organization.slug == DEMO_ORG_SLUG))
    ).scalar_one_or_none()
    if organization is None:
        return
    storage = get_storage(session=session)
    keys = (
        await session.execute(
            select(Document.storage_key).where(Document.organization_id == organization.id)
        )
    ).scalars()
    for key in keys:
        try:
            await storage.delete(key)
        except Exception as exc:
            logger.warning("Could not delete stored object %s: %s", key, exc)
    await session.delete(organization)
    await session.commit()
    logger.info("Deleted organisation %s and its data", DEMO_ORG_SLUG)


async def retry_failed(session: AsyncSession, demo: Demo, created: list[OperationRequest]) -> None:
    """Provider rate limits can still fail a step; retry those executions a few times, spaced out."""
    from app.modules.workflows.engine import WorkflowEngine

    owner = demo.ctx(Role.OWNER)
    for _attempt in range(3):
        failed = [
            r
            for r in created
            if (await session.get(OperationRequest, r.id)).status == RequestStatus.FAILED  # type: ignore[union-attr]
        ]
        if not failed:
            return
        logger.info("Retrying %d failed execution(s) after a pause", len(failed))
        await asyncio.sleep(20)
        for request in failed:
            fresh = await session.get(OperationRequest, request.id)
            if fresh is None or fresh.current_execution_id is None:
                continue
            try:
                await WorkflowEngine(session).retry(
                    fresh.current_execution_id, actor_user_id=owner.user.id
                )
            except Exception as exc:
                logger.warning("Retry of %s failed: %s", fresh.reference, exc)
                await session.rollback()
            await session.refresh(fresh)
            logger.info("  %s %-6s (after retry)", fresh.reference, fresh.status.value)
            if fresh.status == RequestStatus.PENDING_APPROVAL:
                await _finish_pending(session, demo, fresh)


async def _finish_pending(session: AsyncSession, demo: Demo, request: OperationRequest) -> None:
    """Apply the intended demo decision to a request that only reached approval after a retry."""
    decisions = {
        "Ergonomic chairs for the design team": ("approve", None),
        "Laptops for the three new engineers": ("tier1", None),
        "Second monitors for the support desk": (
            "reject",
            "Hardware budget is frozen until the next quarter; resubmit in January.",
        ),
        "Team dinner after the quarterly review": ("approve", None),
        "Onboard Nimbus Logistics as freight partner": ("approve", None),
    }
    action = decisions.get(request.title)
    if action is None:
        return
    kind, reason = action
    if kind == "approve":
        await decide(session, demo, request)
    elif kind == "tier1":
        await decide(session, demo, request, tiers=1)
    else:
        await decide(session, demo, request, approve=False, reason=reason)


async def bootstrap() -> None:
    """Boot-time variant: demo organisation + users only, password from the environment."""
    settings = get_settings()
    password = bootstrap_password(settings, os.environ)
    if password is None:
        logger.info("DEMO_BOOTSTRAP is not enabled; nothing to do")
        return
    async with get_sessionmaker()() as session:
        await ensure_people(session, password)
    print("Demo organisation ready:", DEMO_ORG_NAME)
    for email, _, role in DEMO_USERS:
        print(f"  {role.value:<9}: {email}")
    print("  Password : " + ("set via DEMO_PASSWORD" if settings.is_production else password))


async def seed(*, reset: bool = False) -> None:
    settings = get_settings()
    if settings.is_production:
        logger.error("Refusing to seed demo data in production")
        sys.exit(1)

    status = provider_status(settings)
    async with get_sessionmaker()() as session:
        if reset:
            await reset_demo_organization(session)
        demo = await ensure_people(session)
        if not status.configured:
            logger.warning(
                "No %s API key configured: requests are created as drafts only "
                "(the AI enrichment step needs a provider). Set the key and re-run `make seed`.",
                status.provider,
            )
        requests = await seed_operations(session, demo, ai_ready=status.configured)
        if requests and status.configured:
            await retry_failed(session, demo, requests)

        rows = (
            await session.execute(
                select(OperationRequest.reference, OperationRequest.status, OperationRequest.title)
                .where(OperationRequest.organization_id == demo.organization.id)
                .order_by(OperationRequest.created_at)
            )
        ).all()

    print("\nDemo environment ready.")
    print(f"  Organisation : {DEMO_ORG_NAME} ({DEMO_ORG_SLUG})")
    print(f"  Password     : {DEMO_PASSWORD}")
    for email, _, role in DEMO_USERS:
        print(f"  {role.value:<9}: {email}")
    print(
        f"  AI provider  : {status.provider} / {status.model} ({'configured' if status.configured else 'NOT configured'})"
    )
    if requests:
        print("\nOperations history:")
    for reference, state, title in rows:
        print(f"  {reference:<8} {state.value:<18} {title}")
    print()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    args = sys.argv[1:]
    try:
        asyncio.run(_run(reset="--reset" in args, bootstrap_only="--bootstrap" in args))
    except KeyboardInterrupt:  # pragma: no cover
        sys.exit(130)


async def _run(*, reset: bool, bootstrap_only: bool) -> None:
    try:
        if bootstrap_only:
            await bootstrap()
        else:
            await seed(reset=reset)
    finally:
        await dispose_engine()


if __name__ == "__main__":
    main()
