from __future__ import annotations

import uuid

from app.modules.audit.service import scrub_details


def test_sensitive_keys_are_dropped_recursively() -> None:
    scrubbed = scrub_details(
        {
            "email": "a@b.test",
            "password": "hunter2",
            "nested": {"api_key": "sk-123", "Authorization": "Bearer x", "keep": 1},
            "list": [{"refresh_token": "abc", "ok": True}],
        }
    )
    assert scrubbed == {"email": "a@b.test", "nested": {"keep": 1}, "list": [{"ok": True}]}


def test_long_strings_are_truncated_and_uuids_stringified() -> None:
    uid = uuid.uuid4()
    scrubbed = scrub_details({"blob": "x" * 5000, "id": uid})
    assert scrubbed["id"] == str(uid)
    assert len(scrubbed["blob"]) == 2001
    assert scrubbed["blob"].endswith("…")


def test_none_and_empty_become_empty_dict() -> None:
    assert scrub_details(None) == {}
    assert scrub_details({}) == {}
