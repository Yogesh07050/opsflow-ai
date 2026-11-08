from __future__ import annotations

import itertools

from app.core.permissions import (
    ROLE_PERMISSIONS,
    ROLE_RANK,
    Permission,
    Role,
    has_permission,
    missing_permissions,
    permissions_for,
)


def test_every_role_has_a_permission_set() -> None:
    assert set(ROLE_PERMISSIONS) == set(Role)
    assert set(ROLE_RANK) == set(Role)


def test_owner_has_every_permission() -> None:
    assert permissions_for(Role.OWNER) == frozenset(Permission)


def test_permissions_form_a_strict_hierarchy() -> None:
    ordered = sorted(Role, key=lambda r: ROLE_RANK[r])
    for lower, higher in itertools.pairwise(ordered):
        assert permissions_for(lower) < permissions_for(higher), (
            f"{lower} should be a strict subset of {higher}"
        )


def test_employee_cannot_approve_or_manage() -> None:
    employee = permissions_for(Role.EMPLOYEE)
    for forbidden in (
        Permission.APPROVALS_DECIDE,
        Permission.MEMBERS_MANAGE,
        Permission.ORGANIZATION_MANAGE,
        Permission.POLICIES_MANAGE,
        Permission.INTEGRATIONS_MANAGE,
        Permission.REQUESTS_VIEW_ALL,
        Permission.AUDIT_VIEW,
    ):
        assert forbidden not in employee
    assert Permission.REQUESTS_CREATE in employee
    assert Permission.REQUESTS_VIEW_OWN in employee


def test_manager_can_approve_but_not_administer() -> None:
    assert has_permission(Role.MANAGER, Permission.APPROVALS_DECIDE)
    assert has_permission(Role.MANAGER, Permission.REQUESTS_VIEW_ALL)
    assert not has_permission(Role.MANAGER, Permission.MEMBERS_MANAGE)
    assert not has_permission(Role.MANAGER, Permission.WORKFLOWS_MANAGE)
    assert not has_permission(Role.MANAGER, Permission.INTEGRATIONS_MANAGE)


def test_admin_manages_operations_but_not_members_or_policies() -> None:
    assert has_permission(Role.ADMIN, Permission.WORKFLOWS_MANAGE)
    assert has_permission(Role.ADMIN, Permission.INTEGRATIONS_MANAGE)
    assert has_permission(Role.ADMIN, Permission.REQUESTS_MANAGE)
    assert not has_permission(Role.ADMIN, Permission.MEMBERS_MANAGE)
    assert not has_permission(Role.ADMIN, Permission.ORGANIZATION_MANAGE)
    assert not has_permission(Role.ADMIN, Permission.POLICIES_MANAGE)


def test_missing_permissions_reports_only_the_gaps() -> None:
    missing = missing_permissions(
        Role.EMPLOYEE, (Permission.REQUESTS_CREATE, Permission.APPROVALS_DECIDE)
    )
    assert missing == [Permission.APPROVALS_DECIDE]
    assert missing_permissions(Role.OWNER, tuple(Permission)) == []
