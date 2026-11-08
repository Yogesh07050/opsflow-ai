"""Password hashing (Argon2id) and JWT access-token helpers."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

import jwt
from argon2 import PasswordHasher
from argon2 import exceptions as argon2_exceptions
from argon2.low_level import Type as Argon2Type
from pydantic import BaseModel, ValidationError

from app.core.config import Settings, get_settings
from app.core.exceptions import AuthenticationError


class PasswordService:
    """Argon2id hashing with parameters taken from settings."""

    def __init__(self, settings: Settings | None = None) -> None:
        settings = settings or get_settings()
        self._hasher = PasswordHasher(
            time_cost=settings.argon2_time_cost,
            memory_cost=settings.argon2_memory_cost,
            parallelism=settings.argon2_parallelism,
            type=Argon2Type.ID,
        )
        # Used to keep timing comparable when the e-mail address is unknown.
        self._dummy_hash = self._hasher.hash(secrets.token_urlsafe(16))

    def hash(self, password: str) -> str:
        return self._hasher.hash(password)

    def verify(self, hashed: str, password: str) -> bool:
        try:
            return self._hasher.verify(hashed, password)
        except (
            argon2_exceptions.VerifyMismatchError,
            argon2_exceptions.VerificationError,
            argon2_exceptions.InvalidHashError,
        ):
            return False

    def dummy_verify(self, password: str) -> None:
        """Burn roughly the same CPU time as a real verification."""
        self.verify(self._dummy_hash, password)

    def needs_rehash(self, hashed: str) -> bool:
        try:
            return self._hasher.check_needs_rehash(hashed)
        except argon2_exceptions.InvalidHashError:
            return True


class AccessTokenPayload(BaseModel):
    sub: uuid.UUID
    org: uuid.UUID | None = None
    role: str | None = None
    typ: Literal["access"]
    jti: str
    iat: int
    exp: int


def create_access_token(
    *,
    user_id: uuid.UUID,
    organization_id: uuid.UUID | None,
    role: str | None,
    settings: Settings | None = None,
    expires_delta: timedelta | None = None,
) -> tuple[str, int]:
    """Return ``(token, expires_in_seconds)``."""
    settings = settings or get_settings()
    delta = expires_delta or timedelta(minutes=settings.access_token_expire_minutes)
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "org": str(organization_id) if organization_id else None,
        "role": role,
        "typ": "access",
        "jti": uuid.uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int((now + delta).timestamp()),
    }
    token = jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)
    return token, int(delta.total_seconds())


def decode_access_token(token: str, settings: Settings | None = None) -> AccessTokenPayload:
    settings = settings or get_settings()
    try:
        raw = jwt.decode(
            token,
            settings.secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["exp", "iat", "sub", "jti"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise AuthenticationError("Access token has expired", code="token_expired") from exc
    except jwt.InvalidTokenError as exc:
        raise AuthenticationError("Invalid access token", code="token_invalid") from exc
    try:
        payload = AccessTokenPayload.model_validate(raw)
    except ValidationError as exc:
        raise AuthenticationError("Invalid access token", code="token_invalid") from exc
    return payload


def generate_opaque_token(nbytes: int = 48) -> str:
    """Random URL-safe token for refresh tokens and invitations."""
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    """Tokens are stored hashed; SHA-256 is adequate for high-entropy random secrets."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
