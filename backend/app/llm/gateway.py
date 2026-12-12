from __future__ import annotations

import asyncio
import json
import random
from typing import Any, TypeVar
from uuid import UUID

from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.config import Settings, get_settings
from app.db.models import LLMUsageLog
from app.llm.circuit_breaker import get_breaker
from app.llm.errors import (
    LLMAllProvidersFailedError,
    LLMConfigurationError,
    LLMError,
    LLMInvalidResponseError,
    ProviderFailureRecord,
)
from app.llm.providers import (
    ChatLLMProvider,
    EmbeddingProvider,
    EmbeddingResult,
    GeminiProvider,
    GroqProvider,
    LLMCompletionResult,
    OpenAIProvider,
    extract_json_payload,
    parse_structured_json,
)
from app.observability.metrics import (
    resolveai_llm_cost_usd_total,
    resolveai_llm_fallback_total,
    resolveai_llm_latency_seconds,
    resolveai_llm_requests_status_total,
    resolveai_llm_requests_total,
    resolveai_llm_tokens_total,
)
from app.observability.tracing import finish_span, langsmith_span
from app.prompts.templates import render_prompt
from app.security.redactor import redact_sensitive

T = TypeVar("T", bound=BaseModel)
logger = structlog.get_logger(__name__)


class LLMGateway:
    """Real multi-provider LLM & embedding gateway with retries, circuit breakers, and fallback."""

    def __init__(
        self,
        settings: Settings | None = None,
        chat_providers: dict[str, ChatLLMProvider] | None = None,
        embedding_providers: dict[str, EmbeddingProvider] | None = None,
    ) -> None:
        self._settings_override = settings
        self._chat_providers_override = chat_providers
        self._embedding_providers_override = embedding_providers

    @property
    def settings(self) -> Settings:
        return self._settings_override or get_settings()

    def _ensure_real_mode(self) -> None:
        if self.settings.llm_use_fake:
            raise LLMConfigurationError(
                "gateway",
                "LLM_USE_FAKE=true is disallowed. Fake AI execution paths have been removed; set LLM_USE_FAKE=false.",
            )

    def _build_chat_providers(self) -> dict[str, ChatLLMProvider]:
        if self._chat_providers_override is not None:
            return self._chat_providers_override
        s = self.settings
        return {
            "groq": GroqProvider(s.groq_api_key),
            "gemini": GeminiProvider(s.gemini_api_key),
            "openai": OpenAIProvider(s.openai_api_key),
        }

    def _build_embedding_providers(self) -> dict[str, EmbeddingProvider]:
        if self._embedding_providers_override is not None:
            return self._embedding_providers_override
        s = self.settings
        return {
            "gemini": GeminiProvider(s.gemini_api_key),
            "openai": OpenAIProvider(s.openai_api_key),
        }

    def _chat_order(self) -> list[str]:
        return [p.strip().lower() for p in self.settings.llm_provider_order.split(",") if p.strip()]

    def _embedding_order(self) -> list[str]:
        order = [
            p.strip().lower()
            for p in self.settings.embedding_provider_order.split(",")
            if p.strip()
        ]
        primary = (self.settings.embedding_provider or "").strip().lower()
        if primary in {"gemini", "openai"}:
            order = [primary] + [p for p in order if p != primary]
        return order

    def _model_for_provider(self, provider: str, tier: str) -> str:
        s = self.settings
        is_reasoning = tier.upper() == "REASONING"
        if provider == "groq":
            return s.groq_reasoning_model if is_reasoning else s.groq_fast_model
        if provider == "gemini":
            return s.gemini_reasoning_model if is_reasoning else s.gemini_fast_model
        if provider == "openai":
            return s.openai_reasoning_model if is_reasoning else s.openai_fast_model
        raise LLMConfigurationError(provider, f"Unknown LLM provider '{provider}'")

    def _embedding_model_for_provider(self, provider: str) -> str:
        s = self.settings
        active = (s.embedding_provider or "").strip().lower()
        if provider == "gemini":
            if active == "gemini" and s.embedding_model and not s.embedding_model.startswith("text-embedding-"):
                return s.embedding_model
            return s.embedding_model_gemini
        if provider == "openai":
            if active == "openai" and s.embedding_model:
                return s.embedding_model
            return s.embedding_model_openai
        raise LLMConfigurationError(provider, f"Unsupported embedding provider '{provider}'")

    def _timeout_for_tier(self, tier: str) -> float:
        s = self.settings
        return s.llm_timeout_reasoning_seconds if tier.upper() == "REASONING" else s.llm_timeout_fast_seconds

    def _record_metrics(
        self,
        *,
        provider: str,
        model: str,
        tier: str,
        status: str,
        agent_id: str,
        latency_ms: int = 0,
        tokens_in: int = 0,
        tokens_out: int = 0,
        cost_usd: float = 0.0,
    ) -> None:
        try:
            resolveai_llm_requests_total.labels(provider=provider, tier=tier).inc()
            resolveai_llm_requests_status_total.labels(
                provider=provider, model=model, tier=tier, status=status
            ).inc()
            if latency_ms > 0:
                resolveai_llm_latency_seconds.labels(
                    provider=provider, model=model, tier=tier
                ).observe(latency_ms / 1000.0)
            if tokens_in > 0:
                resolveai_llm_tokens_total.labels(
                    provider=provider, model=model, direction="input"
                ).inc(tokens_in)
            if tokens_out > 0:
                resolveai_llm_tokens_total.labels(
                    provider=provider, model=model, direction="output"
                ).inc(tokens_out)
            if cost_usd > 0:
                resolveai_llm_cost_usd_total.labels(
                    provider=provider, model=model, agent_id=agent_id
                ).inc(cost_usd)
        except Exception:
            pass

    @staticmethod
    def _record_usage_row(
        db: AsyncSession | None,
        *,
        case_id: UUID | None,
        trace_id: UUID | None,
        provider: str,
        model: str,
        tokens_in: int,
        tokens_out: int,
        cost_usd: float,
    ) -> None:
        if db is None or trace_id is None:
            return
        db.add(
            LLMUsageLog(
                case_id=case_id,
                provider=provider,
                model=model[:64],
                tokens_in=tokens_in,
                tokens_out=tokens_out,
                cost_usd=cost_usd,
                trace_id=trace_id,
            )
        )

    async def _call_with_retries(
        self,
        *,
        client: ChatLLMProvider,
        provider_name: str,
        model: str,
        system_prompt: str,
        user_prompt: str,
        tier: str,
        timeout: float,
        temperature: float,
        max_tokens: int,
        json_schema: type[BaseModel] | None,
        agent_id: str,
        trace_id: UUID | None,
    ) -> LLMCompletionResult:
        max_attempts = max(1, 1 + int(self.settings.llm_max_retries))
        last_exc: LLMError | None = None

        for attempt in range(max_attempts):
            async with langsmith_span(
                f"llm.{provider_name}.{tier.lower()}",
                run_type="llm",
                inputs={
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
                tags=[f"provider:{provider_name}", f"tier:{tier}", f"agent:{agent_id}"],
                metadata={
                    "ls_provider": provider_name,
                    "ls_model_name": model,
                    "attempt": attempt + 1,
                    "trace_id": str(trace_id) if trace_id else None,
                    "structured": json_schema is not None,
                    "schema_name": json_schema.__name__ if json_schema else None,
                },
            ) as span:
                try:
                    res = await client.complete(
                        system_prompt=system_prompt,
                        user_prompt=user_prompt,
                        model=model,
                        timeout=timeout,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        json_schema=json_schema,
                    )
                    finish_span(
                        span,
                        outputs={
                            "choices": [{"message": {"role": "assistant", "content": res.text}}],
                            "usage_metadata": {
                                "input_tokens": res.tokens_in,
                                "output_tokens": res.tokens_out,
                                "total_tokens": res.tokens_in + res.tokens_out,
                            },
                            "cost_usd": res.cost_usd,
                            "latency_ms": res.latency_ms,
                        },
                    )
                    return res
                except LLMError as exc:
                    last_exc = exc
                    finish_span(span, error=f"{exc.category}: {exc}")
                    self._record_metrics(
                        provider=provider_name,
                        model=model,
                        tier=tier,
                        status=exc.category,
                        agent_id=agent_id,
                    )
                    if not exc.retryable or attempt >= max_attempts - 1:
                        raise
                    delay = self.settings.llm_retry_base_seconds * (2**attempt) + random.uniform(
                        0.0, 0.3
                    )
                    logger.warning(
                        "llm.retry",
                        provider=provider_name,
                        model=model,
                        attempt=attempt + 1,
                        category=exc.category,
                        delay_s=round(delay, 2),
                        trace_id=str(trace_id) if trace_id else None,
                    )
                    await asyncio.sleep(delay)

        assert last_exc is not None
        raise last_exc

    async def _repair_with_provider(
        self,
        *,
        client: ChatLLMProvider,
        provider_name: str,
        model: str,
        schema: type[T],
        raw_output: str,
        validation_error: str,
        tier: str,
        timeout: float,
        agent_id: str,
        trace_id: UUID | None,
    ) -> tuple[T, LLMCompletionResult]:
        sys_p, usr_p, _ = render_prompt(
            "PRM-GUARD-001",
            schema_name=schema.__name__,
            schema_json=schema.model_json_schema(),
            validation_error=validation_error,
            raw_output=raw_output[:4000],
        )
        res = await self._call_with_retries(
            client=client,
            provider_name=provider_name,
            model=model,
            system_prompt=sys_p,
            user_prompt=usr_p,
            tier=tier,
            timeout=min(timeout, 25.0),
            temperature=0.0,
            max_tokens=2048,
            json_schema=schema,
            agent_id=agent_id,
            trace_id=trace_id,
        )
        parsed = parse_structured_json(schema, res.text, provider=provider_name, model=model)
        return parsed, res

    async def generate_text_with_meta(
        self,
        prompt: str,
        *,
        system_prompt: str = "You are a helpful AI assistant for ResolveAI.",
        tier: str = "FAST",
        trace_id: UUID | None = None,
        case_id: UUID | None = None,
        agent_id: str = "SYSTEM",
        prompt_id: str = "CUSTOM",
        temperature: float = 0.2,
        max_tokens: int = 2048,
        db: AsyncSession | None = None,
    ) -> LLMCompletionResult:
        self._ensure_real_mode()
        safe_prompt = redact_sensitive(prompt)
        safe_system = redact_sensitive(system_prompt)
        providers = self._build_chat_providers()
        order = self._chat_order()
        timeout = self._timeout_for_tier(tier)
        failures: list[ProviderFailureRecord] = []
        prev_provider: str | None = None
        prev_reason: str = ""

        async with langsmith_span(
            "llm_gateway.generate_text",
            run_type="chain",
            inputs={"prompt": safe_prompt, "tier": tier, "prompt_id": prompt_id},
            tags=[f"agent:{agent_id}", f"tier:{tier}", f"prompt:{prompt_id}"],
            metadata={"case_id": str(case_id) if case_id else None, "trace_id": str(trace_id) if trace_id else None},
        ) as root_span:
            for provider_name in order:
                client = providers.get(provider_name)
                if client is None:
                    failures.append(
                        ProviderFailureRecord(
                            provider=provider_name,
                            category="configuration_error",
                            message=f"Unknown provider '{provider_name}'",
                        )
                    )
                    continue

                model = self._model_for_provider(provider_name, tier)
                br = get_breaker(provider_name)
                if not br.allow():
                    failures.append(
                        ProviderFailureRecord(
                            provider=provider_name,
                            model=model,
                            category="circuit_open",
                            message="Circuit breaker is OPEN after consecutive failures",
                            retryable=True,
                        )
                    )
                    prev_provider = provider_name
                    prev_reason = "circuit_open"
                    continue

                if prev_provider is not None:
                    try:
                        resolveai_llm_fallback_total.labels(
                            from_provider=prev_provider,
                            to_provider=provider_name,
                            reason=prev_reason or "error",
                        ).inc()
                    except Exception:
                        pass

                try:
                    res = await self._call_with_retries(
                        client=client,
                        provider_name=provider_name,
                        model=model,
                        system_prompt=safe_system,
                        user_prompt=safe_prompt,
                        tier=tier,
                        timeout=timeout,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        json_schema=None,
                        agent_id=agent_id,
                        trace_id=trace_id,
                    )
                    br.record_success()
                    self._record_metrics(
                        provider=provider_name,
                        model=model,
                        tier=tier,
                        status="success",
                        agent_id=agent_id,
                        latency_ms=res.latency_ms,
                        tokens_in=res.tokens_in,
                        tokens_out=res.tokens_out,
                        cost_usd=res.cost_usd,
                    )
                    self._record_usage_row(
                        db,
                        case_id=case_id,
                        trace_id=trace_id,
                        provider=provider_name,
                        model=model,
                        tokens_in=res.tokens_in,
                        tokens_out=res.tokens_out,
                        cost_usd=res.cost_usd,
                    )
                    finish_span(
                        root_span,
                        outputs={
                            "provider": res.provider,
                            "model": res.model,
                            "text": res.text,
                            "fallback_used": prev_provider is not None,
                        },
                    )
                    return res
                except LLMError as exc:
                    br.record_failure(category=exc.category, message=str(exc))
                    failures.append(
                        ProviderFailureRecord(
                            provider=provider_name,
                            model=model,
                            category=exc.category,
                            message=redact_sensitive(str(exc)),
                            status_code=exc.status_code,
                            retryable=exc.retryable,
                        )
                    )
                    logger.warning(
                        "llm.provider_failed",
                        provider=provider_name,
                        model=model,
                        category=exc.category,
                        error=redact_sensitive(str(exc)),
                        trace_id=str(trace_id) if trace_id else None,
                    )
                    prev_provider = provider_name
                    prev_reason = exc.category

            err = LLMAllProvidersFailedError("text_generation", failures)
            finish_span(root_span, error=str(err))
            logger.error(
                "llm.all_providers_failed",
                operation="generate_text",
                failures=[f.to_dict() for f in failures],
                trace_id=str(trace_id) if trace_id else None,
            )
            raise err

    async def generate_text(
        self,
        prompt: str,
        *,
        system_prompt: str = "You are a helpful AI assistant for ResolveAI.",
        tier: str = "FAST",
        trace_id: UUID | None = None,
        case_id: UUID | None = None,
        agent_id: str = "SYSTEM",
        prompt_id: str = "CUSTOM",
        temperature: float = 0.2,
        max_tokens: int = 2048,
        db: AsyncSession | None = None,
    ) -> str:
        res = await self.generate_text_with_meta(
            prompt,
            system_prompt=system_prompt,
            tier=tier,
            trace_id=trace_id,
            case_id=case_id,
            agent_id=agent_id,
            prompt_id=prompt_id,
            temperature=temperature,
            max_tokens=max_tokens,
            db=db,
        )
        return res.text

    async def generate_structured_with_meta(
        self,
        schema: type[T],
        prompt: str,
        *,
        system_prompt: str = "You are a structured AI assistant for ResolveAI.",
        tier: str = "FAST",
        trace_id: UUID | None = None,
        case_id: UUID | None = None,
        agent_id: str = "SYSTEM",
        prompt_id: str = "CUSTOM",
        temperature: float = 0.1,
        max_tokens: int = 4096,
        db: AsyncSession | None = None,
    ) -> tuple[T, LLMCompletionResult]:
        self._ensure_real_mode()
        safe_prompt = redact_sensitive(prompt)
        safe_system = redact_sensitive(system_prompt)
        providers = self._build_chat_providers()
        order = self._chat_order()
        timeout = self._timeout_for_tier(tier)
        failures: list[ProviderFailureRecord] = []
        prev_provider: str | None = None
        prev_reason: str = ""

        async with langsmith_span(
            "llm_gateway.generate_structured",
            run_type="chain",
            inputs={
                "schema": schema.__name__,
                "prompt": safe_prompt,
                "tier": tier,
                "prompt_id": prompt_id,
            },
            tags=[f"agent:{agent_id}", f"tier:{tier}", f"prompt:{prompt_id}", f"schema:{schema.__name__}"],
            metadata={"case_id": str(case_id) if case_id else None, "trace_id": str(trace_id) if trace_id else None},
        ) as root_span:
            for provider_name in order:
                client = providers.get(provider_name)
                if client is None:
                    failures.append(
                        ProviderFailureRecord(
                            provider=provider_name,
                            category="configuration_error",
                            message=f"Unknown provider '{provider_name}'",
                        )
                    )
                    continue

                model = self._model_for_provider(provider_name, tier)
                br = get_breaker(provider_name)
                if not br.allow():
                    failures.append(
                        ProviderFailureRecord(
                            provider=provider_name,
                            model=model,
                            category="circuit_open",
                            message="Circuit breaker is OPEN after consecutive failures",
                            retryable=True,
                        )
                    )
                    prev_provider = provider_name
                    prev_reason = "circuit_open"
                    continue

                if prev_provider is not None:
                    try:
                        resolveai_llm_fallback_total.labels(
                            from_provider=prev_provider,
                            to_provider=provider_name,
                            reason=prev_reason or "error",
                        ).inc()
                    except Exception:
                        pass

                try:
                    res = await self._call_with_retries(
                        client=client,
                        provider_name=provider_name,
                        model=model,
                        system_prompt=safe_system,
                        user_prompt=safe_prompt,
                        tier=tier,
                        timeout=timeout,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        json_schema=schema,
                        agent_id=agent_id,
                        trace_id=trace_id,
                    )
                    try:
                        parsed = parse_structured_json(
                            schema, res.text, provider=provider_name, model=model
                        )
                    except LLMInvalidResponseError as parse_exc:
                        logger.warning(
                            "llm.schema_repair_attempt",
                            provider=provider_name,
                            model=model,
                            schema=schema.__name__,
                            error=str(parse_exc),
                            trace_id=str(trace_id) if trace_id else None,
                        )
                        self._record_metrics(
                            provider=provider_name,
                            model=model,
                            tier=tier,
                            status="schema_fail",
                            agent_id=agent_id,
                        )
                        parsed, repair_res = await self._repair_with_provider(
                            client=client,
                            provider_name=provider_name,
                            model=model,
                            schema=schema,
                            raw_output=getattr(parse_exc, "raw_output", res.text),
                            validation_error=getattr(parse_exc, "validation_error", str(parse_exc)),
                            tier=tier,
                            timeout=timeout,
                            agent_id=agent_id,
                            trace_id=trace_id,
                        )
                        res = LLMCompletionResult(
                            text=repair_res.text,
                            provider=provider_name,
                            model=model,
                            tokens_in=res.tokens_in + repair_res.tokens_in,
                            tokens_out=res.tokens_out + repair_res.tokens_out,
                            latency_ms=res.latency_ms + repair_res.latency_ms,
                            cost_usd=round(res.cost_usd + repair_res.cost_usd, 6),
                        )

                    br.record_success()
                    self._record_metrics(
                        provider=provider_name,
                        model=model,
                        tier=tier,
                        status="success",
                        agent_id=agent_id,
                        latency_ms=res.latency_ms,
                        tokens_in=res.tokens_in,
                        tokens_out=res.tokens_out,
                        cost_usd=res.cost_usd,
                    )
                    self._record_usage_row(
                        db,
                        case_id=case_id,
                        trace_id=trace_id,
                        provider=provider_name,
                        model=model,
                        tokens_in=res.tokens_in,
                        tokens_out=res.tokens_out,
                        cost_usd=res.cost_usd,
                    )
                    finish_span(
                        root_span,
                        outputs={
                            "provider": res.provider,
                            "model": res.model,
                            "parsed": parsed.model_dump(mode="json"),
                            "fallback_used": prev_provider is not None,
                        },
                    )
                    return parsed, res
                except LLMError as exc:
                    br.record_failure(category=exc.category, message=str(exc))
                    failures.append(
                        ProviderFailureRecord(
                            provider=provider_name,
                            model=model,
                            category=exc.category,
                            message=redact_sensitive(str(exc)),
                            status_code=exc.status_code,
                            retryable=exc.retryable,
                        )
                    )
                    logger.warning(
                        "llm.provider_failed",
                        provider=provider_name,
                        model=model,
                        category=exc.category,
                        error=redact_sensitive(str(exc)),
                        trace_id=str(trace_id) if trace_id else None,
                    )
                    prev_provider = provider_name
                    prev_reason = exc.category

            err = LLMAllProvidersFailedError("structured_generation", failures)
            finish_span(root_span, error=str(err))
            logger.error(
                "llm.all_providers_failed",
                operation="generate_structured",
                schema=schema.__name__,
                failures=[f.to_dict() for f in failures],
                trace_id=str(trace_id) if trace_id else None,
            )
            raise err

    async def generate_structured(
        self,
        schema: type[T],
        prompt: str,
        *,
        system_prompt: str = "You are a structured AI assistant for ResolveAI.",
        tier: str = "FAST",
        trace_id: UUID | None = None,
        case_id: UUID | None = None,
        agent_id: str = "SYSTEM",
        prompt_id: str = "CUSTOM",
        temperature: float = 0.1,
        max_tokens: int = 4096,
        db: AsyncSession | None = None,
    ) -> T:
        parsed, _ = await self.generate_structured_with_meta(
            schema,
            prompt,
            system_prompt=system_prompt,
            tier=tier,
            trace_id=trace_id,
            case_id=case_id,
            agent_id=agent_id,
            prompt_id=prompt_id,
            temperature=temperature,
            max_tokens=max_tokens,
            db=db,
        )
        return parsed

    async def embed_with_meta(
        self,
        texts: list[str],
        *,
        trace_id: UUID | None = None,
        case_id: UUID | None = None,
        db: AsyncSession | None = None,
    ) -> EmbeddingResult:
        self._ensure_real_mode()
        dim = int(self.settings.embedding_dim)
        if not texts:
            return EmbeddingResult(
                embeddings=[],
                provider=self.settings.embedding_provider,
                model=self.settings.embedding_model,
                dimensions=dim,
                tokens_in=0,
                latency_ms=0,
                cost_usd=0.0,
            )

        safe_texts = [redact_sensitive(t) for t in texts]
        providers = self._build_embedding_providers()
        order = self._embedding_order()
        failures: list[ProviderFailureRecord] = []
        prev_provider: str | None = None
        prev_reason: str = ""
        timeout = self.settings.llm_timeout_fast_seconds

        async with langsmith_span(
            "llm_gateway.embed",
            run_type="embedding",
            inputs={"count": len(safe_texts), "dimensions": dim},
            tags=["operation:embed"],
            metadata={"trace_id": str(trace_id) if trace_id else None},
        ) as root_span:
            for provider_name in order:
                client = providers.get(provider_name)
                if client is None:
                    failures.append(
                        ProviderFailureRecord(
                            provider=provider_name,
                            category="configuration_error",
                            message=f"Unsupported embedding provider '{provider_name}'",
                        )
                    )
                    continue

                model = self._embedding_model_for_provider(provider_name)
                br_key = f"{provider_name}_embed"
                br = get_breaker(br_key)
                if not br.allow():
                    failures.append(
                        ProviderFailureRecord(
                            provider=provider_name,
                            model=model,
                            category="circuit_open",
                            message="Embedding circuit breaker is OPEN",
                            retryable=True,
                        )
                    )
                    prev_provider = provider_name
                    prev_reason = "circuit_open"
                    continue

                if prev_provider is not None:
                    try:
                        resolveai_llm_fallback_total.labels(
                            from_provider=prev_provider,
                            to_provider=provider_name,
                            reason=prev_reason or "error",
                        ).inc()
                    except Exception:
                        pass

                max_attempts = max(1, 1 + int(self.settings.llm_max_retries))
                for attempt in range(max_attempts):
                    try:
                        res = await client.embed(
                            safe_texts,
                            model=model,
                            dimensions=dim,
                            timeout=timeout,
                        )
                        br.record_success()
                        self._record_metrics(
                            provider=provider_name,
                            model=model,
                            tier="EMBED",
                            status="success",
                            agent_id="KNOWLEDGE",
                            latency_ms=res.latency_ms,
                            tokens_in=res.tokens_in,
                            cost_usd=res.cost_usd,
                        )
                        self._record_usage_row(
                            db,
                            case_id=case_id,
                            trace_id=trace_id,
                            provider=provider_name,
                            model=model,
                            tokens_in=res.tokens_in,
                            tokens_out=0,
                            cost_usd=res.cost_usd,
                        )
                        finish_span(
                            root_span,
                            outputs={
                                "provider": res.provider,
                                "model": res.model,
                                "dimensions": res.dimensions,
                                "count": len(res.embeddings),
                                "fallback_used": prev_provider is not None,
                            },
                        )
                        return res
                    except LLMError as exc:
                        self._record_metrics(
                            provider=provider_name,
                            model=model,
                            tier="EMBED",
                            status=exc.category,
                            agent_id="KNOWLEDGE",
                        )
                        if exc.retryable and attempt < max_attempts - 1:
                            delay = self.settings.llm_retry_base_seconds * (2**attempt) + random.uniform(
                                0.0, 0.3
                            )
                            await asyncio.sleep(delay)
                            continue
                        br.record_failure(category=exc.category, message=str(exc))
                        failures.append(
                            ProviderFailureRecord(
                                provider=provider_name,
                                model=model,
                                category=exc.category,
                                message=redact_sensitive(str(exc)),
                                status_code=exc.status_code,
                                retryable=exc.retryable,
                            )
                        )
                        prev_provider = provider_name
                        prev_reason = exc.category
                        break

            err = LLMAllProvidersFailedError("embedding", failures)
            finish_span(root_span, error=str(err))
            logger.error(
                "llm.all_embedding_providers_failed",
                failures=[f.to_dict() for f in failures],
                trace_id=str(trace_id) if trace_id else None,
            )
            raise err

    async def embed(
        self,
        texts: list[str],
        *,
        trace_id: UUID | None = None,
        case_id: UUID | None = None,
        db: AsyncSession | None = None,
    ) -> list[list[float]]:
        res = await self.embed_with_meta(texts, trace_id=trace_id, case_id=case_id, db=db)
        return res.embeddings

    async def repair_json_once(
        self,
        schema: type[T],
        raw: str,
        *,
        validation_error: str = "Invalid JSON or schema validation failure",
        tier: str = "FAST",
        trace_id: UUID | None = None,
        case_id: UUID | None = None,
        agent_id: str = "SYSTEM",
        db: AsyncSession | None = None,
    ) -> T:
        cleaned = extract_json_payload(raw)
        try:
            data = json.loads(cleaned)
            return schema.model_validate(data)
        except (json.JSONDecodeError, ValidationError) as exc:
            sys_p, usr_p, _ = render_prompt(
                "PRM-GUARD-001",
                schema_name=schema.__name__,
                schema_json=schema.model_json_schema(),
                validation_error=str(exc) or validation_error,
                raw_output=redact_sensitive(raw)[:4000],
            )
            return await self.generate_structured(
                schema,
                usr_p,
                system_prompt=sys_p,
                tier=tier,
                trace_id=trace_id,
                case_id=case_id,
                agent_id=agent_id,
                prompt_id="PRM-GUARD-001",
                temperature=0.0,
                db=db,
            )
