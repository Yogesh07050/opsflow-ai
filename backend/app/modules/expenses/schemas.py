from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from app.core.schemas import ORMModel
from app.modules.expenses.models import ExpenseStatus


class ExpenseRead(ORMModel):
    id: uuid.UUID
    request_id: uuid.UUID
    reference: str
    employee_user_id: uuid.UUID
    merchant: str
    expense_date: date
    amount: Decimal
    currency: str
    tax_amount: Decimal | None
    category: str | None
    payment_method: str | None
    notes: str | None
    receipt_document_id: uuid.UUID | None
    status: ExpenseStatus
    approved_by_user_id: uuid.UUID | None
    approved_at: datetime | None
    reimbursed_at: datetime | None
    created_at: datetime
    updated_at: datetime
