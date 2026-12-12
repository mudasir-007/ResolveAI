from __future__ import annotations

from contextlib import asynccontextmanager
from functools import lru_cache
from typing import Any, AsyncIterator
from uuid import UUID

import structlog
from langsmith import Client
from langsmith.run_helpers import get_current_run_tree, trace, tracing_context

from app.config import get_settings
from app.security.redactor import redact_data, redact_sensitive

logger = structlog.get_logger(__name__)


class _NoOpRun:
    id = None
    metadata: dict[str, Any] = {}

    def end(self, **kwargs: Any) -> None:
        return None


def _on_tracing_error(exc: Exception) -> None:
    logger.warning("langsmith.tracing_error", error=redact_sensitive(str(exc)))


def is_langsmith_enabled() -> bool:
    settings = get_settings()
    return bool(settings.langsmith_tracing and settings.langsmith_api_key.strip())


@lru_cache(maxsize=1)
def _cached_client(api_key: str, api_url: str) -> Client:
    return Client(
        api_key=api_key,
        api_url=api_url,
        anonymizer=redact_data,
        tracing_error_callback=_on_tracing_error,
        auto_batch_tracing=True,
    )


def get_langsmith_client() -> Client | None:
    if not is_langsmith_enabled():
        return None
    settings = get_settings()
    try:
        return _cached_client(settings.langsmith_api_key.strip(), settings.langsmith_endpoint)
    except Exception as exc:
        _on_tracing_error(exc)
        return None


def get_current_langsmith_run_id() -> str | None:
    try:
        rt = get_current_run_tree()
        return str(rt.id) if rt is not None else None
    except Exception:
        return None


@asynccontextmanager
async def langsmith_span(
    name: str,
    *,
    run_type: str = "chain",
    inputs: dict[str, Any] | None = None,
    tags: list[str] | None = None,
    metadata: dict[str, Any] | None = None,
) -> AsyncIterator[Any]:
    """Fail-open redacted LangSmith trace span supporting nested async execution."""
    client = get_langsmith_client()
    if client is None:
        yield _NoOpRun()
        return

    settings = get_settings()
    safe_inputs = redact_data(inputs or {})
    safe_meta = redact_data(metadata or {})

    try:
        ctx_mgr = tracing_context(
            enabled=True,
            project_name=settings.langsmith_project,
            client=client,
        )
        run_mgr = trace(
            name,
            run_type=run_type,  # type: ignore[arg-type]
            inputs=safe_inputs,
            tags=tags,
            metadata=safe_meta,
            project_name=settings.langsmith_project,
            client=client,
        )
        ctx_mgr.__enter__()
    except Exception as exc:
        _on_tracing_error(exc)
        yield _NoOpRun()
        return

    try:
        run = await run_mgr.__aenter__()
    except Exception as exc:
        _on_tracing_error(exc)
        try:
            ctx_mgr.__exit__(None, None, None)
        except Exception:
            pass
        yield _NoOpRun()
        return

    app_exc: BaseException | None = None
    try:
        yield run
    except BaseException as exc:
        app_exc = exc
        raise
    finally:
        try:
            if app_exc is not None:
                await run_mgr.__aexit__(type(app_exc), app_exc, app_exc.__traceback__)
            else:
                await run_mgr.__aexit__(None, None, None)
        except Exception as exc:
            _on_tracing_error(exc)
        finally:
            try:
                ctx_mgr.__exit__(None, None, None)
            except Exception:
                pass


def finish_span(run: Any, *, outputs: dict[str, Any] | None = None, error: str | None = None) -> None:
    if isinstance(run, _NoOpRun) or run is None:
        return
    try:
        safe_outputs = redact_data(outputs) if outputs is not None else None
        safe_error = redact_sensitive(error) if error is not None else None
        run.end(outputs=safe_outputs, error=safe_error)
    except Exception as exc:
        _on_tracing_error(exc)


def record_langsmith_feedback(
    *,
    run_id: str | UUID | None,
    key: str,
    score: float,
    comment: str = "",
) -> bool:
    if not run_id:
        return False
    client = get_langsmith_client()
    if client is None:
        return False
    try:
        client.create_feedback(
            run_id=str(run_id),
            key=key,
            score=score,
            comment=redact_sensitive(comment) if comment else None,
        )
        return True
    except Exception as exc:
        _on_tracing_error(exc)
        return False


def flush_langsmith() -> None:
    client = get_langsmith_client()
    if client is not None:
        try:
            client.flush()
        except Exception as exc:
            _on_tracing_error(exc)
