import os
from collections.abc import AsyncGenerator
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase


def _normalize_asyncpg_url(url: str) -> str:
    value = url.strip()
    if value.startswith("postgres://"):
        value = "postgresql+asyncpg://" + value[len("postgres://") :]
    elif value.startswith("postgresql://"):
        value = "postgresql+asyncpg://" + value[len("postgresql://") :]

    parts = urlsplit(value)
    if parts.query:
        params = parse_qsl(parts.query, keep_blank_values=True)
        updated: list[tuple[str, str]] = []
        for k, v in params:
            kl = k.lower()
            if kl == "sslmode":
                if v.lower() in {"require", "verify-ca", "verify-full"}:
                    updated.append(("ssl", "require"))
                elif v.lower() == "disable":
                    updated.append(("ssl", "disable"))
            elif kl == "channel_binding":
                continue
            else:
                updated.append((k, v))
        value = urlunsplit(parts._replace(query=urlencode(updated)))
    return value


DATABASE_URL = _normalize_asyncpg_url(
    os.getenv(
        "DATABASE_URL",
        "postgresql+asyncpg://resolveai_app:devpass@localhost:15432/resolveai",
    )
)

engine = create_async_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def ensure_sandbox_schema(conn: AsyncConnection) -> None:
    """Create the sandbox schema only when absent (avoids CREATE permission errors for non-owners)."""
    exists = await conn.scalar(
        text("SELECT 1 FROM information_schema.schemata WHERE schema_name = 'sandbox'")
    )
    if not exists:
        await conn.execute(text("CREATE SCHEMA IF NOT EXISTS sandbox"))


class Base(DeclarativeBase):
    pass


async def get_session() -> AsyncGenerator[AsyncSession, None]:
    async with SessionLocal() as session:
        yield session
