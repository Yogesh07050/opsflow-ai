"""Versioned API router. New modules register here."""

from __future__ import annotations

from fastapi import APIRouter

from app.modules.ai.router import router as ai_router
from app.modules.analytics.router import router as analytics_router
from app.modules.approvals.router import router as approvals_router
from app.modules.audit.router import router as audit_router
from app.modules.auth.router import router as auth_router
from app.modules.documents.router import router as documents_router
from app.modules.expenses.router import router as expenses_router
from app.modules.integrations.router import router as integrations_router
from app.modules.notifications.router import router as notifications_router
from app.modules.operations.router import policies_router
from app.modules.operations.router import router as operations_router
from app.modules.organizations.router import router as organizations_router
from app.modules.purchases.router import router as purchases_router
from app.modules.vendors.router import router as vendors_router
from app.modules.workflows.router import executions_router, workflows_router

api_v1_router = APIRouter()
api_v1_router.include_router(auth_router)
api_v1_router.include_router(organizations_router)
api_v1_router.include_router(policies_router)
api_v1_router.include_router(operations_router)
api_v1_router.include_router(documents_router)
api_v1_router.include_router(approvals_router)
api_v1_router.include_router(workflows_router)
api_v1_router.include_router(executions_router)
api_v1_router.include_router(purchases_router)
api_v1_router.include_router(expenses_router)
api_v1_router.include_router(vendors_router)
api_v1_router.include_router(notifications_router)
api_v1_router.include_router(integrations_router)
api_v1_router.include_router(analytics_router)
api_v1_router.include_router(audit_router)
api_v1_router.include_router(ai_router)
