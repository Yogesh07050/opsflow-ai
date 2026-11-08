"""Organisation lifecycle, membership management and invitations."""

from __future__ import annotations

import re
import secrets
import uuid
from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.exceptions import (
    ConflictError,
    GoneError,
    InvalidStateError,
    NotFoundError,
    PermissionDeniedError,
)
from app.core.pagination import PageParams, paginate_statement
from app.core.permissions import Role
from app.core.security import generate_opaque_token, hash_token
from app.core.time import utcnow
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.auth.models import User
from app.modules.organizations.models import (
    InvitationStatus,
    MemberStatus,
    Organization,
    OrganizationInvitation,
    OrganizationMember,
)
from app.modules.organizations.schemas import (
    InvitationCreate,
    OrganizationCreate,
    OrganizationSummary,
    OrganizationUpdate,
)

_SLUG_STRIP = re.compile(r"[^a-z0-9]+")


def slugify(value: str) -> str:
    slug = _SLUG_STRIP.sub("-", value.lower()).strip("-")
    return slug[:100] or "org"


class OrganizationService:
    def __init__(self, session: AsyncSession, *, settings: Settings | None = None) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.audit = AuditService(session)

    # ── Organisations ───────────────────────────────────────────────────────
    async def _slug_exists(self, slug: str) -> bool:
        stmt = select(Organization.id).where(Organization.slug == slug)
        return (await self.session.execute(stmt)).scalar_one_or_none() is not None

    async def _unique_slug(self, base: str) -> str:
        if not await self._slug_exists(base):
            return base
        for _ in range(10):
            candidate = f"{base[:110]}-{secrets.token_hex(2)}"
            if not await self._slug_exists(candidate):
                return candidate
        raise ConflictError("Could not allocate a unique slug", code="slug_taken")

    async def create(
        self, actor: User, data: OrganizationCreate, *, ip_address: str | None = None
    ) -> tuple[Organization, OrganizationMember]:
        if data.slug:
            if await self._slug_exists(data.slug):
                raise ConflictError("This slug is already in use", code="slug_taken")
            slug = data.slug
        else:
            slug = await self._unique_slug(slugify(data.name))

        organization = Organization(name=data.name, slug=slug, settings={})
        self.session.add(organization)
        await self.session.flush()

        membership = OrganizationMember(
            organization_id=organization.id,
            user_id=actor.id,
            role=Role.OWNER,
            status=MemberStatus.ACTIVE,
        )
        self.session.add(membership)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            raise ConflictError("This slug is already in use", code="slug_taken") from exc

        await self.audit.record(
            event_type=AuditEvent.ORGANIZATION_CREATED,
            entity_type=AuditEntity.ORGANIZATION,
            entity_id=organization.id,
            organization_id=organization.id,
            actor_user_id=actor.id,
            details={"name": organization.name, "slug": organization.slug},
            ip_address=ip_address,
        )
        # Every tenant starts with the standard purchase / expense / vendor workflow templates.
        from app.modules.workflows.definitions import ensure_default_definitions

        await ensure_default_definitions(self.session, organization.id)
        await self.session.commit()
        membership.organization = organization
        return organization, membership

    async def update(
        self,
        organization: Organization,
        data: OrganizationUpdate,
        *,
        actor: User,
        ip_address: str | None = None,
    ) -> Organization:
        changes: dict[str, object] = {}
        if data.name is not None and data.name != organization.name:
            changes["name"] = {"from": organization.name, "to": data.name}
            organization.name = data.name
        if data.settings is not None:
            changes["settings"] = {"keys": sorted(data.settings.keys())}
            organization.settings = data.settings
        if changes:
            await self.audit.record(
                event_type=AuditEvent.ORGANIZATION_UPDATED,
                entity_type=AuditEntity.ORGANIZATION,
                entity_id=organization.id,
                organization_id=organization.id,
                actor_user_id=actor.id,
                details=changes,
                ip_address=ip_address,
            )
        await self.session.commit()
        # updated_at is set server-side (onupdate); reload it now so no lazy async IO happens later.
        await self.session.refresh(organization)
        return organization

    async def summary(self, organization: Organization) -> OrganizationSummary:
        role_rows = (
            await self.session.execute(
                select(OrganizationMember.role, func.count())
                .where(
                    OrganizationMember.organization_id == organization.id,
                    OrganizationMember.status == MemberStatus.ACTIVE,
                )
                .group_by(OrganizationMember.role)
            )
        ).all()
        by_role = dict.fromkeys(Role, 0)
        for role, count in role_rows:
            by_role[Role(role)] = int(count)
        pending = (
            await self.session.execute(
                select(func.count()).where(
                    OrganizationInvitation.organization_id == organization.id,
                    OrganizationInvitation.status == InvitationStatus.PENDING,
                    OrganizationInvitation.expires_at > utcnow(),
                )
            )
        ).scalar_one()
        return OrganizationSummary(
            members_total=sum(by_role.values()),
            members_by_role=by_role,
            pending_invitations=int(pending),
            created_at=organization.created_at,
        )

    # ── Members ─────────────────────────────────────────────────────────────
    async def list_members(
        self, organization_id: uuid.UUID, params: PageParams, *, search: str | None = None
    ) -> tuple[list[OrganizationMember], int]:
        stmt = (
            select(OrganizationMember)
            .join(User, User.id == OrganizationMember.user_id)
            .options(
                selectinload(OrganizationMember.user), selectinload(OrganizationMember.invited_by)
            )
            .where(OrganizationMember.organization_id == organization_id)
            .order_by(OrganizationMember.joined_at.asc(), OrganizationMember.id.asc())
        )
        if search:
            pattern = f"%{search.strip().lower()}%"
            stmt = stmt.where(
                or_(func.lower(User.full_name).like(pattern), User.email.like(pattern))
            )
        return await paginate_statement(self.session, stmt, params)

    async def get_member(
        self, organization_id: uuid.UUID, member_id: uuid.UUID
    ) -> OrganizationMember:
        stmt = (
            select(OrganizationMember)
            .options(
                selectinload(OrganizationMember.user), selectinload(OrganizationMember.invited_by)
            )
            .where(
                OrganizationMember.id == member_id,
                OrganizationMember.organization_id == organization_id,
            )
        )
        member = (await self.session.execute(stmt)).scalar_one_or_none()
        if member is None:
            raise NotFoundError("Member not found", code="member_not_found")
        return member

    async def _count_owners(self, organization_id: uuid.UUID) -> int:
        stmt = select(func.count()).where(
            OrganizationMember.organization_id == organization_id,
            OrganizationMember.role == Role.OWNER,
            OrganizationMember.status == MemberStatus.ACTIVE,
        )
        return int((await self.session.execute(stmt)).scalar_one())

    async def change_role(
        self,
        organization_id: uuid.UUID,
        member_id: uuid.UUID,
        new_role: Role,
        *,
        actor: User,
        ip_address: str | None = None,
    ) -> OrganizationMember:
        member = await self.get_member(organization_id, member_id)
        if member.role == new_role:
            return member
        if (
            member.role == Role.OWNER
            and new_role != Role.OWNER
            and await self._count_owners(organization_id) <= 1
        ):
            raise InvalidStateError(
                "An organisation must keep at least one owner", code="last_owner"
            )
        previous = member.role
        member.role = new_role
        await self.audit.record(
            event_type=AuditEvent.MEMBER_ROLE_CHANGED,
            entity_type=AuditEntity.ORGANIZATION_MEMBER,
            entity_id=member.id,
            organization_id=organization_id,
            actor_user_id=actor.id,
            details={"user_id": str(member.user_id), "from": previous.value, "to": new_role.value},
            ip_address=ip_address,
        )
        await self.session.commit()
        return member

    async def remove_member(
        self,
        organization_id: uuid.UUID,
        member_id: uuid.UUID,
        *,
        actor: User,
        ip_address: str | None = None,
    ) -> None:
        member = await self.get_member(organization_id, member_id)
        if member.role == Role.OWNER and await self._count_owners(organization_id) <= 1:
            raise InvalidStateError(
                "An organisation must keep at least one owner", code="last_owner"
            )
        removed_user_id = member.user_id
        await self.session.delete(member)
        await self.audit.record(
            event_type=AuditEvent.MEMBER_REMOVED,
            entity_type=AuditEntity.ORGANIZATION_MEMBER,
            entity_id=member_id,
            organization_id=organization_id,
            actor_user_id=actor.id,
            details={"user_id": str(removed_user_id), "role": member.role.value},
            ip_address=ip_address,
        )
        await self.session.commit()

    # ── Invitations ─────────────────────────────────────────────────────────
    def accept_url(self, raw_token: str) -> str:
        return f"{self.settings.frontend_url.rstrip('/')}/invitations/{raw_token}"

    async def invite(
        self,
        organization: Organization,
        data: InvitationCreate,
        *,
        actor: User,
        ip_address: str | None = None,
    ) -> tuple[OrganizationInvitation, str]:
        email = str(data.email).strip().lower()

        existing_member = (
            await self.session.execute(
                select(OrganizationMember.id)
                .join(User, User.id == OrganizationMember.user_id)
                .where(OrganizationMember.organization_id == organization.id, User.email == email)
            )
        ).scalar_one_or_none()
        if existing_member is not None:
            raise ConflictError("This person is already a member", code="already_member")

        pending = (
            await self.session.execute(
                select(OrganizationInvitation).where(
                    OrganizationInvitation.organization_id == organization.id,
                    OrganizationInvitation.email == email,
                    OrganizationInvitation.status == InvitationStatus.PENDING,
                )
            )
        ).scalar_one_or_none()
        if pending is not None:
            if pending.expires_at > utcnow():
                raise ConflictError(
                    "An invitation for this e-mail is already pending", code="invitation_pending"
                )
            pending.status = InvitationStatus.EXPIRED

        raw_token = generate_opaque_token(32)
        invitation = OrganizationInvitation(
            organization_id=organization.id,
            email=email,
            role=data.role,
            token_hash=hash_token(raw_token),
            status=InvitationStatus.PENDING,
            invited_by_user_id=actor.id,
            expires_at=utcnow() + timedelta(days=self.settings.invitation_expire_days),
        )
        self.session.add(invitation)
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            raise ConflictError(
                "An invitation for this e-mail is already pending", code="invitation_pending"
            ) from exc

        await self.audit.record(
            event_type=AuditEvent.MEMBER_INVITED,
            entity_type=AuditEntity.ORGANIZATION_INVITATION,
            entity_id=invitation.id,
            organization_id=organization.id,
            actor_user_id=actor.id,
            details={"email": email, "role": data.role.value},
            ip_address=ip_address,
        )
        await self.session.commit()
        await self.session.refresh(invitation, attribute_names=["invited_by"])
        return invitation, raw_token

    async def list_invitations(
        self,
        organization_id: uuid.UUID,
        params: PageParams,
        *,
        status: InvitationStatus | None = InvitationStatus.PENDING,
    ) -> tuple[list[OrganizationInvitation], int]:
        stmt = (
            select(OrganizationInvitation)
            .options(selectinload(OrganizationInvitation.invited_by))
            .where(OrganizationInvitation.organization_id == organization_id)
            .order_by(OrganizationInvitation.created_at.desc())
        )
        if status is not None:
            stmt = stmt.where(OrganizationInvitation.status == status)
        return await paginate_statement(self.session, stmt, params)

    async def revoke_invitation(
        self,
        organization_id: uuid.UUID,
        invitation_id: uuid.UUID,
        *,
        actor: User,
        ip_address: str | None = None,
    ) -> None:
        invitation = (
            await self.session.execute(
                select(OrganizationInvitation).where(
                    OrganizationInvitation.id == invitation_id,
                    OrganizationInvitation.organization_id == organization_id,
                )
            )
        ).scalar_one_or_none()
        if invitation is None:
            raise NotFoundError("Invitation not found", code="invitation_not_found")
        if invitation.status != InvitationStatus.PENDING:
            raise InvalidStateError(
                "Only pending invitations can be revoked", code="invitation_not_pending"
            )
        invitation.status = InvitationStatus.REVOKED
        await self.audit.record(
            event_type=AuditEvent.INVITATION_REVOKED,
            entity_type=AuditEntity.ORGANIZATION_INVITATION,
            entity_id=invitation.id,
            organization_id=organization_id,
            actor_user_id=actor.id,
            details={"email": invitation.email},
            ip_address=ip_address,
        )
        await self.session.commit()

    async def get_invitation_by_token(self, raw_token: str) -> OrganizationInvitation:
        stmt = (
            select(OrganizationInvitation)
            .options(selectinload(OrganizationInvitation.organization))
            .where(OrganizationInvitation.token_hash == hash_token(raw_token))
        )
        invitation = (await self.session.execute(stmt)).scalar_one_or_none()
        if invitation is None:
            raise NotFoundError("Invitation not found", code="invitation_not_found")
        return invitation

    async def accept_invitation(
        self, user: User, raw_token: str, *, ip_address: str | None = None
    ) -> OrganizationMember:
        invitation = await self.get_invitation_by_token(raw_token)

        if invitation.status == InvitationStatus.ACCEPTED:
            raise InvalidStateError("This invitation has already been used", code="invitation_used")
        if invitation.status == InvitationStatus.REVOKED:
            raise GoneError("This invitation was revoked", code="invitation_revoked")
        if invitation.status == InvitationStatus.EXPIRED or invitation.expires_at <= utcnow():
            if invitation.status != InvitationStatus.EXPIRED:
                invitation.status = InvitationStatus.EXPIRED
                await self.session.commit()
            raise GoneError("This invitation has expired", code="invitation_expired")
        if invitation.email != user.email:
            raise PermissionDeniedError(
                "This invitation was issued to a different e-mail address",
                code="invitation_email_mismatch",
            )

        already = (
            await self.session.execute(
                select(OrganizationMember).where(
                    OrganizationMember.organization_id == invitation.organization_id,
                    OrganizationMember.user_id == user.id,
                )
            )
        ).scalar_one_or_none()
        if already is not None:
            invitation.status = InvitationStatus.ACCEPTED
            invitation.accepted_at = utcnow()
            invitation.accepted_by_user_id = user.id
            await self.session.commit()
            raise ConflictError(
                "You are already a member of this organisation", code="already_member"
            )

        membership = OrganizationMember(
            organization_id=invitation.organization_id,
            user_id=user.id,
            role=invitation.role,
            status=MemberStatus.ACTIVE,
            invited_by_user_id=invitation.invited_by_user_id,
        )
        self.session.add(membership)
        invitation.status = InvitationStatus.ACCEPTED
        invitation.accepted_at = utcnow()
        invitation.accepted_by_user_id = user.id
        try:
            await self.session.flush()
        except IntegrityError as exc:
            await self.session.rollback()
            raise ConflictError(
                "You are already a member of this organisation", code="already_member"
            ) from exc

        await self.audit.record(
            event_type=AuditEvent.INVITATION_ACCEPTED,
            entity_type=AuditEntity.ORGANIZATION_INVITATION,
            entity_id=invitation.id,
            organization_id=invitation.organization_id,
            actor_user_id=user.id,
            details={"role": invitation.role.value, "member_id": str(membership.id)},
            ip_address=ip_address,
        )
        await self.session.commit()
        membership.organization = invitation.organization
        return membership
