"""The demo seed builds its history through the real services and is idempotent."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.expenses.models import Expense
from app.modules.operations.models import OperationRequest, RequestStatus
from app.modules.purchases.models import PurchaseRecord
from app.modules.vendors.models import Vendor
from app.seed import ensure_people, seed_operations


async def test_seed_creates_a_realistic_history_once(db_session: AsyncSession) -> None:
    demo = await ensure_people(db_session)
    created = await seed_operations(db_session, demo, ai_ready=True)
    assert len(created) == 10

    statuses = {
        r.title: (await db_session.get(OperationRequest, r.id)).status  # type: ignore[union-attr]
        for r in created
    }
    assert statuses["Ergonomic chairs for the design team"] == RequestStatus.COMPLETED
    assert statuses["Laptops for the three new engineers"] == RequestStatus.PENDING_APPROVAL
    assert statuses["Conference booth furniture"] == RequestStatus.NEEDS_INFORMATION
    assert statuses["Second monitors for the support desk"] == RequestStatus.REJECTED
    assert statuses["Team dinner after the quarterly review"] == RequestStatus.COMPLETED
    assert statuses["Taxi to the client workshop"] == RequestStatus.NEEDS_INFORMATION
    assert statuses["Design tooling subscription (monthly)"] == RequestStatus.PENDING_APPROVAL
    assert statuses["Onboard Nimbus Logistics as freight partner"] == RequestStatus.COMPLETED
    assert statuses["Onboard Brightline Studio for brand design"] == RequestStatus.NEEDS_INFORMATION
    assert statuses["Standing desks (draft)"] == RequestStatus.DRAFT

    org_id = demo.organization.id
    purchases = (
        (
            await db_session.execute(
                select(PurchaseRecord).where(PurchaseRecord.organization_id == org_id)
            )
        )
        .scalars()
        .all()
    )
    assert [p.reference for p in purchases] == ["PO-0001"]
    expenses = (
        (await db_session.execute(select(Expense).where(Expense.organization_id == org_id)))
        .scalars()
        .all()
    )
    assert len(expenses) == 1 and expenses[0].merchant == "Hartley Bistro"
    vendors = (
        (await db_session.execute(select(Vendor).where(Vendor.organization_id == org_id)))
        .scalars()
        .all()
    )
    assert [v.legal_name for v in vendors] == ["Nimbus Logistics GmbH"]

    # Running again changes nothing.
    assert await seed_operations(db_session, demo, ai_ready=True) == []
    again = await ensure_people(db_session)
    assert again.organization.id == org_id


async def test_seed_without_an_ai_key_only_creates_drafts(db_session: AsyncSession) -> None:
    demo = await ensure_people(db_session)
    created = await seed_operations(db_session, demo, ai_ready=False)
    assert created and all(r.status == RequestStatus.DRAFT for r in created)
