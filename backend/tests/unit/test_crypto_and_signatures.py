from __future__ import annotations

import pytest

from app.modules.integrations.crypto import SecretDecryptionError, decrypt_secret, encrypt_secret
from app.modules.integrations.webhooks import sign_payload, verify_signature


def test_secret_round_trip_and_ciphertext_differs() -> None:
    token = encrypt_secret("smtp-password-123")
    assert token != "smtp-password-123"
    assert "smtp-password-123" not in token
    assert decrypt_secret(token) == "smtp-password-123"
    # Fernet is randomised: two encryptions of the same value never match.
    assert encrypt_secret("same") != encrypt_secret("same")


def test_tampered_ciphertext_is_rejected() -> None:
    token = encrypt_secret("value")
    with pytest.raises(SecretDecryptionError):
        decrypt_secret(token[:-4] + "AAAA")


def test_signature_round_trip() -> None:
    body = b'{"event":"request.completed","data":{"reference":"PR-0001"}}'
    header = sign_payload("whsec_test", 1_700_000_000, body)
    assert header.startswith("t=1700000000,v1=")
    assert verify_signature("whsec_test", header, body, now=1_700_000_010)


def test_signature_rejects_wrong_secret_body_or_stale_timestamp() -> None:
    body = b"{}"
    header = sign_payload("secret", 1_700_000_000, body)
    assert not verify_signature("other", header, body, now=1_700_000_000)
    assert not verify_signature("secret", header, b"{ }", now=1_700_000_000)
    assert not verify_signature("secret", header, body, now=1_700_000_000 + 3600)
    assert not verify_signature("secret", None, body)
    assert not verify_signature("secret", "garbage", body)
