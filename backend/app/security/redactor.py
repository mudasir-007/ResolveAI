from __future__ import annotations

import re
from typing import Any

_PATTERNS = [
    (re.compile(r"gsk_[A-Za-z0-9_-]+"), "[REDACTED_GROQ_KEY]"),
    (re.compile(r"lsv2_[A-Za-z0-9_-]+"), "[REDACTED_LANGSMITH_KEY]"),
    (re.compile(r"sk-[A-Za-z0-9_-]{10,}"), "[REDACTED_OPENAI_KEY]"),
    (re.compile(r"AIza[A-Za-z0-9_-]+"), "[REDACTED_GEMINI_KEY]"),
    (re.compile(r"AQ\.[A-Za-z0-9._-]{12,}"), "[REDACTED_GOOGLE_KEY]"),
    (re.compile(r"Bearer\s+[A-Za-z0-9._-]+", re.I), "Bearer [REDACTED_TOKEN]"),
    (re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"), "[REDACTED_JWT]"),
    (
        re.compile(r"((?:postgresql(?:\+asyncpg)?|postgres|mysql|redis|mongodb)://[^:\s]+:)[^@\s]+(@)"),
        r"\1[REDACTED_PASSWORD]\2",
    ),
    (re.compile(r"\b\d{10}\b"), "[REDACTED_PHONE]"),
]

_SENSITIVE_KEY_TOKENS = (
    "api_key",
    "apikey",
    "secret",
    "password",
    "passwd",
    "jwt",
    "authorization",
    "access_token",
    "refresh_token",
    "private_key",
)


def redact_sensitive(text: str) -> str:
    """Redact API keys, tokens, credentials, and raw 10-digit phone numbers."""
    out = text
    for pat, replacement in _PATTERNS:
        out = pat.sub(replacement, out)
    return out


def redact_data(value: Any, *, _key_hint: str = "") -> Any:
    """Recursively redact sensitive strings and sensitive dict keys in payloads."""
    if _key_hint:
        low = _key_hint.lower()
        if any(tok in low for tok in _SENSITIVE_KEY_TOKENS):
            return "[REDACTED]"
    if isinstance(value, str):
        return redact_sensitive(value)
    if isinstance(value, dict):
        return {str(k): redact_data(v, _key_hint=str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_data(item) for item in value]
    if isinstance(value, tuple):
        return [redact_data(item) for item in value]
    return value