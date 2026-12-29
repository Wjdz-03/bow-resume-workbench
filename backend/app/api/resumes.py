import mimetypes
from pathlib import Path
import sqlite3
from typing import Any, Optional
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

from app.api.deps import (
    WorkspaceContext,
    get_resume_or_404,
    get_workspace,
    load_gate_inputs,
    serialize_content_and_hash,
)
from app.db.repositories.comments import CommentRepository
from app.db.repositories.resumes import ResumeRepository
from app.db.repositories.snapshots import SnapshotRepository
from app.schemas.comments import ExportRequest, ExportResult
from app.schemas.common import AudienceType
from app.schemas.resume import (
    CanonicalResumeContent,
    ResumeRecord,
)
from app.services.asu_io import import_asu_html
from app.services.export_runner import ExportBlockedError
from app.services.gate_validator import evaluate_resume_gates
from app.services.html_renderer import render_resume_html
from app.services.template_registry import get_template_meta

router = APIRouter(prefix="/api", tags=["resumes"])

_EXPORT_MEDIA_TYPES: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".pdf": "application/pdf",
    ".tex": "application/x-tex; charset=utf-8",
    ".zip": "application/zip",
}


class ResumeCreateRequest(BaseModel):
    title: str
    target_role: str = ""
    audience: AudienceType = "general"
    paired_resume_id: Optional[str] = None
    template_family: str = "asu"
    template_id: str = "asu-default"
    content: Optional[CanonicalResumeContent] = None


class ResumeUpdateRequest(BaseModel):
    title: Optional[str] = None
    target_role: Optional[str] = None
    audience: Optional[AudienceType] = None
    paired_resume_id: Optional[str] = None
    template_family: Optional[str] = None
    template_id: Optional[str] = None
    content: Optional[CanonicalResumeContent] = None


class ResumeCloneRequest(BaseModel):
    title: str
    audience: AudienceType = "general"
    pair_with_source: bool = False


class ImportHtmlRequest(BaseModel):
    html: str
    title: Optional[str] = None
    target_role: Optional[str] = None


class SnapshotCreateRequest(BaseModel):
    label: str = ""


class PreviewRequest(BaseModel):
    content: Optional[CanonicalResumeContent] = None
    template_id: Optional[str] = None


def _snapshot_meta(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "trigger_type": row["trigger_type"],
        "label": row["label"],
        "content_hash": row["content_hash"],
        "artifact_format": row["artifact_format"],
        "pdf_path": row["pdf_path"],
        "export_dir": row["export_dir"],
        "created_at": row["created_at"],
    }


def _resolve_template_meta(template_id: str):
    try:
        return get_template_meta(template_id)
    except KeyError as exc:
        raise HTTPException(
            status_code=422, detail=f"Unknown template_id: {template_id!r}"
        ) from exc


def _validate_template_pair(template_id: str, explicit_family: Optional[str]):
    meta = _resolve_template_meta(template_id)
    if explicit_family is not None and explicit_family != meta.family:
        raise HTTPException(
            status_code=422,
            detail=(
                f"template_family {explicit_family!r} does not match "
                f"template_id {meta.id!r} (expected {meta.family!r})"
            ),
        )
    return meta


def _sync_content_template(
    content: CanonicalResumeContent, family: str, template_id: str
) -> CanonicalResumeContent:
    return content.model_copy(
        update={
            "template": content.template.model_copy(
                update={"family": family, "template_id": template_id}
            )
        }
    )


def _sync_resume_template(resume: ResumeRecord) -> tuple[str, str, CanonicalResumeContent]:
    try:
        meta = get_template_meta(resume.template_id)
        family, template_id = meta.family, meta.id
    except KeyError:
        family, template_id = resume.template_family, resume.template_id
    return family, template_id, _sync_content_template(resume.content, family, template_id)


def _normalize_imported_template(content: CanonicalResumeContent) -> tuple[str, str]:
    raw_id = content.template.template_id
    if content.template.family == "classic-18" and raw_id.isdigit():
        raw_id = f"classic-{raw_id.zfill(2)}"
    try:
        meta = get_template_meta(raw_id)
        return meta.family, meta.id
    except KeyError:
        if content.template.family == "classic-18":
            return "classic-18", "classic-01"
        return "asu", "asu-default"


@router.get("/resumes", response_model=list[ResumeRecord])
def list_resumes(ws: WorkspaceContext = Depends(get_workspace)) -> list[ResumeRecord]:
    return ResumeRepository(ws.active_db()).list_all()


@router.post("/resumes", response_model=ResumeRecord, status_code=201)
def create_resume(
    req: ResumeCreateRequest, ws: WorkspaceContext = Depends(get_workspace)
) -> ResumeRecord:
    explicit_family = (
        req.template_family if "template_family" in req.model_fields_set else None
    )
    meta = _validate_template_pair(req.template_id, explicit_family)
    base_content = (
        req.content if req.content is not None else CanonicalResumeContent()
    )
    content = _sync_content_template(base_content, meta.family, meta.id)
    resume = ResumeRecord(
        id=f"res-{uuid4().hex[:12]}",
        title=req.title,
        target_role=req.target_role,
        audience=req.audience,
        paired_resume_id=req.paired_resume_id,
        template_family=meta.family,
        template_id=meta.id,
        content=content,
    )
    try:
        return ResumeRepository(ws.active_db()).create(resume)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(
            status_code=422, detail=f"Invalid resume reference: {exc}"
        ) from exc


@router.post("/resumes/import-html", response_model=ResumeRecord, status_code=201)
def import_html_resume(
    req: ImportHtmlRequest, ws: WorkspaceContext = Depends(get_workspace)
) -> ResumeRecord:
    content = import_asu_html(req.html)
    family, template_id = _normalize_imported_template(content)
    content = _sync_content_template(content, family, template_id)
    title = (
        req.title.strip()
        if req.title and req.title.strip()
        else (f"{content.profile.name} · 导入简历" if content.profile.name else "导入简历")
    )
    target_role = (
        req.target_role if req.target_role is not None else content.profile.target_role
    )
    resume = ResumeRecord(
        id=f"res-{uuid4().hex[:12]}",
        title=title,
        target_role=target_role,
        audience="general",
        template_family=family,
        template_id=template_id,
        content=content,
    )
    return ResumeRepository(ws.active_db()).create(resume)


@router.get("/resumes/{resume_id}", response_model=ResumeRecord)
def get_resume(
    resume_id: str, ws: WorkspaceContext = Depends(get_workspace)
) -> ResumeRecord:
    return get_resume_or_404(ws.active_db(), resume_id)


@router.put("/resumes/{resume_id}", response_model=ResumeRecord)
def update_resume(
    resume_id: str,
    req: ResumeUpdateRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ResumeRecord:
    db = ws.active_db()
    existing = get_resume_or_404(db, resume_id)
    updates: dict[str, Any] = {}
    for field in (
        "title",
        "target_role",
        "audience",
        "paired_resume_id",
        "template_family",
        "template_id",
        "content",
    ):
        if field in req.model_fields_set:
            value = getattr(req, field)
            if field != "paired_resume_id" and value is None:
                raise HTTPException(
                    status_code=422, detail=f"Field {field!r} cannot be null"
                )
            if field not in ("template_family", "template_id", "content"):
                updates[field] = value

    target_template_id = (
        req.template_id
        if "template_id" in req.model_fields_set
        else existing.template_id
    )
    explicit_family = (
        req.template_family if "template_family" in req.model_fields_set else None
    )
    meta = _validate_template_pair(target_template_id, explicit_family)
    base_content = (
        req.content if "content" in req.model_fields_set else existing.content
    )
    updates["template_id"] = meta.id
    updates["template_family"] = meta.family
    updates["content"] = _sync_content_template(base_content, meta.family, meta.id)

    updated = existing.model_copy(update=updates)
    try:
        return ResumeRepository(db).update(updated)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(
            status_code=422, detail=f"Invalid resume reference: {exc}"
        ) from exc


@router.delete("/resumes/{resume_id}")
def delete_resume(
    resume_id: str, ws: WorkspaceContext = Depends(get_workspace)
) -> dict[str, bool]:
    deleted = ResumeRepository(ws.active_db()).delete(resume_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Resume not found")
    return {"deleted": True}


@router.post("/resumes/{resume_id}/clone", response_model=ResumeRecord, status_code=201)
def clone_resume(
    resume_id: str,
    req: ResumeCloneRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ResumeRecord:
    db = ws.active_db()
    get_resume_or_404(db, resume_id)
    repo = ResumeRepository(db)
    return repo.clone(
        source_id=resume_id,
        new_title=req.title,
        audience=req.audience,
        pair_with_source=req.pair_with_source,
    )


@router.get("/resumes/{resume_id}/snapshots")
def list_snapshots(
    resume_id: str, ws: WorkspaceContext = Depends(get_workspace)
) -> list[dict[str, Any]]:
    db = ws.active_db()
    get_resume_or_404(db, resume_id)
    rows = SnapshotRepository(db).list_by_resume(resume_id)
    return [_snapshot_meta(row) for row in rows]


@router.post("/resumes/{resume_id}/snapshots", status_code=201)
def create_snapshot(
    resume_id: str,
    req: SnapshotCreateRequest = Body(default_factory=SnapshotCreateRequest),
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, Any]:
    db = ws.active_db()
    resume = get_resume_or_404(db, resume_id)
    _, template_id, synced_content = _sync_resume_template(resume)
    canonical_json, content_hash = serialize_content_and_hash(
        synced_content, template_id, resume.audience
    )
    row = SnapshotRepository(db).create(
        resume_id=resume.id,
        trigger_type="manual",
        label=req.label.strip() or "手动快照",
        content_json=canonical_json,
        content_hash=content_hash,
    )
    return _snapshot_meta(row)


@router.post("/resumes/{resume_id}/snapshots/{snapshot_id}/restore", response_model=ResumeRecord)
def restore_snapshot(
    resume_id: str,
    snapshot_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ResumeRecord:
    db = ws.active_db()
    resume = get_resume_or_404(db, resume_id)
    snap_repo = SnapshotRepository(db)
    target = snap_repo.get(snapshot_id)
    if target is None or target["resume_id"] != resume_id:
        raise HTTPException(status_code=404, detail="Snapshot not found")

    _, cur_template_id, cur_synced_content = _sync_resume_template(resume)
    current_json, current_hash = serialize_content_and_hash(
        cur_synced_content, cur_template_id, resume.audience
    )
    snap_repo.create(
        resume_id=resume.id,
        trigger_type="auto",
        label="恢复前自动快照",
        content_json=current_json,
        content_hash=current_hash,
    )

    restored_content = CanonicalResumeContent.model_validate_json(target["content_json"])
    try:
        meta = get_template_meta(restored_content.template.template_id)
        family, template_id = meta.family, meta.id
    except KeyError:
        family, template_id = resume.template_family, resume.template_id
    updates: dict[str, Any] = {
        "template_family": family,
        "template_id": template_id,
        "content": _sync_content_template(restored_content, family, template_id),
    }
    return ResumeRepository(db).update(resume.model_copy(update=updates))


@router.post("/resumes/{resume_id}/preview")
def preview_resume(
    resume_id: str,
    req: Optional[PreviewRequest] = Body(default=None),
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, Any]:
    db = ws.active_db()
    resume = get_resume_or_404(db, resume_id)
    effective_content = (
        req.content if (req is not None and req.content is not None) else resume.content
    )
    effective_template_id = (
        req.template_id
        if (req is not None and req.template_id)
        else resume.template_id
    )
    meta = _resolve_template_meta(effective_template_id)
    if meta.family == "latex":
        raise HTTPException(
            status_code=422, detail="LaTeX templates do not support HTML preview"
        )

    open_comments = CommentRepository(db).list_by_resume(resume_id, status="open")
    comments_by_node: dict[str, list[dict[str, Any]]] = {}
    for comment in open_comments:
        comments_by_node.setdefault(comment.node_id, []).append(
            comment.model_dump(mode="json")
        )

    rendered = render_resume_html(
        effective_content,
        effective_template_id,
        mode="preview",
        asset_base_url="/api/assets/asu",
        media_base_url="/api/media",
        comments_by_node=comments_by_node,
    )

    eval_resume = resume.model_copy(
        update={
            "content": effective_content,
            "template_id": meta.id,
            "template_family": meta.family,
        }
    )
    claims_by_id, paired, strict_evidence = load_gate_inputs(db, eval_resume)
    gate_report = evaluate_resume_gates(
        eval_resume,
        claims_by_id,
        paired_resume=paired,
        strict_evidence=strict_evidence,
    )
    return {
        "html": rendered.html,
        "gate_report": gate_report,
        "referenced_assets": rendered.referenced_assets,
        "referenced_media": rendered.referenced_media,
    }


@router.post("/resumes/{resume_id}/export", response_model=ExportResult)
def export_resume(
    resume_id: str,
    req: ExportRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> Any:
    db = ws.active_db()
    resume = get_resume_or_404(db, resume_id)
    claims_by_id, paired, strict_evidence = load_gate_inputs(db, resume)
    try:
        return ws.export_runner().export_resume(
            resume,
            req,
            claims_by_id,
            paired_resume=paired,
            strict_evidence=strict_evidence,
        )
    except ExportBlockedError as exc:
        return JSONResponse(
            status_code=422,
            content={
                "detail": "正式导出被门禁拦截",
                "code": "EXPORT_BLOCKED",
                "gate_report": exc.gate_report.model_dump(mode="json"),
            },
        )
    except (ValueError, KeyError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/exports/{snapshot_id}/download")
def download_export(
    snapshot_id: str, ws: WorkspaceContext = Depends(get_workspace)
) -> FileResponse:
    db = ws.active_db()
    snapshot = SnapshotRepository(db).get(snapshot_id)
    if snapshot is None:
        raise HTTPException(status_code=404, detail="Export snapshot not found")

    raw_path = snapshot.get("primary_artifact_path")
    if not raw_path:
        raise HTTPException(status_code=404, detail="Export artifact not found")

    exports_root = db.exports_dir.resolve()
    artifact_path = Path(raw_path).resolve()
    if artifact_path == exports_root or not artifact_path.is_relative_to(exports_root):
        raise HTTPException(
            status_code=403, detail="Artifact path escapes exports directory"
        )
    if not artifact_path.is_file():
        raise HTTPException(status_code=404, detail="Export artifact not found")

    media_type = _EXPORT_MEDIA_TYPES.get(artifact_path.suffix.lower())
    if media_type is None:
        guessed, _ = mimetypes.guess_type(artifact_path.name)
        media_type = guessed or "application/octet-stream"

    return FileResponse(
        artifact_path, filename=artifact_path.name, media_type=media_type
    )


@router.get("/resumes/{resume_id}/snapshots/{snapshot_id}/preview")
def preview_frozen_snapshot(
    resume_id: str,
    snapshot_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, Any]:
    """Render an immutable historical snapshot as HTML (never affected by later live edits)."""
    db = ws.active_db()
    snapshot = SnapshotRepository(db).get(snapshot_id)
    if snapshot is None or snapshot["resume_id"] != resume_id:
        raise HTTPException(status_code=404, detail="Snapshot not found")

    frozen_content = CanonicalResumeContent.model_validate_json(snapshot["content_json"])
    template_id = frozen_content.template.template_id or "asu-default"
    try:
        meta = get_template_meta(template_id)
        if meta.family == "latex":
            template_id = "asu-default"
    except KeyError:
        template_id = "asu-default"

    rendered = render_resume_html(
        frozen_content,
        template_id,
        mode="preview",
        asset_base_url="/api/assets/asu",
        media_base_url="/api/media",
        comments_by_node={},
    )
    readonly_css = (
        '<style data-workbench-snapshot-readonly>'
        '[data-node-id]{cursor:default!important}'
        '[data-node-id]:hover{outline:none!important;background-color:transparent!important}'
        '</style>\n</head>'
    )
    readonly_html = rendered.html.replace("</head>", readonly_css, 1)
    pdf_path = snapshot.get("pdf_path")
    has_pdf = bool(pdf_path and Path(str(pdf_path)).is_file())
    return {
        "snapshot": _snapshot_meta(snapshot),
        "html": readonly_html,
        "has_pdf": has_pdf,
        "download_url": f"/api/exports/{snapshot_id}/download" if has_pdf else None,
    }


@router.post("/resumes/{resume_id}/snapshots/{snapshot_id}/export-pdf")
def export_frozen_snapshot_pdf(
    resume_id: str,
    snapshot_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, Any]:
    """Return cached PDF or generate on-demand A4 PDF from an immutable snapshot's frozen content."""
    db = ws.active_db()
    snap_repo = SnapshotRepository(db)
    snapshot = snap_repo.get(snapshot_id)
    if snapshot is None or snapshot["resume_id"] != resume_id:
        raise HTTPException(status_code=404, detail="Snapshot not found")

    existing_pdf = snapshot.get("pdf_path")
    if existing_pdf and Path(str(existing_pdf)).is_file():
        return {
            "snapshot_id": snapshot_id,
            "pdf_path": str(existing_pdf),
            "download_url": f"/api/exports/{snapshot_id}/download",
            "cached": True,
        }

    live_resume = get_resume_or_404(db, resume_id)
    frozen_content = CanonicalResumeContent.model_validate_json(snapshot["content_json"])
    template_id = frozen_content.template.template_id or live_resume.template_id
    template_family = frozen_content.template.family or live_resume.template_family

    frozen_resume = live_resume.model_copy(
        update={
            "template_id": template_id,
            "template_family": template_family,
            "content": frozen_content,
        }
    )
    claims_by_id, paired, _ = load_gate_inputs(db, frozen_resume)
    result = ws.export_runner().export_resume(
        frozen_resume,
        ExportRequest(format="pdf", mode="draft"),
        claims_by_id,
        paired_resume=paired,
        strict_evidence=False,
    )
    snap_repo.update_artifacts(
        snapshot_id,
        export_dir=result.export_dir,
        pdf_path=result.primary_artifact_path,
        artifact_format="pdf",
        primary_artifact_path=result.primary_artifact_path,
    )
    return {
        "snapshot_id": snapshot_id,
        "pdf_path": result.primary_artifact_path,
        "download_url": f"/api/exports/{snapshot_id}/download",
        "cached": False,
    }
