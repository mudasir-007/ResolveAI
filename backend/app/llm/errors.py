from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class ProviderFailureRecord:
    provider: str
    category: str
    message: str
    model: str = ""
    status_code: int | None = None
    retryable: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "provider": self.provider,
            "model": self.model,
            "category": self.category,
            "status_code": self.status_code,
            "retryable": self.retryable,
            "message": self.message,
        }


class LLMError(RuntimeError):
    """Base error for all LLM and embedding gateway failures."""

    category: str = "provider_error"
    retryable: bool = False

    def __init__(
        self,
        provider: str,
        message: str,
        *,
        model: str = "",
        status_code: int | None = None,
        retryable: bool | None = None,
    ) -> None:
        self.provider = provider
        self.model = model
        self.status_code = status_code
        if retryable is not None:
            self.retryable = retryable
        super().__init__(f"[{provider}:{self.category}] {message}")


class LLMAuthenticationError(LLMError):
    category = "auth_error"
    retryable = False


class LLMRateLimitError(LLMError):
    category = "rate_limit"
    retryable = True


class LLMTimeoutError(LLMError):
    category = "timeout"
    retryable = True


class LLMProviderServerError(LLMError):
    category = "server_error"
    retryable = True


class LLMModelNotFoundError(LLMError):
    category = "model_not_found"
    retryable = False


class LLMInvalidResponseError(LLMError):
    category = "invalid_response"
    retryable = False


class LLMConfigurationError(LLMError):
    category = "configuration_error"
    retryable = False


class EmbeddingDimensionMismatchError(LLMError):
    category = "dimension_mismatch"
    retryable = False


class LLMAllProvidersFailedError(RuntimeError):
    """Raised when every configured provider fails or has an open circuit breaker."""

    def __init__(self, operation: str, failures: list[ProviderFailureRecord]) -> None:
        self.operation = operation
        self.failures = failures
        summary = "; ".join(
            f"{f.provider}({f.category}): {f.message}" for f in failures
        ) or "no providers configured"
        super().__init__(f"All configured {operation} providers failed: {summary}")
