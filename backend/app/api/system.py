import shutil
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, StrictBool, StrictStr

from app.api.deps import (
    WorkspaceContext,
    get_workspace,
    resolve_effective_browser_path,
)
from app.db.repositories.settings import SettingsRepository
from app.schemas.common import WorkspaceMode
from app.services.template_registry import get_template_meta

router = APIRouter(prefix="/api", tags=["system"])


class SettingsUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    strict_evidence: Optional[StrictBool] = None
    browser_path: Optional[StrictStr] = None
    default_template_id: Optional[StrictStr] = None


class SwitchModeRequest(BaseModel):
    mode: WorkspaceMode


def _build_settings_response(ws: WorkspaceContext) -> dict[str, Any]:
    detected = ws.config.detect_browser_path()
    settings: dict[str, Any] = {
        "strict_evidence": False,
        "browser_path": str(detected) if detected is not None else "",
        "default_template_id": "asu-default",
    }
    stored = SettingsRepository(ws.active_db()).get_all()
    for key in ("strict_evidence", "browser_path", "default_template_id"):
        if key in stored:
            settings[key] = stored[key]
    settings["active_mode"] = ws.active_mode
    return settings


@router.get("/health")
def get_health(ws: WorkspaceContext = Depends(get_workspace)) -> dict[str, Any]:
    scripts_dir = ws.config.asu_skills_dir / "make-resume" / "scripts"
    scripts_ok = all(
        (scripts_dir / name).is_file()
        for name in ("build-asu-resume.mjs", "inline-template.mjs", "export-resume-pdf.mjs")
    )
    detected = resolve_effective_browser_path(ws.config, ws.active_db())
    return {
        "status": "ok",
        "mode": ws.active_mode,
        "asu_assets_ok": ws.config.asu_assets_dir.is_dir(),
        "asu_scripts_ok": scripts_ok,
        "node_ok": shutil.which("node") is not None,
        "browser_path": str(detected) if detected is not None else None,
        "workspace_dir": str(ws.active_db().base_dir),
    }


@router.get("/settings")
def get_settings(ws: WorkspaceContext = Depends(get_workspace)) -> dict[str, Any]:
    return _build_settings_response(ws)


@router.put("/settings")
def update_settings(
    req: SettingsUpdateRequest, ws: WorkspaceContext = Depends(get_workspace)
) -> dict[str, Any]:
    repo = SettingsRepository(ws.active_db())
    for key in req.model_fields_set:
        value = getattr(req, key)
        if value is None:
            raise HTTPException(
                status_code=422, detail=f"Setting {key!r} cannot be null"
            )
        if key == "default_template_id":
            try:
                get_template_meta(value)
            except KeyError as exc:
                raise HTTPException(
                    status_code=422, detail=f"Unknown template_id: {value!r}"
                ) from exc
        repo.set(key, value)
    return _build_settings_response(ws)


@router.post("/workspace/switch-mode")
def switch_workspace_mode(
    req: SwitchModeRequest, ws: WorkspaceContext = Depends(get_workspace)
) -> dict[str, str]:
    db = ws.switch_mode(req.mode)
    return {"mode": ws.active_mode, "workspace_dir": str(db.base_dir)}


@router.post("/workspace/reset-demo")
def reset_demo_workspace(
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, str]:
    ws.reset_demo()
    return {"status": "ok"}
