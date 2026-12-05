from unittest.mock import patch
import pytest
from app.core.config import Settings
from app.services.ai_service import call_llm


def test_settings_normalizes_postgres_scheme_and_cors():
    s = Settings(
        DATABASE_URL="postgres://user:pass@dpg-123.oregon-postgres.render.com/yaduk",
        DATABASE_URL_UNPOOLED="postgres://user:pass@ep-123.us-east-2.aws.neon.tech/neondb?sslmode=require",
        ALLOWED_ORIGINS="http://localhost:3000, https://my-app.vercel.app/",
        FRONTEND_URL="https://custom.yaduk.dev/",
    )
    assert s.SQLALCHEMY_DATABASE_URI == "postgresql://user:pass@dpg-123.oregon-postgres.render.com/yaduk"
    assert s.DATABASE_URL_UNPOOLED == "postgresql://user:pass@ep-123.us-east-2.aws.neon.tech/neondb?sslmode=require"
    assert s.NVIDIA_MISTRAL_MODEL == "mistralai/mistral-large-4-1t-a52b"
    assert s.NVIDIA_NEMOTRON_MODEL == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert "http://localhost:3000" in s.ALLOWED_ORIGINS
    assert "https://my-app.vercel.app" in s.ALLOWED_ORIGINS
    assert "https://custom.yaduk.dev" in s.ALLOWED_ORIGINS


def test_call_llm_fast_prefers_mistral_then_falls_back(monkeypatch):
    monkeypatch.setattr("app.services.ai_service.settings.NVIDIA_API_KEY", "nvapi_test")
    monkeypatch.setattr("app.services.ai_service.settings.GROQ_API_KEY", "gsk_test")

    with (
        patch("app.services.ai_service.call_nvidia_mistral", return_value="mistral-ok") as mock_mistral,
        patch("app.services.ai_service.call_nvidia_nemotron") as mock_nemotron,
        patch("app.services.ai_service.call_groq") as mock_groq,
    ):
        res = call_llm("summarize docs", task_type="fast")
        assert res == "mistral-ok"
        assert mock_mistral.called
        assert not mock_nemotron.called
        assert not mock_groq.called


def test_call_llm_fast_falls_back_from_mistral_to_groq_then_nemotron(monkeypatch):
    monkeypatch.setattr("app.services.ai_service.settings.NVIDIA_API_KEY", "nvapi_test")
    monkeypatch.setattr("app.services.ai_service.settings.GROQ_API_KEY", "")

    with (
        patch("app.services.ai_service.call_nvidia_mistral", side_effect=RuntimeError("Mistral down")) as mock_mistral,
        patch("app.services.ai_service.call_nvidia_nemotron", return_value="nemotron-fallback") as mock_nemotron,
    ):
        res = call_llm("chat", task_type="fast")
        assert res == "nemotron-fallback"
        assert mock_mistral.called
        assert mock_nemotron.called


def test_call_llm_deep_prefers_nemotron_and_falls_back_to_mistral(monkeypatch):
    monkeypatch.setattr("app.services.ai_service.settings.NVIDIA_API_KEY", "nvapi_test")
    monkeypatch.setattr("app.services.ai_service.settings.GROQ_API_KEY", "")

    with (
        patch("app.services.ai_service.call_nvidia_nemotron", side_effect=RuntimeError("Nemotron down")) as mock_nemotron,
        patch("app.services.ai_service.call_nvidia_mistral", return_value="mistral-fallback") as mock_mistral,
    ):
        res = call_llm("generate code", task_type="deep")
        assert res == "mistral-fallback"
        assert mock_nemotron.called
        assert mock_mistral.called


def test_call_llm_raises_when_no_keys_configured(monkeypatch):
    monkeypatch.setattr("app.services.ai_service.settings.GROQ_API_KEY", "")
    monkeypatch.setattr("app.services.ai_service.settings.NVIDIA_API_KEY", "")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)

    with pytest.raises(RuntimeError, match="All AI agent tiers"):
        call_llm("hello", task_type="fast")
