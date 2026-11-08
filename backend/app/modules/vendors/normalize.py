"""Normalisation used for duplicate-vendor detection (deterministic, no AI)."""

from __future__ import annotations

import re
import unicodedata

_LEGAL_SUFFIXES = (
    "limited",
    "ltd",
    "llc",
    "inc",
    "incorporated",
    "corp",
    "corporation",
    "gmbh",
    "ag",
    "sa",
    "sarl",
    "bv",
    "plc",
    "pty",
    "co",
    "company",
    "pvt",
    "private",
    "oy",
    "ab",
    "srl",
)
_NON_ALNUM = re.compile(r"[^a-z0-9]+")


def normalize_name(value: str | None) -> str:
    if not value:
        return ""
    text = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower()
    text = text.replace("&", " and ")
    tokens = [t for t in _NON_ALNUM.sub(" ", text).split() if t]
    while tokens and tokens[-1] in _LEGAL_SUFFIXES:
        tokens.pop()
    return "".join(tokens)


def normalize_registration(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = re.sub(r"[^A-Za-z0-9]", "", value).upper()
    return cleaned or None


def normalize_email(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = value.strip().lower()
    return cleaned or None
