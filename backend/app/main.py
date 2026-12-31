from pathlib import Path
import re
from typing import Optional
from urllib.parse import unquote

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from app.api import ai, applications, claims, comments, interviews, matches, resumes, system, templates
from app.api.deps import WorkspaceContext, has_traversal_encoding
from app.api.templates import _guess_media_type
from app.config import PROJECT_ROOT, AppConfig, get_config

_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8765",
    "http://127.0.0.1:8765",
]
_WINDOWS_DRIVE_RE = re.compile(r"^[A-Za-z]:")


def create_app(
    config: Optional[AppConfig] = None,
    frontend_dist_dir: Optional[Path] = None,
) -> FastAPI:
    cfg = config or get_config()
    workspace = WorkspaceContext(cfg)

    application = FastAPI(title="Resume_Workbench API", version="0.2.1")
    application.state.workspace = workspace

    application.add_middleware(
        CORSMiddleware,
        allow_origins=_CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(system.router)
    application.include_router(ai.router)
    application.include_router(claims.router)
    application.include_router(matches.router)
    application.include_router(applications.router)
    application.include_router(interviews.router)
    application.include_router(interviews.ai_router)
    application.include_router(templates.router)
    application.include_router(resumes.router)
    application.include_router(comments.router)

    dist_dir = (
        Path(frontend_dist_dir)
        if frontend_dist_dir is not None
        else (PROJECT_ROOT / "frontend" / "dist")
    )
    index_file = dist_dir / "index.html"
    if index_file.is_file():
        dist_root = dist_dir.resolve()
        resolved_index = index_file.resolve()

        @application.api_route(
            "/api/{rest:path}",
            methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
            include_in_schema=False,
        )
        def api_not_found(rest: str) -> None:
            raise HTTPException(status_code=404, detail="API endpoint not found")

        @application.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str, request: Request) -> FileResponse:
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API endpoint not found")

            raw_path = request.scope.get("raw_path", b"").decode(
                "latin-1", errors="ignore"
            )
            decoded = unquote(full_path)
            double_decoded = unquote(decoded)
            if has_traversal_encoding(raw_path, decoded) or has_traversal_encoding(
                raw_path, double_decoded
            ):
                raise HTTPException(status_code=403, detail="Forbidden path")

            if double_decoded:
                norm = double_decoded.strip("/")
                if _WINDOWS_DRIVE_RE.match(norm) or any(
                    part in (".", "..") for part in norm.split("/") if part
                ):
                    raise HTTPException(status_code=403, detail="Forbidden path")
                candidate = (dist_root / norm).resolve()
                if not candidate.is_relative_to(dist_root):
                    raise HTTPException(status_code=403, detail="Forbidden path")
                if candidate.is_file():
                    return FileResponse(candidate, media_type=_guess_media_type(candidate))

            return FileResponse(
                resolved_index, media_type=_guess_media_type(resolved_index)
            )

    return application


app = create_app()
