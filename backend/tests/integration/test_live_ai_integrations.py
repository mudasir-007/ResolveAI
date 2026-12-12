from __future__ import annotations

import os
import pytest
from pydantic import BaseModel

from app.config import get_settings
from app.llm.errors import LLMAuthenticationError
from app.llm.gateway import LLMGateway
from app.llm.providers import GeminiProvider, GroqProvider, OpenAIProvider
from app.observability.tracing import flush_langsmith, get_langsmith_client, langsmith_span


class LivePing(BaseModel):
    status: str
    note: str


@pytest.mark.asyncio
async def test_live_groq_text_and_structured():
    settings = get_settings()
    if not settings.groq_api_key:
        pytest.skip("GROQ_API_KEY not configured")
    provider = GroqProvider(settings.groq_api_key)
    res = await provider.complete(
        system_prompt="You are concise.",
        user_prompt="Reply with the single word: ok",
        model=settings.groq_fast_model,
        timeout=settings.llm_timeout_fast_seconds,
        max_tokens=32,
    )
    assert res.provider == "groq"
    assert res.tokens_in > 0
    assert res.text.strip()

    gw = LLMGateway(settings=settings)
    out, meta = await gw.generate_structured_with_meta(
        LivePing,
        'Return JSON with status="ok" and note="groq-live".',
        tier="FAST",
        agent_id="TEST",
    )
    assert out.status
    assert meta.provider in {"groq", "gemini", "openai"}


@pytest.mark.asyncio
async def test_live_gemini_text_and_embeddings():
    settings = get_settings()
    if not settings.gemini_api_key:
        pytest.skip("GEMINI_API_KEY not configured")
    provider = GeminiProvider(settings.gemini_api_key)
    res = await provider.complete(
        system_prompt="You are concise.",
        user_prompt="Reply with the word ok",
        model=settings.gemini_fast_model,
        timeout=settings.llm_timeout_fast_seconds,
        max_tokens=64,
    )
    assert res.provider == "gemini"
    assert res.text.strip()

    emb = await provider.embed(
        ["Calling curfew POL-CALL-07 blocks outbound calls after 7 PM."],
        model=settings.embedding_model_gemini,
        dimensions=settings.embedding_dim,
        timeout=settings.llm_timeout_fast_seconds,
    )
    assert len(emb.embeddings) == 1
    assert len(emb.embeddings[0]) == settings.embedding_dim
    assert any(abs(v) > 1e-6 for v in emb.embeddings[0])


@pytest.mark.asyncio
async def test_live_gateway_embed_matches_configured_dim():
    settings = get_settings()
    if not settings.gemini_api_key and not settings.openai_api_key:
        pytest.skip("No embedding provider key configured")
    gw = LLMGateway(settings=settings)
    vecs = await gw.embed(["Collection dashboard total collected mismatch", "WhatsApp opt out rule"])
    assert len(vecs) == 2
    assert all(len(v) == settings.embedding_dim for v in vecs)


@pytest.mark.asyncio
async def test_live_openai_invalid_key_classified_as_auth_error():
    settings = get_settings()
    if not settings.openai_api_key:
        pytest.skip("OPENAI_API_KEY not set")
    provider = OpenAIProvider(settings.openai_api_key)
    if settings.openai_api_key.startswith("sk-") and len(settings.openai_api_key) > 20:
        res = await provider.complete(
            system_prompt="Be concise.",
            user_prompt="Say ok",
            model=settings.openai_fast_model,
            timeout=15.0,
            max_tokens=16,
        )
        assert res.provider == "openai"
    else:
        with pytest.raises(LLMAuthenticationError):
            await provider.complete(
                system_prompt="Be concise.",
                user_prompt="Say ok",
                model=settings.openai_fast_model,
                timeout=15.0,
                max_tokens=16,
            )


@pytest.mark.asyncio
async def test_live_langsmith_tracing():
    settings = get_settings()
    if not (settings.langsmith_tracing and settings.langsmith_api_key):
        pytest.skip("LangSmith tracing not enabled")
    client = get_langsmith_client()
    assert client is not None
    async with langsmith_span(
        "test.live_langsmith_verify",
        run_type="chain",
        inputs={"check": "live_integration", "api_key": "gsk_should_be_redacted"},
    ) as span:
        assert span.id is not None
    flush_langsmith()
