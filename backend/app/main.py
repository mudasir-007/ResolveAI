import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from prometheus_fastapi_instrumentator import Instrumentator

from app.api.extra_routes import router as extra_router
from app.api.routes import router
from app.observability.logging import configure_logging

configure_logging()

app = FastAPI(title="ResolveAI", version="0.1.0")


@app.middleware("http")
async def trace_id_middleware(request: Request, call_next) -> Response:
    trace = request.headers.get("X-Trace-Id", str(uuid.uuid4()))
    response = await call_next(request)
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