from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import (
    WorkspaceContext,
    get_resume_or_404,
    get_workspace,
    load_gate_inputs,
)
from app.db.repositories.comments import CommentRepository
from app.schemas.comments import (
    CommentCreateRequest,
    CommentUpdateRequest,
    ResumeCommentRecord,
)
from app.services.gate_validator import evaluate_resume_gates

router = APIRouter(prefix="/api/resumes", tags=["comments"])


@router.get("/{resume_id}/comments", response_model=list[ResumeCommentRecord])
def list_comments(
    resume_id: str,
    status: Optional[str] = Query(default=None),
    author_type: Optional[str] = Query(default=None),
    ws: WorkspaceContext = Depends(get_workspace),
) -> list[ResumeCommentRecord]:
    db = ws.active_db()
    get_resume_or_404(db, resume_id)
    return CommentRepository(db).list_by_resume(
        resume_id, status=status, author_type=author_type
    )


@router.post("/{resume_id}/comments", response_model=ResumeCommentRecord, status_code=201)
def create_comment(
    resume_id: str,
    req: CommentCreateRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ResumeCommentRecord:
    db = ws.active_db()
    get_resume_or_404(db, resume_id)
    return CommentRepository(db).create(resume_id, req)


@router.put("/{resume_id}/comments/{comment_id}", response_model=ResumeCommentRecord)
def update_comment(
    resume_id: str,
    comment_id: str,
    req: CommentUpdateRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ResumeCommentRecord:
    db = ws.active_db()
    repo = CommentRepository(db)
    existing = repo.get(comment_id)
    if existing is None or existing.resume_id != resume_id:
        raise HTTPException(status_code=404, detail="Comment not found")
    updated = repo.update(comment_id, req)
    if updated is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    return updated


@router.delete("/{resume_id}/comments/{comment_id}")
def delete_comment(
    resume_id: str,
    comment_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, bool]:
    db = ws.active_db()
    repo = CommentRepository(db)
    existing = repo.get(comment_id)
    if existing is None or existing.resume_id != resume_id:
        raise HTTPException(status_code=404, detail="Comment not found")
    repo.delete(comment_id)
    return {"deleted": True}


@router.post("/{resume_id}/comments/sync-gates", response_model=list[ResumeCommentRecord])
def sync_gate_comments(
    resume_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> list[ResumeCommentRecord]:
    db = ws.active_db()
    resume = get_resume_or_404(db, resume_id)
    claims_by_id, paired, strict_evidence = load_gate_inputs(db, resume)
    report = evaluate_resume_gates(
        resume,
        claims_by_id,
        paired_resume=paired,
        strict_evidence=strict_evidence,
    )
    repo = CommentRepository(db)
    repo.sync_gate_comments(resume_id, report.issues)
    return repo.list_by_resume(resume_id)
