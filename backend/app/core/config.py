import json
import os
from typing import Annotated, List
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_ROOT_ENV_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    ".env",
)


def _normalize_postgres_url(url: str) -> str:
    """Normalize postgres:// scheme to postgresql:// for SQLAlchemy."""
    cleaned = url.strip()
    if cleaned.startswith("postgres://"):
        return cleaned.replace("postgres://", "postgresql://", 1)
    return cleaned


class Settings(BaseSettings):
    PROJECT_NAME: str = "Yaduk AI Backend"
    API_V1_STR: str = "/api"

    POSTGRES_SERVER: str = "localhost"
    POSTGRES_USER: str = "postgres"
    POSTGRES_PASSWORD: str = "postgres"
    POSTGRES_DB: str = "yaduk"
    POSTGRES_PORT: str = "5432"

    # Supports both Neon (DATABASE_URL pooled + DATABASE_URL_UNPOOLED direct) and SQLALCHEMY_DATABASE_URI
    DATABASE_URL: str = ""
    DATABASE_URL_UNPOOLED: str = ""
    SQLALCHEMY_DATABASE_URI: str = ""

    # Environment mode: 'development' / 'production'
    ENVIRONMENT: str = "production"

    # NVIDIA NIM AI Settings
    # - Mistral Large 4 (doc generation & chatbot)
    # - Nemotron 3.5 Super VL (complex reasoning & code generation)
    NVIDIA_API_KEY: str = ""
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    NVIDIA_MISTRAL_MODEL: str = "mistralai/mistral-large-4-1t-a52b"
    NVIDIA_MISTRAL_REASONING_EFFORT: str = "low"
    NVIDIA_NEMOTRON_MODEL: str = "nvidia/nemotron-3.5-super-vl-120b-a12b"
    NVIDIA_MODEL: str = ""
    NVIDIA_TIMEOUT: float = 60.0

    # Groq AI Settings (Primary Fast Throughput Tier)
    GROQ_API_KEY: str = ""
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    GROQ_MODEL: str = "openai/gpt-oss-120b"
    GROQ_TIMEOUT: float = 25.0

    # Backward compatibility aliases for OpenRouter
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_BASE_URL: str = ""
    OPENROUTER_MODEL: str = ""
    OPENROUTER_TIMEOUT: float = 45.0

    # Task-Aware Router Optimization Configuration
    ROUTER_MODE: bool = True
    FAST_TASK_TIMEOUT: float = 25.0
    DEEP_TASK_TIMEOUT: float = 60.0

    # JWT Authentication settings
    JWT_SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days

    # CORS Configuration (Vercel, Render, and local dev)
    FRONTEND_URL: str = ""
    ALLOWED_ORIGINS: Annotated[List[str], NoDecode] = [
        "http://localhost:3000",
        "http://localhost:5173",
        "http://localhost:8080",
    ]
    ALLOWED_ORIGIN_REGEX: str = r"^https://.*\.(vercel\.app|onrender\.com)$"

    @field_validator("ALLOWED_ORIGINS", mode="before")
    @classmethod
    def _parse_allowed_origins(cls, value):
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                try:
                    parsed = json.loads(raw)
                    if isinstance(parsed, list):
                        return [str(item).strip().rstrip("/") for item in parsed if str(item).strip()]
                except json.JSONDecodeError:
                    pass
            return [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]
        if isinstance(value, list):
            return [str(item).strip().rstrip("/") for item in value if str(item).strip()]
        return value

    @model_validator(mode="after")
    def _normalize_settings(self):
        uri = self.SQLALCHEMY_DATABASE_URI or self.DATABASE_URL
        if not uri:
            uri = (
                f"postgresql://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
                f"@{self.POSTGRES_SERVER}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
            )
        self.SQLALCHEMY_DATABASE_URI = _normalize_postgres_url(uri)
        if self.DATABASE_URL_UNPOOLED:
            self.DATABASE_URL_UNPOOLED = _normalize_postgres_url(self.DATABASE_URL_UNPOOLED)

        if not self.JWT_SECRET_KEY:
            self.JWT_SECRET_KEY = f"CHANGE-ME-IN-PRODUCTION-{self.ENVIRONMENT}"

        if not self.NVIDIA_MODEL:
            self.NVIDIA_MODEL = self.NVIDIA_NEMOTRON_MODEL

        if not self.OPENROUTER_API_KEY:
            self.OPENROUTER_API_KEY = self.NVIDIA_API_KEY
        if not self.OPENROUTER_BASE_URL:
            self.OPENROUTER_BASE_URL = self.NVIDIA_BASE_URL
        if not self.OPENROUTER_MODEL:
            self.OPENROUTER_MODEL = self.NVIDIA_MODEL
        self.OPENROUTER_TIMEOUT = self.NVIDIA_TIMEOUT

        if self.FRONTEND_URL:
            clean_frontend = self.FRONTEND_URL.strip().rstrip("/")
            if clean_frontend and clean_frontend not in self.ALLOWED_ORIGINS:
                self.ALLOWED_ORIGINS.append(clean_frontend)

        return self

    model_config = SettingsConfigDict(
        env_file=(_ROOT_ENV_PATH, ".env"),
        extra="ignore",
    )


settings = Settings()
