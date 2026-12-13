import json
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import Base, engine, ensure_sandbox_schema, get_session
from app.services import dashboard_service, dialer_service, report_service, whatsapp_service

LOG_PATH = Path(__file__).resolve().parents[1] / "logs" / "sandbox.jsonl"

app = FastAPI(title="CredCollect Sandbox", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)
Instrumentator().instrument(app).expose(app)


def _log(event: str, **kwargs) -> None:
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).isoformat()
    row = {"ts": ts, "event": event, **kwargs}
    with LOG_PATH.open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, default=str) + "\n")
    stdout_row = {
        "timestamp": ts,
        "level": "info",
        "service": "credcollect-sandbox",
        "event": event,
        **kwargs,
    }
    print(json.dumps(stdout_row, default=str), flush=True)


@app.on_event("startup")
async def startup() -> None:
    async with engine.begin() as conn:
        await ensure_sandbox_schema(conn)
        await conn.run_sync(Base.metadata.create_all)


class DialerRequest(BaseModel):
    agent_id: str
    loan_id: str = Field(..., description="Loan UUID string")
    borrower_local_hour: int


class WhatsAppRequest(BaseModel):
    loan_id: str
    template_code: str = "PAYMENT_REMINDER_V2"
    amount: Decimal = Decimal("1500.00")


@app.get("/sandbox/health")
async def health() -> dict:
    return {"status": "ok", "service": "credcollect-sandbox"}


@app.get("/sandbox/dashboard/summary")
async def dashboard_summary(session: AsyncSession = Depends(get_session)) -> dict:
    summary = await dashboard_service.dashboard_summary(session)
    _log("dashboard.summary", **summary)
    return summary


@app.post("/sandbox/dialer/call")
async def dialer_call(body: DialerRequest) -> dict:
    result = await dialer_service.attempt_call(
        body.agent_id, body.loan_id, body.borrower_local_hour
    )
    _log("dialer.call", borrower_local_hour=body.borrower_local_hour, result=result)
    if not result.get("ok"):
        raise HTTPException(
            status_code=result.get("http_status", 403),
            detail={
                "error": result.get("error"),
                "policy_id": result.get("policy_id"),
            },
        )
    return result


@app.post("/sandbox/whatsapp/send")
async def whatsapp_send(
    body: WhatsAppRequest, session: AsyncSession = Depends(get_session)
) -> dict:
    try:
        lid = uuid.UUID(body.loan_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="invalid loan_id") from exc
    try:
        result = await whatsapp_service.send_whatsapp(
            session,
            loan_id=lid,
            template_code=body.template_code,
            amount=body.amount,
        )
    except RuntimeError as exc:
        _log("whatsapp.forced_failure", error=str(exc))
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    _log("whatsapp.send", loan_id=body.loan_id, result=result)
    return result


@app.get("/sandbox/reports/export")
async def reports_export(session: AsyncSession = Depends(get_session)) -> dict:
    csv_data = await report_service.export_csv_summary(session)
    return {"format": "csv", "content": csv_data}