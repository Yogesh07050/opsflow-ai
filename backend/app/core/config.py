"""Application settings.

Values come from environment variables, falling back to the repository-root
``.env`` (and ``backend/.env`` if present). Inside Docker Compose the service
hostnames are injected through the ``environment:`` block, so the same ``.env``
drives host-side development and the containerised stack.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import parse_qsl, quote_plus, urlencode, urlsplit, urlunsplit

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent

AppEnv = Literal["development", "test", "production"]


def normalize_database_url(url: str) -> str:
    """Accept the URL shapes managed providers hand out and return an asyncpg SQLAlchemy URL.

    * ``postgres://`` / ``postgresql://`` → ``postgresql+asyncpg://``
    * libpq's ``?sslmode=require`` (Render, Heroku, Neon, Supabase) → asyncpg's ``?ssl=require``
    """
    parts = urlsplit(url)
    scheme = parts.scheme
    if scheme in ("postgres", "postgresql"):
        scheme = "postgresql+asyncpg"
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    if scheme == "postgresql+asyncpg":
        sslmode = query.pop("sslmode", None)
        if sslmode and sslmode not in ("disable", "allow") and "ssl" not in query:
            query["ssl"] = "require"
        query.pop("channel_binding", None)  # libpq-only option asyncpg rejects
    return urlunsplit((scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def normalize_redis_url(url: str, database: int | None = None) -> str:
    """Pin a database index (when the URL has none) and make TLS URLs Celery/redis-py friendly."""
    parts = urlsplit(url)
    path = parts.path
    if database is not None and path in ("", "/"):
        path = f"/{database}"
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    if parts.scheme == "rediss" and "ssl_cert_reqs" not in query:
        query["ssl_cert_reqs"] = "required"
    return urlunsplit((parts.scheme, parts.netloc, path, urlencode(query), parts.fragment))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ── Application ────────────────────────────────────────────────────────
    app_name: str = "OpsFlow AI"
    app_version: str = "0.1.0"
    app_env: AppEnv = "development"
    debug: bool = False
    log_level: str = "INFO"
    api_v1_prefix: str = "/api/v1"
    frontend_url: str = "http://localhost:8088"
    cors_origins: str = "http://localhost:8088,http://localhost:5180"

    # ── Security ───────────────────────────────────────────────────────────
    secret_key: str = Field(min_length=32)
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = Field(default=15, ge=1, le=24 * 60)
    refresh_token_expire_days: int = Field(default=14, ge=1, le=365)
    refresh_cookie_name: str = "opsflow_refresh"
    # Fernet key for integration secrets; derived from SECRET_KEY when unset (see integrations/crypto.py).
    encryption_key: str | None = None
    cookie_secure: bool = False
    cookie_domain: str | None = None
    invitation_expire_days: int = Field(default=7, ge=1, le=90)
    # Rate limits for credential endpoints: (requests, window seconds). Redis-backed in
    # production; disabled by the test-suite which signs in hundreds of times per minute.
    rate_limit_enabled: bool = True
    auth_rate_limit_per_ip: tuple[int, int] = (30, 60)
    login_rate_limit_per_account: tuple[int, int] = (10, 900)
    register_rate_limit_per_ip: tuple[int, int] = (10, 3600)
    # Argon2id parameters (lowered in the test environment for speed).
    argon2_time_cost: int = Field(default=3, ge=1)
    argon2_memory_cost: int = Field(default=65536, ge=8192)
    argon2_parallelism: int = Field(default=4, ge=1)

    # ── PostgreSQL ─────────────────────────────────────────────────────────
    postgres_user: str = "opsflow"
    postgres_password: str = "opsflow"
    postgres_db: str = "opsflow"
    postgres_host: str = "localhost"
    postgres_port: int = 5440
    database_url: str | None = None
    test_database_url: str | None = None
    database_pool_size: int = Field(default=10, ge=1)
    database_max_overflow: int = Field(default=10, ge=0)
    database_echo: bool = False

    # Run background work inline in the API process instead of through Celery
    # (always true in tests; handy for demos without a worker).
    tasks_inline: bool = False
    max_upload_bytes: int = 20 * 1024 * 1024
    # How long a second worker waits for a document another worker is already processing
    # before taking over (covers a worker that died mid-task).
    document_processing_wait_seconds: float = Field(default=180.0, ge=0.0)

    # ── Redis / Celery ─────────────────────────────────────────────────────
    redis_host: str = "localhost"
    redis_port: int = 6390
    redis_url: str | None = None
    celery_broker_url: str | None = None
    celery_result_backend: str | None = None

    # ── Object storage ─────────────────────────────────────────────────────
    # "s3": any S3-compatible bucket (MinIO locally). "database": documents are stored as
    # binary rows in PostgreSQL — no bucket needed (used on Render's free tier).
    storage_backend: Literal["s3", "database"] = "s3"
    s3_endpoint_url: str = "http://localhost:9100"
    s3_access_key: str = "opsflow"
    s3_secret_key: str = "opsflow-storage-secret"
    s3_bucket: str = "opsflow-documents"
    s3_region: str = "us-east-1"
    s3_use_ssl: bool = False

    # ── E-mail ─────────────────────────────────────────────────────────────
    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_use_tls: bool = False
    smtp_from_email: str = "noreply@opsflow.local"

    # ── AI providers ───────────────────────────────────────────────────────
    # Groq, OpenAI and xAI share the OpenAI-compatible chat API; Anthropic uses the Messages API.
    ai_provider: Literal["groq", "openai", "xai", "anthropic"] = "groq"
    ai_timeout_seconds: int = Field(default=60, ge=5, le=600)
    ai_max_retries: int = Field(default=3, ge=0, le=6)
    ai_temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    ai_max_tokens: int = Field(default=2048, ge=64, le=32_000)
    # Reasoning models (gpt-oss, o-series): keep thinking short for structured extraction.
    ai_reasoning_effort: Literal["low", "medium", "high"] | None = "low"
    # Provider rate limits (HTTP 429) are waited out rather than failing the workflow:
    # up to this many extra attempts, each waiting what the provider asked (capped).
    ai_rate_limit_max_retries: int = Field(default=8, ge=0, le=20)
    ai_rate_limit_max_wait_seconds: float = Field(default=30.0, ge=1.0, le=300.0)
    groq_api_key: str | None = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_base_url: str = "https://api.groq.com/openai/v1"
    openai_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    openai_base_url: str = "https://api.openai.com/v1"
    xai_api_key: str | None = None
    xai_model: str = "grok-4-fast"
    xai_base_url: str = "https://api.x.ai/v1"
    anthropic_api_key: str | None = None
    anthropic_model: str = "claude-sonnet-5-5"
    anthropic_base_url: str = "https://api.anthropic.com"

    # ── Derived values ─────────────────────────────────────────────────────
    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def is_test(self) -> bool:
        return self.app_env == "test"

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]
        frontend = self.frontend_url.rstrip("/")
        if frontend and frontend not in origins:
            origins.append(frontend)  # the public frontend may always call the API
        return origins

    def _build_postgres_url(self, database: str) -> str:
        return (
            f"postgresql+asyncpg://{quote_plus(self.postgres_user)}:"
            f"{quote_plus(self.postgres_password)}@{self.postgres_host}:{self.postgres_port}/{database}"
        )

    @property
    def sqlalchemy_database_url(self) -> str:
        if self.database_url:
            return normalize_database_url(self.database_url)
        return self._build_postgres_url(self.postgres_db)

    @property
    def sqlalchemy_test_database_url(self) -> str:
        if self.test_database_url:
            return normalize_database_url(self.test_database_url)
        return self._build_postgres_url(f"{self.postgres_db}_test")

    # Redis: a single REDIS_URL (managed providers) serves cache, broker and results;
    # host/port pairs fall back to separate logical databases.
    @property
    def redis_dsn(self) -> str:
        if self.redis_url:
            return normalize_redis_url(self.redis_url, database=0)
        return f"redis://{self.redis_host}:{self.redis_port}/0"

    @property
    def celery_broker_dsn(self) -> str:
        if self.celery_broker_url:
            return normalize_redis_url(self.celery_broker_url)
        if self.redis_url:
            return normalize_redis_url(self.redis_url, database=0)
        return f"redis://{self.redis_host}:{self.redis_port}/1"

    @property
    def celery_result_backend_dsn(self) -> str:
        if self.celery_result_backend:
            return normalize_redis_url(self.celery_result_backend)
        if self.redis_url:
            return normalize_redis_url(self.redis_url, database=0)
        return f"redis://{self.redis_host}:{self.redis_port}/2"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings instance (cached)."""
    return Settings()  # values come from the environment / .env
