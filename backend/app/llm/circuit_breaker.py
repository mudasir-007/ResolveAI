from __future__ import annotations

import time
from dataclasses import dataclass

from app.observability.metrics import resolveai_llm_circuit_breaker_state


@dataclass
class CircuitBreaker:
    provider: str = "unknown"
    failure_threshold: int = 5
    open_seconds: float = 30.0
    failures: int = 0
    opened_at: float | None = None
    last_error_category: str | None = None
    last_error_message: str | None = None

    @property
    def state(self) -> str:
        if self.opened_at is None:
            return "CLOSED"
        if time.time() - self.opened_at >= self.open_seconds:
            return "HALF_OPEN"
        return "OPEN"

    def _emit_gauge(self) -> None:
        code = {"CLOSED": 0, "HALF_OPEN": 1, "OPEN": 2}.get(self.state, 0)
        try:
            resolveai_llm_circuit_breaker_state.labels(provider=self.provider).set(code)
        except Exception:
            pass

    def allow(self) -> bool:
        if self.opened_at is None:
            return True
        if time.time() - self.opened_at >= self.open_seconds:
            self.opened_at = None
            self.failures = 0
            self._emit_gauge()
            return True
        self._emit_gauge()
        return False

    def record_success(self) -> None:
        self.failures = 0
        self.opened_at = None
        self.last_error_category = None
        self.last_error_message = None
        self._emit_gauge()

    def record_failure(self, *, category: str = "error", message: str = "") -> None:
        self.failures += 1
        self.last_error_category = category
        self.last_error_message = message[:300] if message else None
        if self.failures >= self.failure_threshold:
            self.opened_at = time.time()
        self._emit_gauge()


breakers: dict[str, CircuitBreaker] = {}


def get_breaker(provider: str) -> CircuitBreaker:
    br = breakers.get(provider)
    if br is None:
        br = CircuitBreaker(provider=provider)
        breakers[provider] = br
    return br