from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.deps import (
    CurrentOrg,
    CurrentUser,
    DbSession,
    OrgContext,
    RequestMetaDep,
    SettingsDep,
    require_permissions,
)
from app.core.pagination import Page, PageParamsDep
from app.core.permissions import Permission
from app.core.schemas import ErrorResponse, OrganizationBrief
from app.modules.auth.service import AuthService
from app.modules.organizations.models import InvitationStatus
from app.modules.organizations.schemas import (
    InvitationAccept,
    InvitationCreate,
    InvitationCreated,
    InvitationPreview,
    InvitationRead,
    MemberRead,
    MemberRoleUpdate,
    MyMembershipRead,
    OrganizationCreate,
    OrganizationRead,
    OrganizationSummary,
    OrganizationUpdate,
)
from app.modules.organizations.service import OrganizationService

router = APIRouter(prefix="/organizations", tags=["organizations"])

_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse},
    403: {"model": ErrorResponse},
    404: {"model": ErrorResponse},
    409: {"model": ErrorResponse},
    422: {"model": ErrorResponse},
}

ManageOrg = Annotated[OrgContext, Depends(require_permissions(Permission.ORGANIZATION_MANAGE))]
ViewMembers = Annotated[OrgContext, Depends(require_permissions(Permission.MEMBERS_VIEW))]
ManageMembers = Annotated[OrgContext, Depends(require_permissions(Permission.MEMBERS_MANAGE))]


# ── Organisations ───────────────────────────────────────────────────────────
@router.post(
    "",
    response_model=OrganizationRead,
    status_code=status.HTTP_201_CREATED,
    responses=_ERRORS,
    summary="Create an organisation (caller becomes OWNER)",
)
async def create_organization(
    data: OrganizationCreate,
    user: CurrentUser,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> OrganizationRead:
    organization, _ = await OrganizationService(db, settings=settings).create(
        user, data, ip_address=meta.ip_address
    )
    return OrganizationRead.model_validate(organization)


@router.get(
    "", response_model=list[MyMembershipRead], summary="Organisations the caller belongs to"
)
async def list_my_organizations(
    user: CurrentUser, db: DbSession, settings: SettingsDep
) -> list[MyMembershipRead]:
    memberships = await AuthService(db, settings=settings).list_memberships(user.id)
    return [MyMembershipRead.model_validate(m) for m in memberships]


@router.get(
    "/current", response_model=OrganizationRead, responses=_ERRORS, summary="Active organisation"
)
async def get_current_organization(ctx: CurrentOrg) -> OrganizationRead:
    return OrganizationRead.model_validate(ctx.organization)


@router.patch(
    "/current",
    response_model=OrganizationRead,
    responses=_ERRORS,
    summary="Update the active organisation",
)
async def update_current_organization(
    data: OrganizationUpdate,
    ctx: ManageOrg,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> OrganizationRead:
    organization = await OrganizationService(db, settings=settings).update(
        ctx.organization, data, actor=ctx.user, ip_address=meta.ip_address
    )
    return OrganizationRead.model_validate(organization)


@router.get(
    "/current/summary",
    response_model=OrganizationSummary,
    responses=_ERRORS,
    summary="Membership counts for the dashboard",
)
async def get_current_summary(
    ctx: CurrentOrg, db: DbSession, settings: SettingsDep
) -> OrganizationSummary:
    return await OrganizationService(db, settings=settings).summary(ctx.organization)


# ── Members ─────────────────────────────────────────────────────────────────
@router.get("/members", response_model=Page[MemberRead], responses=_ERRORS, summary="List members")
async def list_members(
    ctx: ViewMembers,
    db: DbSession,
    settings: SettingsDep,
    params: PageParamsDep,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> Page[MemberRead]:
    items, total = await OrganizationService(db, settings=settings).list_members(
        ctx.organization_id, params, search=search
    )
    return Page.build([MemberRead.model_validate(m) for m in items], total, params)


@router.post(
    "/members",
    response_model=InvitationCreated,
    status_code=status.HTTP_201_CREATED,
    responses=_ERRORS,
    summary="Invite a member (creates an invitation)",
)
async def invite_member(
    data: InvitationCreate,
    ctx: ManageMembers,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> InvitationCreated:
    service = OrganizationService(db, settings=settings)
    invitation, raw_token = await service.invite(
        ctx.organization, data, actor=ctx.user, ip_address=meta.ip_address
    )
    base = InvitationRead.model_validate(invitation)
    return InvitationCreated(
        **base.model_dump(), token=raw_token, accept_url=service.accept_url(raw_token)
    )


@router.patch(
    "/members/{member_id}",
    response_model=MemberRead,
    responses=_ERRORS,
    summary="Change a member's role",
)
async def change_member_role(
    member_id: uuid.UUID,
    data: MemberRoleUpdate,
    ctx: ManageMembers,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> MemberRead:
    member = await OrganizationService(db, settings=settings).change_role(
        ctx.organization_id, member_id, data.role, actor=ctx.user, ip_address=meta.ip_address
    )
    return MemberRead.model_validate(member)


@router.delete(
    "/members/{member_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_ERRORS,
    summary="Remove a member",
)
async def remove_member(
    member_id: uuid.UUID,
    ctx: ManageMembers,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> Response:
    await OrganizationService(db, settings=settings).remove_member(
        ctx.organization_id, member_id, actor=ctx.user, ip_address=meta.ip_address
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── Invitations ─────────────────────────────────────────────────────────────
@router.get(
    "/invitations",
    response_model=Page[InvitationRead],
    responses=_ERRORS,
    summary="List invitations",
)
async def list_invitations(
    ctx: ManageMembers,
    db: DbSession,
    settings: SettingsDep,
    params: PageParamsDep,
    status_filter: Annotated[
        InvitationStatus | None, Query(alias="status")
    ] = InvitationStatus.PENDING,
) -> Page[InvitationRead]:
    items, total = await OrganizationService(db, settings=settings).list_invitations(
        ctx.organization_id, params, status=status_filter
    )
    return Page.build([InvitationRead.model_validate(i) for i in items], total, params)


@router.delete(
    "/invitations/{invitation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_ERRORS,
    summary="Revoke a pending invitation",
)
async def revoke_invitation(
    invitation_id: uuid.UUID,
    ctx: ManageMembers,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> Response:
    await OrganizationService(db, settings=settings).revoke_invitation(
        ctx.organization_id, invitation_id, actor=ctx.user, ip_address=meta.ip_address
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/invitations/{token}/preview",
    response_model=InvitationPreview,
    responses={404: {"model": ErrorResponse}},
    summary="Public preview of an invitation (for the accept page)",
)
async def preview_invitation(token: str, db: DbSession, settings: SettingsDep) -> InvitationPreview:
    invitation = await OrganizationService(db, settings=settings).get_invitation_by_token(token)
    return InvitationPreview(
        organization=OrganizationBrief.model_validate(invitation.organization),
        email=invitation.email,
        role=invitation.role,
        status=invitation.status.value,
        expires_at=invitation.expires_at,
    )


@router.post(
    "/invitations/accept",
    response_model=MyMembershipRead,
    responses=_ERRORS,
    summary="Accept an invitation as the authenticated user",
)
async def accept_invitation(
    data: InvitationAccept,
    user: CurrentUser,
    db: DbSession,
    settings: SettingsDep,
    meta: RequestMetaDep,
) -> MyMembershipRead:
    membership = await OrganizationService(db, settings=settings).accept_invitation(
        user, data.token, ip_address=meta.ip_address
    )
    return MyMembershipRead.model_validate(membership)
