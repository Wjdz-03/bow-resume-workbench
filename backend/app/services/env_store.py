from __future__ import annotations

from pathlib import Path
import re
from typing import Optional

from dotenv import dotenv_values
from pydantic import BaseModel

from app.config import AppConfig

_ALLOWED_LLM_ENV_KEYS = (
    "LLM_BASE_URL",
    "LLM_API_KEY",
    "LLM_MODEL",
    "LLM_REDACT_PII",
)
_ENV_LINE_RE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=")
_FALSE_STRINGS = frozenset({"0", "false", "no", "off"})


class LlmRuntimeConfig(BaseModel):
    base_url: str = ""
    api_key: str = ""
    model: str = ""
    redact_pii: bool = True
    timeout_seconds: float = 120.0


def mask_api_key(api_key: str) -> str:
    cleaned = (api_key or "").strip()
    if not cleaned:
        return ""
    if len(cleaned) <= 8:
        return "••••"
    return f"{cleaned[:4]}••••{cleaned[-4:]}"


def _parse_bool(raw: Optional[str], default: bool) -> bool:
    if raw is None:
        return default
    cleaned = raw.strip().lower()
    if not cleaned:
        return default
    return cleaned not in _FALSE_STRINGS


def _format_env_value(value: str) -> str:
    if any(ch in value for ch in ("\r", "\n", "\x00")):
        raise ValueError("配置值不能包含换行符或控制字符")
    if value == "":
        return ""
    needs_quote = any(ch in value for ch in (' ', '\t', '#', '"', "'"))
    if not needs_quote:
        return value
    escaped = value.replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def load_llm_config(config: AppConfig) -> LlmRuntimeConfig:
    """Load effective LLM configuration from local .env (falling back to AppConfig defaults)."""
    env_path = Path(config.env_file)
    file_vals: dict[str, Optional[str]] = {}
    if env_path.is_file():
        file_vals = dotenv_values(env_path)

    def pick_str(env_key: str, fallback: str) -> str:
        if env_key in file_vals:
            return (file_vals.get(env_key) or "").strip()
        return (fallback or "").strip()

    redact_pii = (
        _parse_bool(file_vals.get("LLM_REDACT_PII"), config.llm_redact_pii)
        if "LLM_REDACT_PII" in file_vals
        else config.llm_redact_pii
    )
    timeout_seconds = config.llm_timeout_seconds
    raw_timeout = (file_vals.get("LLM_TIMEOUT_SECONDS") or "").strip()
    if raw_timeout:
        try:
            parsed_timeout = float(raw_timeout)
            if parsed_timeout > 0:
                timeout_seconds = parsed_timeout
        except ValueError:
            pass

    return LlmRuntimeConfig(
        base_url=pick_str("LLM_BASE_URL", config.llm_base_url),
        api_key=pick_str("LLM_API_KEY", config.llm_api_key),
        model=pick_str("LLM_MODEL", config.llm_model),
        redact_pii=redact_pii,
        timeout_seconds=timeout_seconds,
    )


def save_llm_config(
    config: AppConfig,
    *,
    base_url: Optional[str] = None,
    api_key: Optional[str] = None,
    clear_api_key: bool = False,
    model: Optional[str] = None,
    redact_pii: Optional[bool] = None,
) -> LlmRuntimeConfig:
    """Atomically persist whitelisted LLM_* variables to the local gitignored .env file."""
    current = load_llm_config(config)
    updates: dict[str, str] = {}

    if base_url is not None:
        updates["LLM_BASE_URL"] = base_url.strip()
    if clear_api_key:
        updates["LLM_API_KEY"] = ""
    elif api_key is not None and api_key.strip():
        updates["LLM_API_KEY"] = api_key.strip()
    if model is not None:
        updates["LLM_MODEL"] = model.strip()
    if redact_pii is not None:
        updates["LLM_REDACT_PII"] = "true" if redact_pii else "false"

    if not updates:
        return current

    env_path = Path(config.env_file)
    existing_lines: list[str] = []
    if env_path.is_file():
        existing_lines = env_path.read_text(encoding="utf-8").splitlines()

    remaining = dict(updates)
    new_lines: list[str] = []
    for line in existing_lines:
        m = _ENV_LINE_RE.match(line)
        if m and m.group(1) in remaining and m.group(1) in _ALLOWED_LLM_ENV_KEYS:
            key = m.group(1)
            val = remaining.pop(key)
            new_lines.append(f"{key}={_format_env_value(val)}")
        else:
            new_lines.append(line)

    if remaining:
        if new_lines and new_lines[-1].strip():
            new_lines.append("")
        for key in _ALLOWED_LLM_ENV_KEYS:
            if key in remaining:
                new_lines.append(f"{key}={_format_env_value(remaining[key])}")

    env_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = env_path.with_suffix(env_path.suffix + ".tmp")
    tmp_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    tmp_path.replace(env_path)
    return load_llm_config(config)
