"""Dimension verification and safe migration/re-embedding utility for pgvector."""

from __future__ import annotations

import asyncio
import re

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import KnowledgeItem
from app.db.session import SessionLocal
from app.llm.errors import EmbeddingDimensionMismatchError
from app.llm.gateway import LLMGateway

_VECTOR_DIM_RE = re.compile(r"vector\((\d+)\)")


async def get_db_embedding_column_dim(db: AsyncSession) -> int | None:
    """Inspect the PostgreSQL knowledge_items.embedding column dimension."""
    bind = db.get_bind()
    if bind is None or bind.dialect.name != "postgresql":
        return None

    row = (
        await db.execute(
            text(
                "SELECT format_type(a.atttypid, a.atttypmod) "
                "FROM pg_attribute a "
                "JOIN pg_class c ON a.attrelid = c.oid "
                "JOIN pg_namespace n ON c.relnamespace = n.oid "
                "WHERE n.nspname = 'public' "
                "AND c.relname = 'knowledge_items' "
                "AND a.attname = 'embedding' "
                "AND NOT a.attisdropped"
            )
        )
    ).scalar_one_or_none()
    if not row:
        return None
    m = _VECTOR_DIM_RE.search(str(row))
    return int(m.group(1)) if m else None


async def verify_embedding_dimension(db: AsyncSession, expected_dim: int | None = None) -> None:
    """Raise EmbeddingDimensionMismatchError if pgvector column dimension != expected_dim."""
    dim = int(expected_dim or get_settings().embedding_dim)
    db_dim = await get_db_embedding_column_dim(db)
    if db_dim is not None and db_dim != dim:
        raise EmbeddingDimensionMismatchError(
            "pgvector",
            f"Database column knowledge_items.embedding is vector({db_dim}) but EMBEDDING_DIM={dim}. "
            "Run `python -m app.knowledge.reembed` to migrate the column and re-embed items safely.",
        )


async def sync_embedding_schema_and_reembed(
    *,
    target_dim: int | None = None,
    force_reembed: bool = False,
) -> dict[str, int | str]:
    """Safely alter pgvector column dimension if changed and re-embed knowledge items."""
    settings = get_settings()
    dim = int(target_dim or settings.embedding_dim)
    llm = LLMGateway()

    async with SessionLocal() as db:
        current_dim = await get_db_embedding_column_dim(db)
        schema_altered = False

        if current_dim is not None and current_dim != dim:
            await db.execute(text("DROP INDEX IF EXISTS idx_knowledge_embedding"))
            await db.execute(
                text(
                    f"ALTER TABLE knowledge_items "
                    f"ALTER COLUMN embedding TYPE vector({dim}) USING NULL"
                )
            )
            await db.execute(
                text("UPDATE knowledge_items SET embedding_model = NULL, embedding_dim = NULL")
            )
            await db.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS idx_knowledge_embedding "
                    "ON knowledge_items USING hnsw (embedding vector_cosine_ops)"
                )
            )
            await db.commit()
            schema_altered = True
            force_reembed = True

        stmt = select(KnowledgeItem)
        if not force_reembed:
            stmt = stmt.where(
                (KnowledgeItem.embedding.is_(None))
                | (KnowledgeItem.embedding_dim.is_(None))
                | (KnowledgeItem.embedding_dim != dim)
            )
        items = list((await db.scalars(stmt)).all())
        if not items:
            return {"dim": dim, "reembedded": 0, "schema_altered": int(schema_altered)}

        texts = [f"{item.title}\n{item.body}" for item in items]
        emb_res = await llm.embed_with_meta(texts, db=db)
        for item, vec in zip(items, emb_res.embeddings):
            if len(vec) != dim:
                raise EmbeddingDimensionMismatchError(
                    emb_res.provider,
                    f"Refusing to store {len(vec)}-dim vector into vector({dim})",
                    model=emb_res.model,
                )
            item.embedding = vec
            item.embedding_model = emb_res.model
            item.embedding_dim = dim
        await db.commit()
        return {
            "dim": dim,
            "reembedded": len(items),
            "schema_altered": int(schema_altered),
            "provider": emb_res.provider,
            "model": emb_res.model,
        }


if __name__ == "__main__":
    result = asyncio.run(sync_embedding_schema_and_reembed())
    print(result)
