from functools import lru_cache
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_asyncpg_url(url: str) -> str:
    """Normalize managed Postgres URLs (Neon/Render/Railway) for SQLAlchemy asyncpg."""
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


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    database_url: str = "postgresql+asyncpg://resolveai_app:devpass@localhost:15432/resolveai"
    sandbox_ro_database_url: str = (
        "postgresql+asyncpg://sandbox_ro:readonlypass@localhost:15432/resolveai"
    )

    @field_validator("database_url", "sandbox_ro_database_url", mode="before")
    @classmethod
    def _normalize_db_urls(cls, v: object) -> object:
        if isinstance(v, str):
            return normalize_asyncpg_url(v)
        return v
    jwt_secret_key: str = "dev-secret-change-me-32-bytes-min!!"
    jwt_algorithm: str = "HS256"
    jwt_expire_hours: int = 8

    llm_provider_order: str = "groq,gemini,openai"
    llm_use_fake: bool = False
    llm_timeout_fast_seconds: float = 30.0
    llm_timeout_reasoning_seconds: float = 60.0
    llm_max_retries: int = 2
    llm_retry_base_seconds: float = 1.0

    groq_api_key: str = ""
    groq_fast_model: str = "qwen/qwen3.8-27b"
    groq_reasoning_model: str = "openai/gpt-oss-120b"
    gemini_api_key: str = ""
    gemini_fast_model: str = "gemini-3.5-flash-lite"
    gemini_reasoning_model: str = "gemini-3.5-flash-lite"
    openai_api_key: str = ""
    openai_fast_model: str = "gpt-4o-mini"
    openai_reasoning_model: str = "gpt-4o"

    embedding_provider_order: str = "gemini,openai"
    embedding_provider: str = "gemini"
    embedding_model: str = "gemini-embedding-001"
    embedding_model_gemini: str = "gemini-embedding-001"
    embedding_dim: int = 768
    embedding_model_openai: str = "text-embedding-3-small"

    langsmith_tracing: bool = False
    langsmith_api_key: str = ""
    langsmith_project: str = "resolveai-dev"
    langsmith_endpoint: str = "https://api.smith.langchain.com"
    prometheus_enabled: bool = True

    sandbox_base_url: str = "http://localhost:18001"
    sandbox_repo_path: str = "./sandbox"
    max_case_steps_per_turn: int = 8
    max_patch_attempts: int = 3
    max_case_cost_usd: float = 2.0
    sandbox_force_whatsapp_fail_attempts: int = 0


@lru_cache
def get_settings() -> Settings:
    return Settings()