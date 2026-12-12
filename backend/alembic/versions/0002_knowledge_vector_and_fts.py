"""knowledge vector indexes and embedding dimension metadata

Revision ID: 0002
Revises: 0001
"""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("knowledge_items")}
    if "embedding_model" not in cols:
        op.add_column("knowledge_items", sa.Column("embedding_model", sa.String(100), nullable=True))
    if "embedding_dim" not in cols:
        op.add_column("knowledge_items", sa.Column("embedding_dim", sa.Integer(), nullable=True))
    if "superseded_by_external_id" not in cols:
        op.add_column(
            "knowledge_items",
            sa.Column("superseded_by_external_id", sa.String(64), nullable=True),
        )

    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_knowledge_embedding "
        "ON knowledge_items USING hnsw (embedding vector_cosine_ops)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_knowledge_fts "
        "ON knowledge_items USING gin (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(body, '')))"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS idx_knowledge_fts")
    op.execute("DROP INDEX IF EXISTS idx_knowledge_embedding")
    op.drop_column("knowledge_items", "superseded_by_external_id")
    op.drop_column("knowledge_items", "embedding_dim")
    op.drop_column("knowledge_items", "embedding_model")
