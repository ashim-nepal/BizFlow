from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: Literal["development", "test", "production"] = "development"
    app_name: str = "BizFlow"
    app_version: str = "0.1.0"
    debug: bool = False

    database_url: str | None = None
    db_host: str = "localhost"
    db_port: int = 5432
    db_name: str = "bizflow_dev"
    db_user: str = "postgres"
    db_password: str = ""
    db_sslmode: str = "prefer"
    db_sslrootcert: str = ""

    secret_key: str = "change-me-in-development-only-please"
    session_cookie_name: str = "bizflow_session"
    session_ttl_seconds: int = Field(default=3600, ge=300)
    # Secure + SameSite=None required for cross-origin frontend/backend
    # (e.g. Vercel frontend -> separate API host). Browsers allow Secure
    # cookies on localhost, so this is safe for local dev too.
    session_cookie_secure: bool = True
    session_cookie_samesite: Literal["lax", "strict", "none"] = "none"

    frontend_url: str = "https://biz-flow-qm5y.vercel.app"
    cors_origins: str = "http://localhost:5173,https://biz-flow-qm5y.vercel.app,https://biz-flow-one-steel.vercel.app"

    demo_mode_enabled: bool = True
    demo_account_ttl_minutes: int = Field(default=40, ge=5, le=1440)
    demo_max_active: int = Field(default=50, ge=1)
    demo_max_per_ip_per_hour: int = Field(default=5, ge=1)

    self_signup_mode: Literal["invite_only", "open", "closed"] = "invite_only"

    # Private file storage (T-265): exports/PDFs live under a non-public
    # directory with random names and are only reachable via authenticated
    # download endpoints. Relative paths resolve against the backend root.
    storage_dir: str = "var/storage"
    export_retention_days: int = Field(default=7, ge=1, le=90)

    superadmin_email: str = ""
    superadmin_password: str = ""
    superadmin_full_name: str = "BizFlow Superadmin"

    redis_url: str = ""

    @field_validator("cors_origins")
    @classmethod
    def validate_cors_origins(cls, value: str) -> str:
        origins = [origin.strip() for origin in value.split(",") if origin.strip()]
        if not origins:
            raise ValueError("CORS_ORIGINS must contain at least one origin")
        return ",".join(origins)

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        # Browsers reject SameSite=None cookies unless Secure is set.
        # Auto-correct the broken combination so cross-origin deployments
        # don't silently lose the CSRF/session cookie.
        if self.session_cookie_samesite == "none" and not self.session_cookie_secure:
            self.session_cookie_secure = True

        if self.app_env == "production":
            if not self.secret_key or self.secret_key == "change-me-in-development-only-please":
                raise ValueError("SECRET_KEY must be set to a strong value in production")
            if not self.session_cookie_secure:
                raise ValueError("SESSION_COOKIE_SECURE must be true in production")
            if not self.database_url and not self.db_password:
                raise ValueError("Database credentials must be configured in production")
        return self

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def sql_alchemy_database_url(self) -> str:
        if self.database_url:
            url = self.database_url
            if url.startswith("postgres://"):
                url = url.replace("postgres://", "postgresql+psycopg://", 1)
            elif url.startswith("postgresql://") and "+" not in url.split("://", 1)[0]:
                url = url.replace("postgresql://", "postgresql+psycopg://", 1)
            return url
        return (
            f"postgresql+psycopg://{self.db_user}:{self.db_password}"
            f"@{self.db_host}:{self.db_port}/{self.db_name}"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
