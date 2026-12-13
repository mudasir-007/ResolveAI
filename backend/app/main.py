import time
import uuid

import structlog
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from prometheus_fastapi_instrumentator import Instrumentator

from app.api.extra_routes import router as extra_router
from app.api.routes import router
from app.observability.logging import configure_logging

configure_logging()
_req_logger = structlog.get_logger("app.http")

app = FastAPI(title="ResolveAI", version="0.1.0")


@app.middleware("http")
async def trace_id_middleware(request: Request, call_next) -> Response:
    trace = request.headers.get("X-Trace-Id", str(uuid.uuid4()))
    started = time.perf_counter()
    status_code = 500
    structlog.contextvars.clear_contextvars()
    structlog.contextvars.bind_contextvars(trace_id=trace)
    try:
        response = await call_next(request)
        status_code = response.status_code
    finally:
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        if request.url.path != "/metrics":
            _req_logger.info(
                "http.request",
                method=request.method,
                path=request.url.path,
                status_code=status_code,
                duration_ms=duration_ms,
            )
        structlog.contextvars.clear_contextvars()
    response.headers["X-Trace-Id"] = trace
    return response
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)
app.include_router(extra_router)
Instrumentator().instrument(app).expose(app)