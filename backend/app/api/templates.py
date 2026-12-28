import mimetypes
from pathlib import Path
import re
from typing import Any
from urllib.parse import unquote

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

from app.api.deps import WorkspaceContext, get_workspace, has_traversal_encoding
from app.services.media_service import MAX_MEDIA_BYTES
from app.services.template_registry import list_html_templates, list_latex_templates

router = APIRouter(prefix="/api", tags=["templates"])

_WINDOWS_DRIVE_RE = re.compile(r"^[A-Za-z]:")
_EXPLICIT_MEDIA_TYPES: dict[str, str] = {
    ".svg": "image/svg+xml",
    ".css": "text/css",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".json": "application/json",
    ".html": "text/html",
    ".ico": "image/x-icon",
}


def _guess_media_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in _EXPLICIT_MEDIA_TYPES:
        return _EXPLICIT_MEDIA_TYPES[ext]
    guessed, _ = mimetypes.guess_type(path.name)
    return guessed or "application/octet-stream"


@router.get("/templates")
def get_templates() -> dict[str, Any]:
    return {
        "html": list_html_templates(),
        "latex": list_latex_templates(),
    }


@router.get("/assets/asu/{asset_path:path}")
def get_asu_asset(
    asset_path: str,
    request: Request,
    ws: WorkspaceContext = Depends(get_workspace),
) -> FileResponse:
    raw_path = request.scope.get("raw_path", b"").decode("latin-1", errors="ignore")
    unquoted = unquote(asset_path)
    double_unquoted = unquote(unquoted)

    for candidate_str in (asset_path, unquoted, double_unquoted):
        if has_traversal_encoding(raw_path, candidate_str):
            raise HTTPException(status_code=403, detail="Forbidden asset path")
        norm = candidate_str.strip()
        if (
            not norm
            or norm.startswith("/")
            or _WINDOWS_DRIVE_RE.match(norm)
            or any(part in ("", ".", "..") for part in norm.split("/"))
        ):
            raise HTTPException(status_code=403, detail="Forbidden asset path")

    assets_root = ws.config.asu_assets_dir.resolve()
    resolved = (assets_root / double_unquoted).resolve()
    if resolved == assets_root or not resolved.is_relative_to(assets_root):
        raise HTTPException(status_code=403, detail="Forbidden asset path")
    if not resolved.is_file():
        raise HTTPException(status_code=404, detail="Asset not found")

    return FileResponse(resolved, media_type=_guess_media_type(resolved))


@router.post("/media/upload", status_code=201)
async def upload_media(
    file: UploadFile = File(...),
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, Any]:
    data = await file.read(MAX_MEDIA_BYTES + 1)
    try:
        asset = ws.media_service().save_upload(file.filename or "", data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "filename": asset.filename,
        "rel_path": asset.rel_path,
        "url": f"/api/media/{asset.filename}",
        "size_bytes": asset.size_bytes,
        "sha256": asset.sha256,
    }


@router.get("/media/{filename:path}")
def get_media(
    filename: str,
    request: Request,
    ws: WorkspaceContext = Depends(get_workspace),
) -> FileResponse:
    raw_path = request.scope.get("raw_path", b"").decode("latin-1", errors="ignore")
    decoded = unquote(filename)
    double_decoded = unquote(decoded)
    if has_traversal_encoding(raw_path, decoded) or has_traversal_encoding(
        raw_path, double_decoded
    ):
        raise HTTPException(status_code=400, detail="Invalid media filename")

    try:
        resolved = ws.media_service().resolve_safe_path(double_decoded)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not resolved.is_file():
        raise HTTPException(status_code=404, detail="Media file not found")
    headers = {"X-Content-Type-Options": "nosniff"}
    if resolved.suffix.lower() == ".svg":
        headers["Content-Security-Policy"] = (
            "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        )
    return FileResponse(
        resolved,
        media_type=_guess_media_type(resolved),
        headers=headers,
    )
