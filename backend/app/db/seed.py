"""Seed RBAC users and knowledge base with genuine embeddings."""

import asyncio

from sqlalchemy import select

from app.config import get_settings
from app.db.models import Base, KnowledgeItem, User
from app.db.session import SessionLocal, engine
from app.knowledge.reembed import verify_embedding_dimension
from app.llm.gateway import LLMGateway
from app.security.auth import hash_password

USERS = [
    ("reporter@resolveai.local", "Reporter User", "REPORTER", "reporter123"),
    ("pm@resolveai.local", "Product Manager", "PRODUCT_MANAGER", "pm123456"),
    ("engineer@resolveai.local", "Engineer User", "ENGINEER", "engineer123"),
    ("admin@resolveai.local", "Admin User", "ADMIN", "admin123456"),
]

KB = [
    (
        "POL-CALL-07",
        "Calling curfew POL-CALL-07",
        "Outbound calls blocked when borrower local hour >= 19 or < 8 (after 7 PM and before 8 AM). Intentional mandatory compliance restriction.",
        "BUSINESS_RULE",
        "ACTIVE",
    ),
    (
        "POL-FIN-01",
        "Settlement accounting",
        "Only SETTLED payments count toward collected totals on the collection dashboard. Allocation rows must not inflate total_collected.",
        "BUSINESS_RULE",
        "ACTIVE",
    ),
    (
        "DOC-WA-OLD-01",
        "WhatsApp legacy doc",
        "Use template PAYMENT_REMINDER v1 without currency payload.",
        "DOCUMENTATION",
        "OUTDATED",
    ),
    (
        "DOC-WA-V2",
        "WhatsApp v2",
        "Use PAYMENT_REMINDER_V2 with currency INR in payload; send unless borrower explicitly opted out (whatsapp_opt_out=true).",
        "DOCUMENTATION",
        "ACTIVE",
    ),
    (
        "DOC-DIALER-01",
        "CredCollect platform architecture",
        "CredCollect Sandbox includes Collections Dashboard (dashboard_service.py), Outbound Dialer (dialer_service.py + rules/calling_hours.yaml), WhatsApp Dispatcher (whatsapp_service.py), and CSV Report Export (report_service.py).",
        "PRODUCT_DOC",
        "ACTIVE",
    ),
]


async def seed() -> None:
    settings = get_settings()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    llm = LLMGateway()
    async with SessionLocal() as db:
        await verify_embedding_dimension(db, settings.embedding_dim)
        for email, name, role, pwd in USERS:
            exists = await db.scalar(select(User).where(User.email == email))
            if exists:
                continue
            db.add(User(email=email, full_name=name, role=role, password_hash=hash_password(pwd)))

        to_embed_items: list[tuple[KnowledgeItem, str]] = []
        for ext_id, title, body, authority, status in KB:
            existing = await db.scalar(
                select(KnowledgeItem).where(KnowledgeItem.external_id == ext_id)
            )
            if existing:
                if existing.embedding is None or existing.embedding_dim != settings.embedding_dim:
                    to_embed_items.append((existing, f"{existing.title}\n{existing.body}"))
                continue
            item = KnowledgeItem(
                external_id=ext_id,
                title=title,
                body=body,
                authority=authority,
                status=status,
            )
            db.add(item)
            to_embed_items.append((item, f"{title}\n{body}"))

        if to_embed_items:
            emb_res = await llm.embed_with_meta([txt for _, txt in to_embed_items], db=db)
            for (item, _), vec in zip(to_embed_items, emb_res.embeddings):
                item.embedding = vec
                item.embedding_model = emb_res.model
                item.embedding_dim = settings.embedding_dim

        await db.commit()
        print(f"seed complete (embedded {len(to_embed_items)} knowledge items via {settings.embedding_provider})")


if __name__ == "__main__":
    asyncio.run(seed())
