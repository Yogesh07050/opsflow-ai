"""Encryption at rest for integration secrets.

Key management: ``ENCRYPTION_KEY`` (a Fernet key) when provided; otherwise a key derived from
``SECRET_KEY`` with HKDF-SHA256. Rotating ``SECRET_KEY`` without an explicit ``ENCRYPTION_KEY``
therefore invalidates stored secrets — documented in docs/deployment.md.
"""

from __future__ import annotations

import base64
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core.config import get_settings
from app.core.exceptions import AppError


class SecretDecryptionError(AppError):
    status_code = 500
    code = "secret_decryption_failed"


@lru_cache(maxsize=1)
def _fernet() -> Fernet:
    settings = get_settings()
    if settings.encryption_key:
        return Fernet(settings.encryption_key.encode())
    derived = HKDF(
        algorithm=hashes.SHA256(), length=32, salt=None, info=b"opsflow-integration-secrets"
    ).derive(settings.secret_key.encode())
    return Fernet(base64.urlsafe_b64encode(derived))


def encrypt_secret(plain: str) -> str:
    return _fernet().encrypt(plain.encode()).decode()


def decrypt_secret(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise SecretDecryptionError(
            "A stored integration secret could not be decrypted (was SECRET_KEY rotated?)"
        ) from exc


def reset_cipher_cache() -> None:
    _fernet.cache_clear()
