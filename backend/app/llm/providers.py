from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass
from typing import Any, Protocol, TypeVar

from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types
import groq
import openai
from pydantic import BaseModel, ValidationError

from app.llm.errors import (
    EmbeddingDimensionMismatchError,
    LLMAuthenticationError,
    LLMError,
    LLMInvalidResponseError,
    LLMModelNotFoundError,
    LLMProviderServerError,
    LLMRateLimitError,
    LLMTimeoutError,
)
from app.security.redactor import redact_sensitive

T = TypeVar("T", bound=BaseModel)


@dataclass
class LLMCompletionResult:
    text: str
    provider: str
    model: str
    tokens_in: int
    tokens_out: int
    latency_ms: int
    cost_usd: float


@dataclass
class EmbeddingResult:
    embeddings: list[list[float]]
    provider: str
    model: str
    dimensions: int
    tokens_in: int
    latency_ms: int
    cost_usd: float


# Approximate per-1M token USD pricing (used for telemetry & budget guardrails).
_MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "qwen/qwen3.8-27b": (0.20, 0.40),
    "openai/gpt-oss-20b": (0.10, 0.30),
    "openai/gpt-oss-120b": (0.15, 0.60),
    "llama-3.1-8b-instant": (0.05, 0.08),
    "llama-3.3-70b-versatile": (0.59, 0.79),
    "gemini-3.5-flash": (0.15, 0.60),
    "gemini-3.5-flash-lite": (0.075, 0.30),
    "gemini-2.5-flash": (0.15, 0.60),
    "gemini-2.5-pro": (1.25, 5.00),
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gemini-embedding-001": (0.01, 0.0),
    "text-embedding-3-small": (0.02, 0.0),
    "text-embedding-3-large": (0.13, 0.0),
}


def estimate_cost_usd(model: str, tokens_in: int, tokens_out: int = 0) -> float:
    in_rate, out_rate = _MODEL_PRICING_PER_1M.get(model, (0.25, 1.00))
    return round((tokens_in * in_rate + tokens_out * out_rate) / 1_000_000.0, 6)


def extract_json_payload(raw: str) -> str:
    """Strip markdown code fences and isolate the JSON object if surrounded by prose."""
    text = (raw or "").strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    if not text.startswith("{") and "{" in text and "}" in text:
        start = text.find("{")
        end = text.rfind("}")
        if end > start:
            text = text[start : end + 1]
    return text


def parse_structured_json(schema: type[T], raw: str, *, provider: str, model: str) -> T:
    cleaned = extract_json_payload(raw)
    if not cleaned:
        raise LLMInvalidResponseError(
            provider,
            "Provider returned an empty response when JSON was expected.",
            model=model,
        )
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        err = LLMInvalidResponseError(
            provider,
            f"Malformed JSON from {provider}: {exc}",
            model=model,
        )
        err.raw_output = raw  # type: ignore[attr-defined]
        err.validation_error = str(exc)  # type: ignore[attr-defined]
        raise err from exc

    try:
        return schema.model_validate(data)
    except ValidationError as exc:
        err = LLMInvalidResponseError(
            provider,
            f"Schema validation failed for {schema.__name__}: {exc}",
            model=model,
        )
        err.raw_output = raw  # type: ignore[attr-defined]
        err.validation_error = str(exc)  # type: ignore[attr-defined]
        raise err from exc


def build_json_system_instruction(system_prompt: str, schema: type[BaseModel]) -> str:
    schema_json = json.dumps(schema.model_json_schema(), ensure_ascii=False)
    base = system_prompt.strip()
    return (
        f"{base}\n\n"
        f"RESPONSE FORMAT REQUIREMENT:\n"
        f"Respond ONLY with a single valid JSON object matching this exact JSON Schema "
        f"(no markdown fences, no commentary):\n{schema_json}"
    )


class ChatLLMProvider(Protocol):
    name: str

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
    ) -> LLMCompletionResult: ...


class EmbeddingProvider(Protocol):
    name: str

    async def embed(
        self,
        texts: list[str],
        *,
        model: str,
        dimensions: int,
        timeout: float,
    ) -> EmbeddingResult: ...


class GroqProvider:
    name = "groq"

    def __init__(self, api_key: str) -> None:
        self.api_key = api_key.strip()

    def _map_error(self, exc: Exception, model: str) -> LLMError:
        msg = redact_sensitive(str(exc))
        status = getattr(exc, "status_code", None)
        if isinstance(exc, (groq.AuthenticationError, groq.PermissionDeniedError)):
            return LLMAuthenticationError(self.name, msg, model=model, status_code=status)
        if isinstance(exc, groq.RateLimitError):
            return LLMRateLimitError(self.name, msg, model=model, status_code=status)
        if isinstance(exc, (groq.APITimeoutError, asyncio.TimeoutError, TimeoutError)):
            return LLMTimeoutError(self.name, msg or "Groq request timed out", model=model, status_code=status)
        if isinstance(exc, groq.NotFoundError):
            return LLMModelNotFoundError(self.name, msg, model=model, status_code=status)
        if isinstance(exc, groq.BadRequestError):
            return LLMInvalidResponseError(self.name, msg, model=model, status_code=status)
        if isinstance(exc, (groq.InternalServerError, groq.APIConnectionError, groq.APIStatusError)):
            if status in (401, 403):
                return LLMAuthenticationError(self.name, msg, model=model, status_code=status)
            if status == 429:
                return LLMRateLimitError(self.name, msg, model=model, status_code=status)
            if status == 404:
                return LLMModelNotFoundError(self.name, msg, model=model, status_code=status)
            return LLMProviderServerError(self.name, msg, model=model, status_code=status)
        return LLMProviderServerError(self.name, msg, model=model, status_code=status)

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
        if not self.api_key:
            raise LLMAuthenticationError(self.name, "GROQ_API_KEY is not configured", model=model)

        sys_text = (
            build_json_system_instruction(system_prompt, json_schema)
            if json_schema is not None
            else system_prompt
        )
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": sys_text},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_schema is not None:
            kwargs["response_format"] = {"type": "json_object"}

        started = time.perf_counter()
        client = groq.AsyncGroq(api_key=self.api_key, timeout=timeout, max_retries=0)
        try:
            try:
                resp = await asyncio.wait_for(
                    client.chat.completions.create(**kwargs),
                    timeout=timeout + 2.0,
                )
            except groq.BadRequestError as bre:
                # Some Groq reasoning models fail server-side json_object validation when emitting thinking tokens;
                # retry without response_format and validate strictly with Pydantic + extract_json_payload.
                if json_schema is not None and "json_validate_failed" in str(bre):
                    kwargs.pop("response_format", None)
                    resp = await asyncio.wait_for(
                        client.chat.completions.create(**kwargs),
                        timeout=timeout + 2.0,
                    )
                else:
                    raise
        except LLMError:
            raise
        except Exception as exc:
            raise self._map_error(exc, model) from exc
        finally:
            await client.close()

        latency_ms = int((time.perf_counter() - started) * 1000)
        content = (resp.choices[0].message.content or "") if resp.choices else ""
        if not content.strip():
            raise LLMInvalidResponseError(
                self.name, "Groq returned an empty response.", model=model
            )
        usage = getattr(resp, "usage", None)
        tokens_in = int(getattr(usage, "prompt_tokens", 0) or 0)
        tokens_out = int(getattr(usage, "completion_tokens", 0) or 0)
        return LLMCompletionResult(
            text=content,
            provider=self.name,
            model=model,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            latency_ms=latency_ms,
            cost_usd=estimate_cost_usd(model, tokens_in, tokens_out),
        )


class GeminiProvider:
    name = "gemini"

    def __init__(self, api_key: str) -> None:
        self.api_key = api_key.strip()

    def _map_error(self, exc: Exception, model: str) -> LLMError:
        msg = redact_sensitive(str(exc))
        code = getattr(exc, "code", None)
        if isinstance(exc, (asyncio.TimeoutError, TimeoutError)) or code in (408, 504):
            return LLMTimeoutError(self.name, msg or "Gemini request timed out", model=model, status_code=code)
        if isinstance(exc, genai_errors.APIError):
            if code in (401, 403):
                return LLMAuthenticationError(self.name, msg, model=model, status_code=code)
            if code == 429:
                return LLMRateLimitError(self.name, msg, model=model, status_code=code)
            if code == 404:
                return LLMModelNotFoundError(self.name, msg, model=model, status_code=code)
            if code == 400:
                if "api key" in msg.lower() or "permission" in msg.lower():
                    return LLMAuthenticationError(self.name, msg, model=model, status_code=code)
                return LLMInvalidResponseError(self.name, msg, model=model, status_code=code)
            return LLMProviderServerError(self.name, msg, model=model, status_code=code)
        return LLMProviderServerError(self.name, msg, model=model, status_code=code)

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
        if not self.api_key:
            raise LLMAuthenticationError(self.name, "GEMINI_API_KEY is not configured", model=model)

        sys_text = (
            build_json_system_instruction(system_prompt, json_schema)
            if json_schema is not None
            else system_prompt
        )
        cfg_kwargs: dict[str, Any] = {
            "system_instruction": sys_text,
            "temperature": temperature,
            "max_output_tokens": max(max_tokens, 512),
        }
        if json_schema is not None:
            cfg_kwargs["response_mime_type"] = "application/json"

        started = time.perf_counter()
        client = genai.Client(
            api_key=self.api_key,
            http_options=genai_types.HttpOptions(timeout=max(1000, int(timeout * 1000))),
        )
        try:
            resp = await asyncio.wait_for(
                asyncio.to_thread(
                    client.models.generate_content,
                    model=model,
                    contents=user_prompt,
                    config=genai_types.GenerateContentConfig(**cfg_kwargs),
                ),
                timeout=timeout + 2.0,
            )
        except LLMError:
            raise
        except Exception as exc:
            raise self._map_error(exc, model) from exc
        finally:
            if hasattr(client, "close"):
                client.close()

        latency_ms = int((time.perf_counter() - started) * 1000)
        text = (getattr(resp, "text", None) or "").strip()
        if not text:
            raise LLMInvalidResponseError(
                self.name, "Gemini returned an empty response.", model=model
            )
        usage = getattr(resp, "usage_metadata", None)
        tokens_in = int(getattr(usage, "prompt_token_count", 0) or 0)
        tokens_out = int(getattr(usage, "candidates_token_count", 0) or 0)
        return LLMCompletionResult(
            text=text,
            provider=self.name,
            model=model,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            latency_ms=latency_ms,
            cost_usd=estimate_cost_usd(model, tokens_in, tokens_out),
        )

    async def embed(
        self,
        texts: list[str],
        *,
        model: str,
        dimensions: int,
        timeout: float,
    ) -> EmbeddingResult:
        if not self.api_key:
            raise LLMAuthenticationError(self.name, "GEMINI_API_KEY is not configured", model=model)
        if not texts:
            return EmbeddingResult(
                embeddings=[],
                provider=self.name,
                model=model,
                dimensions=dimensions,
                tokens_in=0,
                latency_ms=0,
                cost_usd=0.0,
            )

        started = time.perf_counter()
        client = genai.Client(
            api_key=self.api_key,
            http_options=genai_types.HttpOptions(timeout=max(1000, int(timeout * 1000))),
        )
        vectors: list[list[float]] = []
        batch_size = 100
        try:
            for i in range(0, len(texts), batch_size):
                batch = texts[i : i + batch_size]
                resp = await asyncio.wait_for(
                    asyncio.to_thread(
                        client.models.embed_content,
                        model=model,
                        contents=batch,
                        config=genai_types.EmbedContentConfig(output_dimensionality=dimensions),
                    ),
                    timeout=timeout + 2.0,
                )
                embs = getattr(resp, "embeddings", None) or []
                if len(embs) != len(batch):
                    raise LLMInvalidResponseError(
                        self.name,
                        f"Expected {len(batch)} embeddings, received {len(embs)}",
                        model=model,
                    )
                for emb in embs:
                    vals = [float(v) for v in emb.values]
                    if len(vals) != dimensions:
                        raise EmbeddingDimensionMismatchError(
                            self.name,
                            f"Model {model} returned {len(vals)} dimensions, expected {dimensions}",
                            model=model,
                        )
                    vectors.append(vals)
        except LLMError:
            raise
        except Exception as exc:
            raise self._map_error(exc, model) from exc
        finally:
            if hasattr(client, "close"):
                client.close()

        latency_ms = int((time.perf_counter() - started) * 1000)
        approx_tokens = sum(max(1, len(t) // 4) for t in texts)
        return EmbeddingResult(
            embeddings=vectors,
            provider=self.name,
            model=model,
            dimensions=dimensions,
            tokens_in=approx_tokens,
            latency_ms=latency_ms,
            cost_usd=estimate_cost_usd(model, approx_tokens, 0),
        )


class OpenAIProvider:
    name = "openai"

    def __init__(self, api_key: str) -> None:
        self.api_key = api_key.strip()

    def _map_error(self, exc: Exception, model: str) -> LLMError:
        msg = redact_sensitive(str(exc))
        status = getattr(exc, "status_code", None)
        if isinstance(exc, (openai.AuthenticationError, openai.PermissionDeniedError)):
            return LLMAuthenticationError(self.name, msg, model=model, status_code=status)
        if isinstance(exc, openai.RateLimitError):
            return LLMRateLimitError(self.name, msg, model=model, status_code=status)
        if isinstance(exc, (openai.APITimeoutError, asyncio.TimeoutError, TimeoutError)):
            return LLMTimeoutError(self.name, msg or "OpenAI request timed out", model=model, status_code=status)
        if isinstance(exc, openai.NotFoundError):
            return LLMModelNotFoundError(self.name, msg, model=model, status_code=status)
        if isinstance(exc, openai.BadRequestError):
            return LLMInvalidResponseError(self.name, msg, model=model, status_code=status)
        if isinstance(exc, (openai.InternalServerError, openai.APIConnectionError, openai.APIStatusError)):
            if status in (401, 403):
                return LLMAuthenticationError(self.name, msg, model=model, status_code=status)
            if status == 429:
                return LLMRateLimitError(self.name, msg, model=model, status_code=status)
            if status == 404:
                return LLMModelNotFoundError(self.name, msg, model=model, status_code=status)
            return LLMProviderServerError(self.name, msg, model=model, status_code=status)
        return LLMProviderServerError(self.name, msg, model=model, status_code=status)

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
        if not self.api_key:
            raise LLMAuthenticationError(self.name, "OPENAI_API_KEY is not configured", model=model)

        sys_text = (
            build_json_system_instruction(system_prompt, json_schema)
            if json_schema is not None
            else system_prompt
        )
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": [
                {"role": "system", "content": sys_text},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_schema is not None:
            kwargs["response_format"] = {"type": "json_object"}

        started = time.perf_counter()
        client = openai.AsyncOpenAI(api_key=self.api_key, timeout=timeout, max_retries=0)
        try:
            resp = await asyncio.wait_for(
                client.chat.completions.create(**kwargs),
                timeout=timeout + 2.0,
            )
        except LLMError:
            raise
        except Exception as exc:
            raise self._map_error(exc, model) from exc
        finally:
            await client.close()

        latency_ms = int((time.perf_counter() - started) * 1000)
        content = (resp.choices[0].message.content or "") if resp.choices else ""
        if not content.strip():
            raise LLMInvalidResponseError(
                self.name, "OpenAI returned an empty response.", model=model
            )
        usage = getattr(resp, "usage", None)
        tokens_in = int(getattr(usage, "prompt_tokens", 0) or 0)
        tokens_out = int(getattr(usage, "completion_tokens", 0) or 0)
        return LLMCompletionResult(
            text=content,
            provider=self.name,
            model=model,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            latency_ms=latency_ms,
            cost_usd=estimate_cost_usd(model, tokens_in, tokens_out),
        )

    async def embed(
        self,
        texts: list[str],
        *,
        model: str,
        dimensions: int,
        timeout: float,
    ) -> EmbeddingResult:
        if not self.api_key:
            raise LLMAuthenticationError(self.name, "OPENAI_API_KEY is not configured", model=model)
        if not texts:
            return EmbeddingResult(
                embeddings=[],
                provider=self.name,
                model=model,
                dimensions=dimensions,
                tokens_in=0,
                latency_ms=0,
                cost_usd=0.0,
            )

        started = time.perf_counter()
        client = openai.AsyncOpenAI(api_key=self.api_key, timeout=timeout, max_retries=0)
        vectors: list[list[float]] = []
        tokens_in = 0
        batch_size = 100
        try:
            for i in range(0, len(texts), batch_size):
                batch = texts[i : i + batch_size]
                kwargs: dict[str, Any] = {"model": model, "input": batch}
                if model.startswith("text-embedding-3-"):
                    kwargs["dimensions"] = dimensions
                resp = await asyncio.wait_for(
                    client.embeddings.create(**kwargs),
                    timeout=timeout + 2.0,
                )
                usage = getattr(resp, "usage", None)
                tokens_in += int(getattr(usage, "prompt_tokens", 0) or 0)
                if len(resp.data) != len(batch):
                    raise LLMInvalidResponseError(
                        self.name,
                        f"Expected {len(batch)} embeddings, received {len(resp.data)}",
                        model=model,
                    )
                for row in sorted(resp.data, key=lambda d: d.index):
                    vals = [float(v) for v in row.embedding]
                    if len(vals) != dimensions:
                        raise EmbeddingDimensionMismatchError(
                            self.name,
                            f"Model {model} returned {len(vals)} dimensions, expected {dimensions}",
                            model=model,
                        )
                    vectors.append(vals)
        except LLMError:
            raise
        except Exception as exc:
            raise self._map_error(exc, model) from exc
        finally:
            await client.close()

        latency_ms = int((time.perf_counter() - started) * 1000)
        return EmbeddingResult(
            embeddings=vectors,
            provider=self.name,
            model=model,
            dimensions=dimensions,
            tokens_in=tokens_in,
            latency_ms=latency_ms,
            cost_usd=estimate_cost_usd(model, tokens_in, 0),
        )
