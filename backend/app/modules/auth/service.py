"""Registration, login, refresh-token rotation and organisation switching."""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.exceptions import AuthenticationError, ConflictError, PermissionDeniedError
from app.core.permissions import Role
from app.core.security import (
    PasswordService,
    create_access_token,
    generate_opaque_token,
    hash_token,
)
from app.core.time import utcnow
from app.modules.audit.events import AuditEntity, AuditEvent
from app.modules.audit.service import AuditService
from app.modules.auth.models import RefreshToken, User
from app.modules.auth.schemas import RegisterRequest
from app.modules.organizations.models import MemberStatus, Organization, OrganizationMember

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RequestMeta:
    ip_address: str | None = None
    user_agent: str | None = None


@dataclass(frozen=True)
class TokenBundle:
    access_token: str
    expires_in: int
    refresh_token: str
    refresh_expires_at: datetime
    organization: Organization | None
    role: Role | None


def normalize_email(email: str) -> str:
    return email.strip().lower()


class AuthService:
    def __init__(
        self,
        session: AsyncSession,
        *,
        settings: Settings | None = None,
        password_service: PasswordService | None = None,
    ) -> None:
        self.session = session
        self.settings = settings or get_settings()
        self.passwords = password_service or PasswordService(self.settings)
        self.audit = AuditService(session)

    # ── Users ───────────────────────────────────────────────────────────────
    async def get_user_by_email(self, email: str) -> User | None:
        stmt = select(User).where(User.email == normalize_email(email))
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_user(self, user_id: uuid.UUID) -> User | None:
        return await self.session.get(User, user_id)

    async def register(self, data: RegisterRequest, meta: RequestMeta) -> tuple[User, TokenBundle]:
        email = normalize_email(str(data.email))
        if await self.get_user_by_email(email) is not None:
            raise ConflictError("An account with this e-mail already exists", code="email_taken")

        user = User(
            email=email,
            hashed_password=self.passwords.hash(data.password),
            full_name=data.full_name,
        )
        self.session.add(user)
        try:
            await self.session.flush()
        except IntegrityError as exc:  # concurrent registration with the same address
            await self.session.rollback()
            raise ConflictError(
                "An account with this e-mail already exists", code="email_taken"
            ) from exc

        await self.audit.record(
            event_type=AuditEvent.USER_REGISTERED,
            entity_type=AuditEntity.USER,
            entity_id=user.id,
            actor_user_id=user.id,
            details={"email": user.email},
            ip_address=meta.ip_address,
        )
        bundle = await self.issue_tokens(user, organization_id=None, meta=meta)
        await self.session.commit()
        return user, bundle

    async def authenticate(
        self,
        email: str,
        password: str,
        meta: RequestMeta,
        *,
        organization_id: uuid.UUID | None = None,
    ) -> tuple[User, TokenBundle]:
        user = await self.get_user_by_email(email)
        if user is None:
            self.passwords.dummy_verify(password)
            raise AuthenticationError("Invalid e-mail or password", code="invalid_credentials")

        if not self.passwords.verify(user.hashed_password, password):
            await self.audit.record(
                event_type=AuditEvent.USER_LOGIN_FAILED,
                entity_type=AuditEntity.USER,
                entity_id=user.id,
                details={"reason": "invalid_password"},
                ip_address=meta.ip_address,
            )
            await self.session.commit()
            raise AuthenticationError("Invalid e-mail or password", code="invalid_credentials")

        if not user.is_active:
            raise PermissionDeniedError("This account has been disabled", code="account_disabled")

        if self.passwords.needs_rehash(user.hashed_password):
            user.hashed_password = self.passwords.hash(password)

        membership = (
            await self._require_active_membership(user.id, organization_id)
            if organization_id
            else await self.default_membership(user.id)
        )
        user.last_login_at = utcnow()
        await self.audit.record(
            event_type=AuditEvent.USER_LOGGED_IN,
            entity_type=AuditEntity.USER,
            entity_id=user.id,
            actor_user_id=user.id,
            organization_id=membership.organization_id if membership else None,
            ip_address=meta.ip_address,
            details={"user_agent": meta.user_agent},
        )
        bundle = await self.issue_tokens(
            user, organization_id=membership.organization_id if membership else None, meta=meta
        )
        await self.session.commit()
        return user, bundle

    # ── Memberships ─────────────────────────────────────────────────────────
    async def default_membership(self, user_id: uuid.UUID) -> OrganizationMember | None:
        stmt = (
            select(OrganizationMember)
            .join(Organization, Organization.id == OrganizationMember.organization_id)
            .where(
                OrganizationMember.user_id == user_id,
                OrganizationMember.status == MemberStatus.ACTIVE,
                Organization.is_active.is_(True),
            )
            .order_by(OrganizationMember.joined_at.asc())
            .limit(1)
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_active_membership(
        self, user_id: uuid.UUID, organization_id: uuid.UUID
    ) -> OrganizationMember | None:
        stmt = (
            select(OrganizationMember)
            .options(selectinload(OrganizationMember.organization))
            .join(Organization, Organization.id == OrganizationMember.organization_id)
            .where(
                OrganizationMember.user_id == user_id,
                OrganizationMember.organization_id == organization_id,
                OrganizationMember.status == MemberStatus.ACTIVE,
                Organization.is_active.is_(True),
            )
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def _require_active_membership(
        self, user_id: uuid.UUID, organization_id: uuid.UUID
    ) -> OrganizationMember:
        membership = await self.get_active_membership(user_id, organization_id)
        if membership is None:
            raise PermissionDeniedError(
                "You are not an active member of this organisation", code="not_a_member"
            )
        return membership

    async def list_memberships(self, user_id: uuid.UUID) -> list[OrganizationMember]:
        stmt = (
            select(OrganizationMember)
            .options(selectinload(OrganizationMember.organization))
            .join(Organization, Organization.id == OrganizationMember.organization_id)
            .where(OrganizationMember.user_id == user_id, Organization.is_active.is_(True))
            .order_by(OrganizationMember.joined_at.asc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    # ── Tokens ──────────────────────────────────────────────────────────────
    async def issue_tokens(
        self,
        user: User,
        *,
        organization_id: uuid.UUID | None,
        meta: RequestMeta,
        family_id: uuid.UUID | None = None,
    ) -> TokenBundle:
        organization: Organization | None = None
        role: Role | None = None
        if organization_id is not None:
            membership = await self._require_active_membership(user.id, organization_id)
            organization = membership.organization
            role = membership.role

        access_token, expires_in = create_access_token(
            user_id=user.id,
            organization_id=organization_id,
            role=role.value if role else None,
            settings=self.settings,
        )
        raw_refresh = generate_opaque_token()
        refresh_expires_at = utcnow() + timedelta(days=self.settings.refresh_token_expire_days)
        self.session.add(
            RefreshToken(
                user_id=user.id,
                organization_id=organization_id,
                token_hash=hash_token(raw_refresh),
                family_id=family_id or uuid.uuid4(),
                expires_at=refresh_expires_at,
                user_agent=(meta.user_agent or "")[:512] or None,
                ip_address=meta.ip_address,
            )
        )
        await self.session.flush()
        return TokenBundle(
            access_token=access_token,
            expires_in=expires_in,
            refresh_token=raw_refresh,
            refresh_expires_at=refresh_expires_at,
            organization=organization,
            role=role,
        )

    async def _load_refresh_token(self, raw_token: str) -> RefreshToken | None:
        stmt = (
            select(RefreshToken)
            .options(selectinload(RefreshToken.user))
            .where(RefreshToken.token_hash == hash_token(raw_token))
            .with_for_update()
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def _revoke_family(self, user_id: uuid.UUID, family_id: uuid.UUID) -> None:
        await self.session.execute(
            update(RefreshToken)
            .where(
                RefreshToken.user_id == user_id,
                RefreshToken.family_id == family_id,
                RefreshToken.revoked_at.is_(None),
            )
            .values(revoked_at=utcnow())
        )

    async def refresh(self, raw_token: str, meta: RequestMeta) -> tuple[User, TokenBundle]:
        token = await self._load_refresh_token(raw_token)
        if token is None:
            raise AuthenticationError("Refresh token is invalid", code="refresh_invalid")

        if token.is_revoked:
            # A rotated-out token being presented again means it leaked: kill the family.
            await self._revoke_family(token.user_id, token.family_id)
            await self.audit.record(
                event_type=AuditEvent.USER_TOKEN_REUSE_DETECTED,
                entity_type=AuditEntity.USER,
                entity_id=token.user_id,
                details={"family_id": str(token.family_id)},
                ip_address=meta.ip_address,
            )
            await self.session.commit()
            logger.warning("Refresh token reuse detected for user %s", token.user_id)
            raise AuthenticationError("Refresh token has been revoked", code="refresh_revoked")

        if token.is_expired:
            raise AuthenticationError("Refresh token has expired", code="refresh_expired")

        user = token.user
        if not user.is_active:
            raise AuthenticationError("This account has been disabled", code="account_disabled")

        organization_id = token.organization_id
        if (
            organization_id is not None
            and await self.get_active_membership(user.id, organization_id) is None
        ):
            # Membership was removed since the token was issued — fall back gracefully.
            fallback = await self.default_membership(user.id)
            organization_id = fallback.organization_id if fallback else None

        bundle = await self.issue_tokens(
            user, organization_id=organization_id, meta=meta, family_id=token.family_id
        )
        new_row = (
            await self.session.execute(
                select(RefreshToken.id).where(
                    RefreshToken.token_hash == hash_token(bundle.refresh_token)
                )
            )
        ).scalar_one()
        token.revoked_at = utcnow()
        token.replaced_by_id = new_row
        await self.session.commit()
        return user, bundle

    async def logout(self, raw_token: str | None, meta: RequestMeta) -> None:
        if not raw_token:
            return
        token = await self._load_refresh_token(raw_token)
        if token is None or token.is_revoked:
            return
        token.revoked_at = utcnow()
        await self.audit.record(
            event_type=AuditEvent.USER_LOGGED_OUT,
            entity_type=AuditEntity.USER,
            entity_id=token.user_id,
            actor_user_id=token.user_id,
            organization_id=token.organization_id,
            ip_address=meta.ip_address,
        )
        await self.session.commit()

    async def switch_organization(
        self,
        user: User,
        organization_id: uuid.UUID,
        *,
        current_refresh_token: str | None,
        meta: RequestMeta,
    ) -> TokenBundle:
        membership = await self._require_active_membership(user.id, organization_id)
        family_id: uuid.UUID | None = None
        if current_refresh_token:
            token = await self._load_refresh_token(current_refresh_token)
            if token is not None and token.user_id == user.id and not token.is_revoked:
                token.revoked_at = utcnow()
                family_id = token.family_id
        bundle = await self.issue_tokens(
            user, organization_id=organization_id, meta=meta, family_id=family_id
        )
        await self.audit.record(
            event_type=AuditEvent.USER_SWITCHED_ORGANIZATION,
            entity_type=AuditEntity.ORGANIZATION,
            entity_id=organization_id,
            actor_user_id=user.id,
            organization_id=membership.organization_id,
            ip_address=meta.ip_address,
        )
        await self.session.commit()
        return bundle
