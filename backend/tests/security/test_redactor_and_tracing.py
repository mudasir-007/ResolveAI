from __future__ import annotations

import pytest

from app.config import Settings
from app.observability.tracing import langsmith_span
from app.security.redactor import redact_data, redact_sensitive


def test_redactor_scrubs_all_provider_secrets_and_pii():
    raw = (
        "groq=gsk_abc123XYZ langsmith=lsv2_pt_987654_abc "
        "openai=sk-proj-SecretToken123456 gemini=AIzaSyTestKey12345 "
        "google=AQ.Ab8RN6L_TestKey123456 bearer=Bearer eyJabcdef123.eyJabcdef123.eyJabcdef123 "
        "db=postgresql+asyncpg://resolveai_app:supersecret@postgres:5432/resolveai "
        "phone=9876543210"
    )
    cleaned = redact_sensitive(raw)
    assert "gsk_abc123XYZ" not in cleaned
    assert "lsv2_pt_987654_abc" not in cleaned
    assert "sk-proj-SecretToken123456" not in cleaned
    assert "AIzaSyTestKey12345" not in cleaned
    assert "AQ.Ab8RN6L_TestKey123456" not in cleaned
    assert "eyJabcdef123" not in cleaned
    assert "supersecret" not in cleaned
    assert "9876543210" not in cleaned


def test_redact_data_masks_sensitive_dict_keys():
    payload = {
        "api_key": "should-never-appear",
        "jwt_secret_key": "top-secret",
        "nested": {"password": "pw", "prompt": "Check gsk_secret123"},
    }
    redacted = redact_data(payload)
    assert redacted["api_key"] == "[REDACTED]"
    assert redacted["jwt_secret_key"] == "[REDACTED]"
    assert redacted["nested"]["password"] == "[REDACTED]"
    assert "gsk_secret123" not in redacted["nested"]["prompt"]


@pytest.mark.asyncio
async def test_langsmith_span_fails_open_when_disabled(monkeypatch):
    monkeypatch.setattr(
        "app.observability.tracing.get_settings",
        lambda: Settings(langsmith_tracing=False, langsmith_api_key=""),
    )
    async with langsmith_span("test.op", inputs={"api_key": "secret"}) as span:
        assert span.id is None
