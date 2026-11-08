"""FastAPI dependencies: database session, authentication, tenant context, RBAC."""

from __future__ import annotations

import uuid
from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.exceptions import AuthenticationError, PermissionDeniedError
from app.core.permissions import Permission, Role, missing_permissions, permissions_for
from app.core.security import AccessTokenPayload, decode_access_token
from app.database.session import get_db
from app.modules.auth.models import User
from app.modules.auth.service import RequestMeta
from app.modules.organizations.models import MemberStatus, Organization, OrganizationMember

DbSession = Annotated[AsyncSession, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]

_bearer = HTTPBearer(auto_error=False, description="Access token issued by /auth/login")


def get_request_meta(request: Request) -> RequestMeta:
    client_ip = request.client.host if request.client else None
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        client_ip = forwarded.split(",")[0].strip() or client_ip
    return RequestMeta(ip_address=client_ip, user_agent=request.headers.get("user-agent"))


RequestMetaDep = Annotated[RequestMeta, Depends(get_request_meta)]


async def get_token_payload(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    settings: SettingsDep,
) -> AccessTokenPayload:
    if credentials is None or not credentials.credentials:
        raise AuthenticationError("Authentication required", code="not_authenticated")
    return decode_access_token(credentials.credentials, settings)


TokenPayload = Annotated[AccessTokenPayload, Depends(get_token_payload)]


async def get_current_user(payload: TokenPayload, db: DbSession) -> User:
    user = await db.get(User, payload.sub)
    if user is None:
        raise AuthenticationError("User no longer exists", code="user_not_found")
    if not user.is_active:
        raise AuthenticationError("This account has been disabled", code="account_disabled")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


@dataclass(frozen=True)
class OrgContext:
    """Everything an org-scoped endpoint needs about the caller."""

    user: User
    organization: Organization
    membership: OrganizationMember

    @property
    def organization_id(self) -> uuid.UUID:
        return self.organization.id

    @property
    def role(self) -> Role:
        return self.membership.role

    @property
    def permissions(self) -> frozenset[Permission]:
        return permissions_for(self.role)

    def has(self, permission: Permission) -> bool:
        return permission in self.permissions


async def get_org_context(payload: TokenPayload, user: CurrentUser, db: DbSession) -> OrgContext:
    """Resolve the active organisation from the token and verify membership in the database.

    The role embedded in the token is informational only; the membership row is
    the source of truth so removals and role changes apply immediately.
    """
    if payload.org is None:
        raise PermissionDeniedError(
            "No active organisation. Create or join an organisation first.",
            code="no_active_organization",
        )
    stmt = (
        select(OrganizationMember)
        .options(selectinload(OrganizationMember.organization))
        .join(Organization, Organization.id == OrganizationMember.organization_id)
        .where(
            OrganizationMember.user_id == user.id,
            OrganizationMember.organization_id == payload.org,
            OrganizationMember.status == MemberStatus.ACTIVE,
            Organization.is_active.is_(True),
        )
    )
    membership = (await db.execute(stmt)).scalar_one_or_none()
    if membership is None:
        raise PermissionDeniedError(
            "You are not an active member of this organisation", code="not_a_member"
        )
    return OrgContext(user=user, organization=membership.organization, membership=membership)


CurrentOrg = Annotated[OrgContext, Depends(get_org_context)]


def require_permissions(
    *required: Permission,
) -> Callable[..., Coroutine[Any, Any, OrgContext]]:
    """Dependency factory: ``ctx: OrgContext = Depends(require_permissions(Permission.X))``."""

    async def _dependency(ctx: CurrentOrg) -> OrgContext:
        missing = missing_permissions(ctx.role, required)
        if missing:
            raise PermissionDeniedError(
                "Your role does not allow this action",
                code="insufficient_permissions",
                details={
                    "required": [p.value for p in required],
                    "missing": [p.value for p in missing],
                },
            )
        return ctx

    return _dependency
