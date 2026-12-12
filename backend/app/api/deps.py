import uuid
from contextvars import ContextVar

trace_id_ctx: ContextVar[str] = ContextVar("trace_id", default="")


def new_trace_id() -> uuid.UUID:
    return uuid.uuid4()