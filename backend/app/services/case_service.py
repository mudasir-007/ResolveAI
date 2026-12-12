import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Case, Conversation, Message, User


async def next_case_key(db: AsyncSession) -> str:
    count = await db.scalar(select(func.count()).select_from(Case)) or 0
    return f"RES-{100 + int(count)}"


async def create_case_shell(
    db: AsyncSession, user: User, title: str, description: str
) -> tuple[Case, Conversation]:
    case = Case(
        case_key=await next_case_key(db),
        title=title or description[:80],
        description=description,
        reporter_id=user.id,
        status="GATHERING_CONTEXT",
    )
    db.add(case)
    await db.flush()
    conv = Conversation(case_id=case.id)
    db.add(conv)
    await db.flush()
    return case, conv


async def append_message(
    db: AsyncSession,
    conv: Conversation,
    *,
    sender_type: str,
    content: str,
    user_id: uuid.UUID | None = None,
    agent_id: str | None = None,
    trace_id: uuid.UUID | None = None,
) -> Message:
    seq = (
        await db.scalar(
            select(func.coalesce(func.max(Message.seq_num), 0)).where(
                Message.conversation_id == conv.id
            )
        )
        or 0
    ) + 1
    msg = Message(
        conversation_id=conv.id,
        seq_num=seq,
        sender_type=sender_type,
        sender_user_id=user_id,
        agent_id=agent_id,
        content=content,
        trace_id=trace_id,
    )
    db.add(msg)
    return msg