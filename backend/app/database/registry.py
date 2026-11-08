"""Import every ORM model so ``Base.metadata`` is complete.

Alembic's autogenerate and the test-suite import this module; application code
should import models from their own modules.
"""

from __future__ import annotations

from app.database.base import Base
from app.modules.ai import models as ai_models
from app.modules.approvals import models as approval_models
from app.modules.audit import models as audit_models
from app.modules.auth import models as auth_models
from app.modules.documents import models as document_models
from app.modules.expenses import models as expense_models
from app.modules.integrations import models as integration_models
from app.modules.notifications import models as notification_models
from app.modules.operations import models as operation_models
from app.modules.organizations import models as organization_models
from app.modules.purchases import models as purchase_models
from app.modules.vendors import models as vendor_models
from app.modules.workflows import models as workflow_models

__all__ = [
    "Base",
    "ai_models",
    "approval_models",
    "audit_models",
    "auth_models",
    "document_models",
    "expense_models",
    "integration_models",
    "notification_models",
    "operation_models",
    "organization_models",
    "purchase_models",
    "vendor_models",
    "workflow_models",
]
