from __future__ import annotations

from datetime import date
from pathlib import Path
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import (
    WorkspaceContext,
    get_workspace,
    serialize_content_and_hash,
)
from app.db.repositories.applications import ApplicationRepository
from app.db.repositories.matches import JobMatchRepository
from app.db.repositories.resumes import ResumeRepository
from app.db.repositories.snapshots import SnapshotRepository
from app.schemas.applications import (
    ApplicationCreateRequest,
    ApplicationListResponse,
    ApplicationRecord,
    ApplicationUpdateRequest,
    OfferCompareRequest,
    OfferCompareResponse,
    OfferDetails,
)
from app.services.offer_comparator import compare_offers

router = APIRouter(prefix="/api/applications", tags=["applications"])


def _freeze_application_snapshot(
    ws: WorkspaceContext,
    *,
    resume_id: str,
    company: str,
    role: str,
) -> str:
    db = ws.active_db()
    resume = ResumeRepository(db).get(resume_id)
    if resume is None:
        raise HTTPException(status_code=404, detail=f"Resume not found: {resume_id}")

    canonical_json, content_hash = serialize_content_and_hash(
        resume.content, resume.template_id, resume.audience
    )
    snap_repo = SnapshotRepository(db)

    # Reuse cached PDF export if an identical content_hash PDF already exists on disk.
    existing_pdf = snap_repo.find_by_content_hash(
        resume.id, content_hash, format_filter="pdf"
    )
    pdf_path: Optional[str] = None
    export_dir: Optional[str] = None
    artifact_format: Optional[str] = None
    primary_artifact_path: Optional[str] = None
    if existing_pdf and existing_pdf.get("pdf_path"):
        candidate = Path(str(existing_pdf["pdf_path"]))
        if candidate.is_file():
            pdf_path = str(candidate)
            export_dir = existing_pdf.get("export_dir")
            artifact_format = "pdf"
            primary_artifact_path = str(candidate)

    snap = snap_repo.create(
        resume_id=resume.id,
        trigger_type="application",
        label=f"投递冻结：{company} · {role}",
        content_json=canonical_json,
        content_hash=content_hash,
        export_dir=export_dir,
        pdf_path=pdf_path,
        artifact_format=artifact_format,
        primary_artifact_path=primary_artifact_path,
    )
    return str(snap["id"])


@router.get("", response_model=ApplicationListResponse)
def list_applications(
    status: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    ws: WorkspaceContext = Depends(get_workspace),
) -> ApplicationListResponse:
    repo = ApplicationRepository(ws.active_db())
    items = repo.list_all(status=status, q=q)
    counts = repo.funnel_counts()
    return ApplicationListResponse(
        items=items,
        funnel_counts=counts,
        total=sum(counts.values()),
    )


@router.post("", response_model=ApplicationRecord, status_code=201)
def create_application(
    req: ApplicationCreateRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ApplicationRecord:
    db = ws.active_db()
    company = req.company.strip()
    role = req.role.strip()
    if not company or not role:
        raise HTTPException(status_code=422, detail="公司名称和投递岗位不能为空")

    if req.match_id:
        if JobMatchRepository(db).get(req.match_id) is None:
            raise HTTPException(status_code=404, detail="Job match not found")

    snapshot_id: Optional[str] = None
    if req.resume_id:
        snapshot_id = _freeze_application_snapshot(
            ws, resume_id=req.resume_id, company=company, role=role
        )

    record = ApplicationRecord(
        id=f"app-{uuid4().hex[:10]}",
        company=company,
        role=role,
        applied_date=(req.applied_date or "").strip() or date.today().isoformat(),
        status=req.status,
        resume_id=req.resume_id or None,
        snapshot_id=snapshot_id,
        match_id=req.match_id or None,
        evidence_note=req.evidence_note.strip(),
        next_step=req.next_step.strip(),
        offer_details=req.offer_details or OfferDetails(),
    )
    return ApplicationRepository(db).create(record)


@router.post("/compare-offers", response_model=OfferCompareResponse)
def compare_offers_endpoint(
    req: OfferCompareRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> OfferCompareResponse:
    repo = ApplicationRepository(ws.active_db())
    unique_ids: list[str] = []
    for aid in req.application_ids:
        if aid not in unique_ids:
            unique_ids.append(aid)
    if len(unique_ids) < 2:
        raise HTTPException(
            status_code=422, detail="请至少选择 2 个不同的 Offer 进行对比决策"
        )

    records: list[ApplicationRecord] = []
    for aid in unique_ids:
        found = repo.get(aid)
        if found is None:
            raise HTTPException(status_code=404, detail=f"Application not found: {aid}")
        records.append(found)

    return compare_offers(records, req.weights)


@router.get("/{application_id}", response_model=ApplicationRecord)
def get_application(
    application_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ApplicationRecord:
    found = ApplicationRepository(ws.active_db()).get(application_id)
    if found is None:
        raise HTTPException(status_code=404, detail="Application not found")
    return found


@router.put("/{application_id}", response_model=ApplicationRecord)
def update_application(
    application_id: str,
    req: ApplicationUpdateRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ApplicationRecord:
    db = ws.active_db()
    repo = ApplicationRepository(db)
    existing = repo.get(application_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Application not found")

    updates: dict = {}
    for field in (
        "company",
        "role",
        "applied_date",
        "status",
        "resume_id",
        "match_id",
        "evidence_note",
        "next_step",
        "offer_details",
    ):
        if field in req.model_fields_set:
            val = getattr(req, field)
            if field in ("company", "role", "status", "offer_details") and val is None:
                raise HTTPException(
                    status_code=422, detail=f"Field {field!r} cannot be null"
                )
            if isinstance(val, str) and field in ("company", "role", "evidence_note", "next_step"):
                val = val.strip()
            updates[field] = val

    next_company = updates.get("company", existing.company)
    next_role = updates.get("role", existing.role)
    next_resume_id = updates.get("resume_id", existing.resume_id)

    if "match_id" in updates and updates["match_id"]:
        if JobMatchRepository(db).get(updates["match_id"]) is None:
            raise HTTPException(status_code=404, detail="Job match not found")

    # Auto-freeze immutable snapshot when newly binding or switching resume_id (or explicitly requested)
    if next_resume_id and (
        req.refreeze_snapshot
        or (next_resume_id != existing.resume_id)
        or (existing.snapshot_id is None)
    ):
        updates["snapshot_id"] = _freeze_application_snapshot(
            ws, resume_id=next_resume_id, company=next_company, role=next_role
        )
    elif "resume_id" in updates and not next_resume_id:
        updates["snapshot_id"] = None

    return repo.update(existing.model_copy(update=updates))


@router.delete("/{application_id}")
def delete_application(
    application_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, bool]:
    deleted = ApplicationRepository(ws.active_db()).delete(application_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Application not found")
    return {"deleted": True}
