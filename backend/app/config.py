from functools import lru_cache
from pathlib import Path
import tempfile
from typing import Optional

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]
_DEFAULT_ASU_ASSETS = Path.home() / ".agents" / "assets"
_DEFAULT_ASU_SKILLS = Path.home() / ".agents" / "skills"
_DEFAULT_ASU_SCRIPTS = Path.home() / ".agents" / "scripts"
_DEFAULT_WORKSPACE_DIR = PROJECT_ROOT / "workspace"
_DEFAULT_DEMO_WORKSPACE_DIR = PROJECT_ROOT / "workspace_demo"
_DEFAULT_PREFERRED_TEMP_DIR = Path(tempfile.gettempdir()) / "resume_workbench"


def _default_path_for(field_name: str) -> Path:
    mapping = {
        "asu_assets_dir": _DEFAULT_ASU_ASSETS,
        "asu_skills_dir": _DEFAULT_ASU_SKILLS,
        "asu_scripts_dir": _DEFAULT_ASU_SCRIPTS,
        "workspace_dir": _DEFAULT_WORKSPACE_DIR,
        "demo_workspace_dir": _DEFAULT_DEMO_WORKSPACE_DIR,
        "preferred_temp_dir": _DEFAULT_PREFERRED_TEMP_DIR,
    }
    return mapping[field_name]


def _browser_candidates() -> list[Path]:
    home = Path.home()
    return [
        Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"),
        Path("C:/Program Files/Microsoft/Edge/Application/msedge.exe"),
        Path("C:/Program Files/Google/Chrome/Application/chrome.exe"),
        Path("C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"),
        home / "AppData/Local/Microsoft/Edge/Application/msedge.exe",
        home / "AppData/Local/Google/Chrome/Application/chrome.exe",
    ]


class AppConfig(BaseSettings):
    """Runtime configuration with read-only ASu asset paths and workspace isolation."""

    model_config = SettingsConfigDict(
        env_file=(PROJECT_ROOT / ".env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    asu_assets_dir: Path = Field(default=_DEFAULT_ASU_ASSETS)
    asu_skills_dir: Path = Field(default=_DEFAULT_ASU_SKILLS)
    asu_scripts_dir: Path = Field(default=_DEFAULT_ASU_SCRIPTS)
    workspace_dir: Path = Field(default=_DEFAULT_WORKSPACE_DIR)
    demo_workspace_dir: Path = Field(default=_DEFAULT_DEMO_WORKSPACE_DIR)
    preferred_temp_dir: Path = Field(default=_DEFAULT_PREFERRED_TEMP_DIR)
    env_file: Path = Field(default=PROJECT_ROOT / ".env")
    browser_path: Optional[Path] = None
    port: int = 8765
    llm_base_url: str = ""
    llm_api_key: str = ""
    llm_model: str = ""
    llm_redact_pii: bool = True
    llm_timeout_seconds: float = 120.0

    @field_validator(
        "asu_assets_dir",
        "asu_skills_dir",
        "asu_scripts_dir",
        "workspace_dir",
        "demo_workspace_dir",
        "preferred_temp_dir",
        mode="before",
    )
    @classmethod
    def _empty_string_to_default(cls, value: object, info) -> object:
        if isinstance(value, str) and not value.strip():
            return _default_path_for(info.field_name)
        return value

    @field_validator("workspace_dir", "demo_workspace_dir", mode="after")
    @classmethod
    def _resolve_relative_workspace(cls, value: Path) -> Path:
        if not value.is_absolute():
            return (PROJECT_ROOT / value).resolve()
        return value

    @field_validator("browser_path", mode="before")
    @classmethod
    def _empty_browser_to_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    def resolve_temp_dir(self) -> Path:
        """Return a writable temp directory, falling back to system temp if needed."""
        for candidate in (
            self.preferred_temp_dir,
            Path(tempfile.gettempdir()) / "resume_workbench",
        ):
            try:
                candidate.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(dir=candidate, prefix=".probe_", delete=True):
                    pass
                return candidate
            except OSError:
                continue
        raise RuntimeError("Unable to find a writable temporary directory.")

    def detect_browser_path(self) -> Optional[Path]:
        """Locate Edge or Chrome executable for headless CDP PDF export."""
        if self.browser_path is not None and self.browser_path.is_file():
            return self.browser_path
        for candidate in _browser_candidates():
            if candidate.is_file():
                return candidate
        return None


@lru_cache(maxsize=1)
def get_config() -> AppConfig:
    return AppConfig()
