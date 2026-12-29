from __future__ import annotations

from datetime import date
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import WorkspaceContext, get_workspace
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.matches import JobMatchRepository
from app.db.repositories.resumes import ResumeRepository
from app.schemas.matches import (
    DeriveResumeRequest,
    JobMatchCreateRequest,
    JobMatchRecord,
    JobMatchUpdateRequest,
)
from app.services.resume_deriver import (
    DeriveResumeResult,
    derive_resumes_from_match,
)

router = APIRouter(prefix="/api/matches", tags=["matches"])


@router.get("", response_model=list[JobMatchRecord])
def list_matches(ws: WorkspaceContext = Depends(get_workspace)) -> list[JobMatchRecord]:
    return JobMatchRepository(ws.active_db()).list_all()


@router.post("", response_model=JobMatchRecord, status_code=201)
def create_match(
    req: JobMatchCreateRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> JobMatchRecord:
    record = JobMatchRecord(
        id=f"match-{uuid4().hex[:10]}",
        company=req.company.strip(),
        role=req.role.strip(),
        jd_text=req.jd_text,
        captured_at=(req.captured_at or "").strip() or date.today().isoformat(),
        verdict=req.verdict,
        hard_requirements=req.hard_requirements,
        matrix=req.matrix,
    )
    return JobMatchRepository(ws.active_db()).create(record)


@router.get("/{match_id}", response_model=JobMatchRecord)
def get_match(
    match_id: str, ws: WorkspaceContext = Depends(get_workspace)
) -> JobMatchRecord:
    found = JobMatchRepository(ws.active_db()).get(match_id)
    if found is None:
        raise HTTPException(status_code=404, detail="Job match not found")
    return found


@router.put("/{match_id}", response_model=JobMatchRecord)
def update_match(
    match_id: str,
    req: JobMatchUpdateRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> JobMatchRecord:
    repo = JobMatchRepository(ws.active_db())
    existing = repo.get(match_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Job match not found")

    updates = {}
    for field in (
        "company",
        "role",
        "jd_text",
        "captured_at",
        "verdict",
        "hard_requirements",
        "matrix",
    ):
        if field in req.model_fields_set:
            val = getattr(req, field)
            if val is None and field != "captured_at":
                raise HTTPException(
                    status_code=422, detail=f"Field {field!r} cannot be null"
                )
            updates[field] = val.strip() if isinstance(val, str) and field in ("company", "role") else val

    return repo.update(existing.model_copy(update=updates))


@router.delete("/{match_id}")
def delete_match(
    match_id: str, ws: WorkspaceContext = Depends(get_workspace)
) -> dict[str, bool]:
    deleted = JobMatchRepository(ws.active_db()).delete(match_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Job match not found")
    return {"deleted": True}


@router.post("/{match_id}/derive-resume", response_model=DeriveResumeResult, status_code=201)
def derive_resume_endpoint(
    match_id: str,
    req: DeriveResumeRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> DeriveResumeResult:
    db = ws.active_db()
    match = JobMatchRepository(db).get(match_id)
    if match is None:
        raise HTTPException(status_code=404, detail="Job match not found")
    try:
        return derive_resumes_from_match(
            match=match,
            req=req,
            resumes_repo=ResumeRepository(db),
            claims_repo=ClaimRepository(db),
            comments_repo=CommentRepository(db),
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
