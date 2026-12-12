from __future__ import annotations

import json
import pytest
from pydantic import BaseModel

import app.llm.gateway as gateway_mod
import app.llm.providers as providers_mod
from app.config import Settings
from app.llm.circuit_breaker import breakers, get_breaker
from app.llm.errors import (
    EmbeddingDimensionMismatchError,
    LLMAllProvidersFailedError,
    LLMAuthenticationError,
    LLMConfigurationError,
    LLMRateLimitError,
    LLMTimeoutError,
)
from app.llm.gateway import LLMGateway
from app.llm.providers import EmbeddingResult, LLMCompletionResult


class SampleOut(BaseModel):
    category: str
    confidence: float


class StubChatProvider:
    def __init__(self, name: str, script: list[LLMCompletionResult | Exception]) -> None:
        self.name = name
        self._script = list(script)
        self.calls: list[dict] = []

    async def complete(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        model: str,
        timeout: float,
        temperature: float = 0.1,
        max_tokens: int = 2048,
        json_schema: type[BaseModel] | None = None,
    ) -> LLMCompletionResult:
        self.calls.append({"model": model, "user_prompt": user_prompt, "structured": json_schema is not None})
        nxt = self._script.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt


class StubEmbedProvider:
    def __init__(self, name: str, script: list[EmbeddingResult | Exception]) -> None:
        self.name = name
        self._script = list(script)
        self.calls: list[dict] = []

    async def embed(
        self,
        texts: list[str],
        *,
        model: str,
        dimensions: int,
        timeout: float,
    ) -> EmbeddingResult:
        self.calls.append({"texts": texts, "model": model, "dimensions": dimensions})
        nxt = self._script.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt


def _settings(**overrides) -> Settings:
    defaults = dict(
        llm_use_fake=False,
        llm_provider_order="groq,gemini,openai",
        llm_max_retries=1,
        llm_retry_base_seconds=0.01,
        groq_api_key="gsk_test",
        gemini_api_key="AIza_test",
        openai_api_key="sk-test-key-123456",
        groq_fast_model="qwen/qwen3.8-27b",
        groq_reasoning_model="openai/gpt-oss-120b",
        gemini_fast_model="gemini-3.5-flash",
        gemini_reasoning_model="gemini-3.5-flash",
        openai_fast_model="gpt-4o-mini",
        openai_reasoning_model="gpt-4o",
        embedding_provider_order="gemini,openai",
        embedding_provider="gemini",
        embedding_model="gemini-embedding-001",
        embedding_dim=768,
        langsmith_tracing=False,
    )
    defaults.update(overrides)
    return Settings(**defaults)


@pytest.fixture(autouse=True)
def _reset_breakers():
    breakers.clear()
    yield
    breakers.clear()


def test_no_fake_provider_in_production_modules():
    assert not hasattr(providers_mod, "FakeLLMProvider")
    assert not hasattr(gateway_mod, "FakeLLMProvider")


@pytest.mark.asyncio
async def test_fake_mode_flag_is_rejected():
    gw = LLMGateway(settings=_settings(llm_use_fake=True))
    with pytest.raises(LLMConfigurationError):
        await gw.generate_text("hello")
    with pytest.raises(LLMConfigurationError):
        await gw.embed(["hello"])


@pytest.mark.asyncio
async def test_provider_priority_and_tier_model_selection():
    groq_p = StubChatProvider(
        "groq",
        [
            LLMCompletionResult(
                text=json.dumps({"category": "BUG", "confidence": 0.91}),
                provider="groq",
                model="openai/gpt-oss-120b",
                tokens_in=10,
                tokens_out=15,
                latency_ms=40,
                cost_usd=0.0001,
            )
        ],
    )
    gemini_p = StubChatProvider("gemini", [])
    openai_p = StubChatProvider("openai", [])

    gw = LLMGateway(
        settings=_settings(),
        chat_providers={"groq": groq_p, "gemini": gemini_p, "openai": openai_p},
    )
    out, meta = await gw.generate_structured_with_meta(
        SampleOut, "dashboard broken", tier="REASONING"
    )
    assert out.category == "BUG"
    assert meta.provider == "groq"
    assert groq_p.calls[0]["model"] == "openai/gpt-oss-120b"
    assert len(gemini_p.calls) == 0
    assert len(openai_p.calls) == 0


@pytest.mark.asyncio
async def test_fallback_order_groq_to_gemini_to_openai():
    groq_p = StubChatProvider(
        "groq",
        [
            LLMRateLimitError("groq", "429 TPM limit", status_code=429),
            LLMRateLimitError("groq", "429 TPM limit", status_code=429),
        ],
    )
    gemini_p = StubChatProvider(
        "gemini",
        [
            LLMTimeoutError("gemini", "timeout"),
            LLMTimeoutError("gemini", "timeout"),
        ],
    )
    openai_p = StubChatProvider(
        "openai",
        [
            LLMCompletionResult(
                text=json.dumps({"category": "NEW_FEATURE", "confidence": 0.88}),
                provider="openai",
                model="gpt-4o-mini",
                tokens_in=12,
                tokens_out=12,
                latency_ms=55,
                cost_usd=0.0002,
            )
        ],
    )
    gw = LLMGateway(
        settings=_settings(),
        chat_providers={"groq": groq_p, "gemini": gemini_p, "openai": openai_p},
    )
    out, meta = await gw.generate_structured_with_meta(SampleOut, "need CSV export", tier="FAST")
    assert out.category == "NEW_FEATURE"
    assert meta.provider == "openai"
    assert len(groq_p.calls) == 2
    assert len(gemini_p.calls) == 2
    assert len(openai_p.calls) == 1


@pytest.mark.asyncio
async def test_all_providers_failing_raises_explicit_error_no_fake():
    groq_p = StubChatProvider("groq", [LLMAuthenticationError("groq", "bad key", status_code=401)])
    gemini_p = StubChatProvider("gemini", [LLMRateLimitError("gemini", "429", status_code=429), LLMRateLimitError("gemini", "429", status_code=429)])
    openai_p = StubChatProvider("openai", [LLMAuthenticationError("openai", "bad key", status_code=401)])

    gw = LLMGateway(
        settings=_settings(),
        chat_providers={"groq": groq_p, "gemini": gemini_p, "openai": openai_p},
    )
    with pytest.raises(LLMAllProvidersFailedError) as exc_info:
        await gw.generate_structured(SampleOut, "test prompt")
    assert len(exc_info.value.failures) == 3
    assert [f.category for f in exc_info.value.failures] == ["auth_error", "rate_limit", "auth_error"]


@pytest.mark.asyncio
async def test_structured_output_repair_once_with_prm_guard_001():
    groq_p = StubChatProvider(
        "groq",
        [
            LLMCompletionResult(
                text='{"category": "BUG"}',  # missing required 'confidence'
                provider="groq",
                model="qwen/qwen3.8-27b",
                tokens_in=10,
                tokens_out=5,
                latency_ms=20,
                cost_usd=0.0001,
            ),
            LLMCompletionResult(
                text='{"category": "BUG", "confidence": 0.92}',
                provider="groq",
                model="qwen/qwen3.8-27b",
                tokens_in=20,
                tokens_out=10,
                latency_ms=20,
                cost_usd=0.0001,
            ),
        ],
    )
    gw = LLMGateway(
        settings=_settings(llm_provider_order="groq"),
        chat_providers={"groq": groq_p},
    )
    out = await gw.generate_structured(SampleOut, "fix dashboard")
    assert out.category == "BUG"
    assert out.confidence == 0.92
    assert len(groq_p.calls) == 2
    assert "VALIDATION_ERROR" in groq_p.calls[1]["user_prompt"]


@pytest.mark.asyncio
async def test_circuit_breaker_opens_and_skips_provider():
    br = get_breaker("groq")
    for _ in range(5):
        br.record_failure(category="rate_limit", message="429")
    assert br.state == "OPEN"

    groq_p = StubChatProvider("groq", [])
    gemini_p = StubChatProvider(
        "gemini",
        [
            LLMCompletionResult(
                text="Gemini response ok",
                provider="gemini",
                model="gemini-3.5-flash",
                tokens_in=5,
                tokens_out=4,
                latency_ms=30,
                cost_usd=0.0001,
            )
        ],
    )
    gw = LLMGateway(
        settings=_settings(llm_provider_order="groq,gemini"),
        chat_providers={"groq": groq_p, "gemini": gemini_p},
    )
    txt = await gw.generate_text("hello")
    assert txt == "Gemini response ok"
    assert len(groq_p.calls) == 0
    assert len(gemini_p.calls) == 1


@pytest.mark.asyncio
async def test_embedding_dimension_validation_and_fallback():
    bad_gemini = StubEmbedProvider(
        "gemini",
        [
            EmbeddingDimensionMismatchError("gemini", "got 1536 expected 768"),
        ],
    )
    good_openai = StubEmbedProvider(
        "openai",
        [
            EmbeddingResult(
                embeddings=[[0.1] * 768],
                provider="openai",
                model="text-embedding-3-small",
                dimensions=768,
                tokens_in=3,
                latency_ms=25,
                cost_usd=0.00001,
            )
        ],
    )
    gw = LLMGateway(
        settings=_settings(),
        embedding_providers={"gemini": bad_gemini, "openai": good_openai},
    )
    res = await gw.embed_with_meta(["test query"])
    assert res.provider == "openai"
    assert len(res.embeddings[0]) == 768
