"""Role-based access control.

Roles are assigned per organisation membership. Permissions are the unit the
API checks; the mapping below is the single source of truth and is covered by
unit tests. Authorization is always enforced server-side.
"""

from __future__ import annotations

from enum import StrEnum


class Role(StrEnum):
    OWNER = "OWNER"
    ADMIN = "ADMIN"
    MANAGER = "MANAGER"
    EMPLOYEE = "EMPLOYEE"


class Permission(StrEnum):
    # Organisation & membership
    ORGANIZATION_VIEW = "organization:view"
    ORGANIZATION_MANAGE = "organization:manage"
    MEMBERS_VIEW = "members:view"
    MEMBERS_MANAGE = "members:manage"
    POLICIES_MANAGE = "policies:manage"
    # Operation requests
    REQUESTS_CREATE = "requests:create"
    REQUESTS_VIEW_OWN = "requests:view_own"
    REQUESTS_VIEW_ALL = "requests:view_all"
    REQUESTS_MANAGE = "requests:manage"
    # Documents
    DOCUMENTS_VIEW_ALL = "documents:view_all"
    # Approvals
    APPROVALS_DECIDE = "approvals:decide"
    APPROVALS_VIEW_ALL = "approvals:view_all"
    # Workflows & executions
    WORKFLOWS_VIEW = "workflows:view"
    WORKFLOWS_MANAGE = "workflows:manage"
    # Business registers
    EXPENSES_VIEW_ALL = "expenses:view_all"
    PURCHASES_VIEW_ALL = "purchases:view_all"
    VENDORS_VIEW = "vendors:view"
    VENDORS_MANAGE = "vendors:manage"
    # Platform
    INTEGRATIONS_MANAGE = "integrations:manage"
    ANALYTICS_VIEW = "analytics:view"
    AUDIT_VIEW = "audit:view"


_EVERYONE: frozenset[Permission] = frozenset(
    {
        Permission.ORGANIZATION_VIEW,
        Permission.MEMBERS_VIEW,
        Permission.REQUESTS_CREATE,
        Permission.REQUESTS_VIEW_OWN,
        Permission.VENDORS_VIEW,
    }
)

_MANAGER: frozenset[Permission] = _EVERYONE | {
    Permission.REQUESTS_VIEW_ALL,
    Permission.DOCUMENTS_VIEW_ALL,
    Permission.APPROVALS_DECIDE,
    Permission.WORKFLOWS_VIEW,
    Permission.EXPENSES_VIEW_ALL,
    Permission.PURCHASES_VIEW_ALL,
    Permission.ANALYTICS_VIEW,
    Permission.AUDIT_VIEW,
}

_ADMIN: frozenset[Permission] = _MANAGER | {
    Permission.REQUESTS_MANAGE,
    Permission.APPROVALS_VIEW_ALL,
    Permission.WORKFLOWS_MANAGE,
    Permission.VENDORS_MANAGE,
    Permission.INTEGRATIONS_MANAGE,
}

_OWNER: frozenset[Permission] = _ADMIN | {
    Permission.ORGANIZATION_MANAGE,
    Permission.MEMBERS_MANAGE,
    Permission.POLICIES_MANAGE,
}

ROLE_PERMISSIONS: dict[Role, frozenset[Permission]] = {
    Role.OWNER: _OWNER,
    Role.ADMIN: _ADMIN,
    Role.MANAGER: _MANAGER,
    Role.EMPLOYEE: _EVERYONE,
}

# Higher rank = more privilege. Used for "cannot escalate above yourself" style checks.
ROLE_RANK: dict[Role, int] = {Role.EMPLOYEE: 1, Role.MANAGER: 2, Role.ADMIN: 3, Role.OWNER: 4}


def permissions_for(role: Role) -> frozenset[Permission]:
    return ROLE_PERMISSIONS[role]


def has_permission(role: Role, permission: Permission) -> bool:
    return permission in ROLE_PERMISSIONS[role]


def missing_permissions(role: Role, required: tuple[Permission, ...]) -> list[Permission]:
    granted = ROLE_PERMISSIONS[role]
    return [perm for perm in required if perm not in granted]
