from __future__ import annotations

import re
import uuid
from typing import Any

from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import Case, KnowledgeItem
from app.knowledge.reembed import verify_embedding_dimension
from app.llm.gateway import LLMGateway
from app.observability.tracing import finish_span, langsmith_span

_AUTHORITY_WEIGHTS: dict[str, float] = {
    "HUMAN_CORRECTION": 1.35,
    "BUSINESS_RULE": 1.30,
    "RESOLVED_BUG": 1.15,
    "HISTORICAL_PRD": 1.05,
    "PRODUCT_DOC": 1.00,
    "DOCUMENTATION": 1.00,
}

_STOPWORDS = {
    "the",
    "and",
    "for",
    "are",
    "not",
    "with",
    "this",
    "that",
    "from",
    "please",
    "fix",
    "issue",
    "showing",
    "allowing",
    "system",
    "users",
    "agents",
}


def _tokenize_query(query: str) -> list[str]:
    tokens = re.findall(r"[A-Za-z0-9_-]{2,}", query)
    out: list[str] = []
    seen: set[str] = set()
    for tok in tokens:
        low = tok.lower()
        if low in _STOPWORDS or low in seen:
            continue
        seen.add(low)
        out.append(tok)
    return out[:12]


class KnowledgeService:
    def __init__(self, llm: LLMGateway | None = None) -> None:
        self.llm = llm or LLMGateway()

    async def search(
        self,
        db: AsyncSession,
        query: str,
        *,
        include_outdated: bool = False,
        source_types: list[str] | None = None,
        limit: int = 10,
    ) -> list[KnowledgeItem]:
        stmt = select(KnowledgeItem)
        if not include_outdated:
            stmt = stmt.where(KnowledgeItem.status.in_(["ACTIVE", "CONFLICTING"]))
        if source_types:
            stmt = stmt.where(KnowledgeItem.authority.in_(source_types))
        tokens = _tokenize_query(query)
        if tokens:
            clauses = []
            for tok in tokens:
                like = f"%{tok}%"
                clauses.append(KnowledgeItem.title.ilike(like))
                clauses.append(KnowledgeItem.body.ilike(like))
                clauses.append(KnowledgeItem.external_id.ilike(like))
            stmt = stmt.where(or_(*clauses))
        stmt = stmt.limit(limit)
        return list((await db.scalars(stmt)).all())

    async def _vector_search(
        self,
        db: AsyncSession,
        query_vec: list[float],
        *,
        include_outdated: bool,
        source_types: list[str] | None,
        limit: int,
    ) -> list[tuple[KnowledgeItem, float]]:
        dist_expr = KnowledgeItem.embedding.cosine_distance(query_vec).label("distance")
        stmt = select(KnowledgeItem, dist_expr).where(KnowledgeItem.embedding.is_not(None))
        if not include_outdated:
            stmt = stmt.where(KnowledgeItem.status.in_(["ACTIVE", "CONFLICTING"]))
        if source_types:
            stmt = stmt.where(KnowledgeItem.authority.in_(source_types))
        stmt = stmt.order_by(dist_expr).limit(limit)
        rows = (await db.execute(stmt)).all()
        return [(row[0], float(row[1])) for row in rows]

    async def _fts_search(
        self,
        db: AsyncSession,
        query: str,
        *,
        include_outdated: bool,
        source_types: list[str] | None,
        limit: int,
    ) -> list[tuple[KnowledgeItem, float]]:
        bind = db.get_bind()
        is_pg = bind is not None and bind.dialect.name == "postgresql"
        if not is_pg or not query.strip():
            items = await self.search(
                db, query, include_outdated=include_outdated, source_types=source_types, limit=limit
            )
            return [(it, 1.0) for it in items]

        tsv = func.to_tsvector(
            "english",
            func.coalesce(KnowledgeItem.title, "") + " " + func.coalesce(KnowledgeItem.body, ""),
        )
        tsq = func.websearch_to_tsquery("english", query.strip())
        rank_expr = func.ts_rank_cd(tsv, tsq).label("fts_rank")
        stmt = select(KnowledgeItem, rank_expr).where(tsv.op("@@")(tsq))
        if not include_outdated:
            stmt = stmt.where(KnowledgeItem.status.in_(["ACTIVE", "CONFLICTING"]))
        if source_types:
            stmt = stmt.where(KnowledgeItem.authority.in_(source_types))
        stmt = stmt.order_by(rank_expr.desc()).limit(limit)
        rows = (await db.execute(stmt)).all()
        ranked = [(row[0], float(row[1])) for row in rows]

        # Supplement with tokenized ILIKE matches for exact identifiers (e.g., POL-CALL-07)
        if len(ranked) < limit:
            seen_ids = {item.id for item, _ in ranked}
            lex_items = await self.search(
                db, query, include_outdated=include_outdated, source_types=source_types, limit=limit
            )
            for item in lex_items:
                if item.id not in seen_ids:
                    ranked.append((item, 0.25))
                    seen_ids.add(item.id)
        return ranked[:limit]

    async def hybrid_search(
        self,
        db: AsyncSession,
        query: str,
        limit: int = 5,
        *,
        include_outdated: bool = False,
        source_types: list[str] | None = None,
        trace_id: uuid.UUID | None = None,
    ) -> list[dict[str, Any]]:
        """Hybrid RAG combining pgvector cosine similarity + PostgreSQL tsvector via RRF."""
        async with langsmith_span(
            "knowledge.hybrid_search",
            run_type="retriever",
            inputs={"query": query, "limit": limit, "include_outdated": include_outdated},
            metadata={"trace_id": str(trace_id) if trace_id else None},
        ) as span:
            clean_query = query.strip()
            if not clean_query:
                items = await self.search(
                    db, "", include_outdated=include_outdated, source_types=source_types, limit=limit
                )
                out = [self._format_item(i, score=1.0, match_sources=["browse"]) for i in items]
                finish_span(span, outputs={"documents": out})
                return out

            settings = get_settings()
            await verify_embedding_dimension(db, settings.embedding_dim)
            candidate_k = max(limit * 3, 12)

            vec_results: list[tuple[KnowledgeItem, float]] = []
            bind = db.get_bind()
            if bind is not None and bind.dialect.name == "postgresql":
                query_vec = (await self.llm.embed([clean_query], trace_id=trace_id, db=db))[0]
                vec_results = await self._vector_search(
                    db,
                    query_vec,
                    include_outdated=include_outdated,
                    source_types=source_types,
                    limit=candidate_k,
                )

            fts_results = await self._fts_search(
                db,
                clean_query,
                include_outdated=include_outdated,
                source_types=source_types,
                limit=candidate_k,
            )

            # Reciprocal Rank Fusion (k = 60) + authority weighting
            rrf_k = 60.0
            scored: dict[uuid.UUID, dict[str, Any]] = {}

            for rank_idx, (item, distance) in enumerate(vec_results, start=1):
                entry = scored.setdefault(
                    item.id,
                    {"item": item, "rrf": 0.0, "distance": distance, "sources": []},
                )
                entry["rrf"] += 1.0 / (rrf_k + rank_idx)
                entry["distance"] = distance
                entry["sources"].append("vector")

            for rank_idx, (item, _fts_rank) in enumerate(fts_results, start=1):
                entry = scored.setdefault(
                    item.id,
                    {"item": item, "rrf": 0.0, "distance": None, "sources": []},
                )
                entry["rrf"] += 1.0 / (rrf_k + rank_idx)
                entry["sources"].append("lexical")

            ranked_entries = []
            for entry in scored.values():
                item: KnowledgeItem = entry["item"]
                auth_mult = _AUTHORITY_WEIGHTS.get(item.authority, 1.0)
                status_mult = 0.35 if item.status == "OUTDATED" else 1.0
                final_score = round(entry["rrf"] * auth_mult * status_mult, 6)
                ranked_entries.append((final_score, entry))

            ranked_entries.sort(key=lambda pair: pair[0], reverse=True)
            out = [
                self._format_item(
                    entry["item"],
                    score=final_score,
                    vector_distance=entry["distance"],
                    match_sources=entry["sources"],
                )
                for final_score, entry in ranked_entries[:limit]
            ]
            finish_span(span, outputs={"documents": out})
            return out

    @staticmethod
    def _format_item(
        item: KnowledgeItem,
        *,
        score: float,
        vector_distance: float | None = None,
        match_sources: list[str] | None = None,
    ) -> dict[str, Any]:
        return {
            "id": str(item.id),
            "external_id": item.external_id,
            "title": item.title,
            "snippet": item.body[:400],
            "body": item.body,
            "authority": item.authority,
            "status": item.status,
            "score": score,
            "vector_distance": round(vector_distance, 4) if vector_distance is not None else None,
            "match_sources": match_sources or [],
            "superseded_by_external_id": item.superseded_by_external_id,
        }

    async def ingest_item(
        self,
        db: AsyncSession,
        *,
        external_id: str,
        title: str,
        body: str,
        authority: str = "DOCUMENTATION",
        status: str = "ACTIVE",
        trace_id: uuid.UUID | None = None,
    ) -> KnowledgeItem:
        settings = get_settings()
        await verify_embedding_dimension(db, settings.embedding_dim)
        emb_res = await self.llm.embed_with_meta(
            [f"{title}\n{body}"], trace_id=trace_id, db=db
        )
        item = KnowledgeItem(
            external_id=external_id,
            title=title,
            body=body,
            authority=authority,
            status=status,
            embedding=emb_res.embeddings[0],
            embedding_model=emb_res.model,
            embedding_dim=settings.embedding_dim,
        )
        db.add(item)
        return item

    async def find_similar_cases(
        self,
        db: AsyncSession,
        query: str,
        *,
        exclude_case_id: uuid.UUID | None = None,
        limit: int = 5,
    ) -> list[dict[str, Any]]:
        tokens = _tokenize_query(query)
        stmt = select(Case).order_by(Case.updated_at.desc())
        if exclude_case_id is not None:
            stmt = stmt.where(Case.id != exclude_case_id)
        if tokens:
            clauses = []
            for tok in tokens[:6]:
                like = f"%{tok}%"
                clauses.append(Case.title.ilike(like))
                clauses.append(Case.description.ilike(like))
            stmt = stmt.where(or_(*clauses))
        rows = list((await db.scalars(stmt.limit(limit))).all())
        return [
            {
                "case_id": str(c.id),
                "case_key": c.case_key,
                "title": c.title,
                "description": c.description[:300],
                "status": c.status,
                "category": c.current_category,
            }
            for c in rows
        ]
