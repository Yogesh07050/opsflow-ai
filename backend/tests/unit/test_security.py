from __future__ import annotations

import uuid
from datetime import timedelta

import jwt
import pytest

from app.core.config import get_settings
from app.core.exceptions import AuthenticationError
from app.core.security import (
    PasswordService,
    create_access_token,
    decode_access_token,
    generate_opaque_token,
    hash_token,
)


class TestPasswordService:
    def test_hash_uses_argon2id(self) -> None:
        service = PasswordService()
        hashed = service.hash("correct horse battery staple")
        assert hashed.startswith("$argon2id$")

    def test_verify_round_trip(self) -> None:
        service = PasswordService()
        hashed = service.hash("my-password-123")
        assert service.verify(hashed, "my-password-123") is True
        assert service.verify(hashed, "my-password-124") is False

    def test_verify_rejects_garbage_hash(self) -> None:
        service = PasswordService()
        assert service.verify("not-a-hash", "anything") is False
        assert service.needs_rehash("not-a-hash") is True

    def test_fresh_hash_does_not_need_rehash(self) -> None:
        service = PasswordService()
        assert service.needs_rehash(service.hash("abc123xyz!")) is False

    def test_hashes_are_salted(self) -> None:
        service = PasswordService()
        assert service.hash("same") != service.hash("same")


class TestAccessTokens:
    def test_round_trip(self) -> None:
        user_id, org_id = uuid.uuid4(), uuid.uuid4()
        token, expires_in = create_access_token(
            user_id=user_id, organization_id=org_id, role="OWNER"
        )
        payload = decode_access_token(token)
        assert payload.sub == user_id
        assert payload.org == org_id
        assert payload.role == "OWNER"
        assert payload.typ == "access"
        assert expires_in == get_settings().access_token_expire_minutes * 60

    def test_expired_token_rejected(self) -> None:
        token, _ = create_access_token(
            user_id=uuid.uuid4(),
            organization_id=None,
            role=None,
            expires_delta=timedelta(minutes=-1),
        )
        with pytest.raises(AuthenticationError) as exc_info:
            decode_access_token(token)
        assert exc_info.value.code == "token_expired"

    def test_tampered_token_rejected(self) -> None:
        token, _ = create_access_token(user_id=uuid.uuid4(), organization_id=None, role=None)
        header, body, signature = token.split(".")
        tampered = f"{header}.{body}.{signature[:-2]}xx"
        with pytest.raises(AuthenticationError) as exc_info:
            decode_access_token(tampered)
        assert exc_info.value.code == "token_invalid"

    def test_wrong_secret_rejected(self) -> None:
        settings = get_settings()
        forged = jwt.encode(
            {"sub": str(uuid.uuid4()), "typ": "access", "jti": "x", "iat": 1, "exp": 2**31},
            "another-secret-that-is-long-enough-000000000",
            algorithm=settings.jwt_algorithm,
        )
        with pytest.raises(AuthenticationError):
            decode_access_token(forged)

    def test_wrong_token_type_rejected(self) -> None:
        settings = get_settings()
        token = jwt.encode(
            {"sub": str(uuid.uuid4()), "typ": "refresh", "jti": "x", "iat": 1, "exp": 2**31},
            settings.secret_key,
            algorithm=settings.jwt_algorithm,
        )
        with pytest.raises(AuthenticationError) as exc_info:
            decode_access_token(token)
        assert exc_info.value.code == "token_invalid"


class TestOpaqueTokens:
    def test_hash_is_deterministic_hex(self) -> None:
        raw = generate_opaque_token()
        assert len(raw) >= 48
        digest = hash_token(raw)
        assert digest == hash_token(raw)
        assert len(digest) == 64
        assert digest != hash_token(raw + "x")
