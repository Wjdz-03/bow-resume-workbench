from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from app.api.deps import WorkspaceContext, get_resume_or_404, get_workspace
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.interviews import InterviewSessionRepository
from app.db.repositories.matches import JobMatchRepository
from app.schemas.comments import CommentCreateRequest
from app.schemas.interviews import (
    AiInterviewStartRequest,
    AiInterviewTurnRequest,
    InterviewPushCommentRequest,
    InterviewPushCommentResponse,
    InterviewSessionRecord,
)
from app.services.env_store import load_llm_config
from app.services.interview_graph import (
    delete_checkpoint_thread,
    find_resume_node_for_claim,
    is_checkpoint_paused,
    stream_interview_review,
    stream_interview_start,
    stream_interview_turn,
)

router = APIRouter(prefix="/api/interviews", tags=["interviews"])
ai_router = APIRouter(prefix="/api/ai/interview", tags=["ai"])

_SSE_HEADERS = {
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


@router.get("", response_model=list[InterviewSessionRecord])
async def list_interviews(
    resume_id: Optional[str] = Query(default=None),
    ws: WorkspaceContext = Depends(get_workspace),
) -> list[InterviewSessionRecord]:
    db = ws.active_db()
    sessions = InterviewSessionRepository(db).list_all(resume_id=resume_id)
    hydrated: list[InterviewSessionRecord] = []
    for item in sessions:
        paused = (
            await is_checkpoint_paused(db, item.thread_id)
            if item.status == "active"
            else False
        )
        hydrated.append(item.model_copy(update={"checkpoint_ready": paused}))
    return hydrated


@router.get("/{session_id}", response_model=InterviewSessionRecord)
async def get_interview(
    session_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> InterviewSessionRecord:
    db = ws.active_db()
    found = InterviewSessionRepository(db).get(session_id)
    if found is None:
        raise HTTPException(status_code=404, detail="Interview session not found")
    paused = (
        await is_checkpoint_paused(db, found.thread_id)
        if found.status == "active"
        else False
    )
    return found.model_copy(update={"checkpoint_ready": paused})


@router.delete("/{session_id}")
def delete_interview(
    session_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, bool]:
    db = ws.active_db()
    repo = InterviewSessionRepository(db)
    existing = repo.get(session_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Interview session not found")
    deleted = repo.delete(session_id)
    if deleted:
        delete_checkpoint_thread(db, existing.thread_id)
    return {"deleted": deleted}


@router.post(
    "/{session_id}/push-comment",
    response_model=InterviewPushCommentResponse,
    status_code=201,
)
def push_interview_risk_comment(
    session_id: str,
    req: InterviewPushCommentRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> InterviewPushCommentResponse:
    db = ws.active_db()
    session = InterviewSessionRepository(db).get(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Interview session not found")

    resume = get_resume_or_404(db, session.resume_id)
    claim_id = req.claim_id.strip()
    assessment = session.claim_assessments.get(claim_id)
    if assessment is None:
        raise HTTPException(
            status_code=404,
            detail=f"Claim {claim_id!r} not found in this interview session",
        )

    node_id, quote_text = find_resume_node_for_claim(resume, claim_id)
    severity = "blocker" if assessment.status == "contradictory" else "warning"

    parts: list[str] = [f"[面试复盘 · {session.contract.round}]"]
    if assessment.contradictions:
        parts.append(f"存在矛盾：{'；'.join(assessment.contradictions)}")
    if assessment.missing:
        parts.append(f"缺失证据：{'；'.join(assessment.missing)}")
    if req.note and req.note.strip():
        parts.append(req.note.strip())
    if len(parts) == 1:
        parts.append("模拟追问中该条目掌握尚不充分，建议核对真实事实或降低简历表述强度。")

    suggested_text = (
        "诚实修正路径：补充可核验真实事实 / 补齐底层技术细节 / 降低简历表述强度。"
        if assessment.status in ("contradictory", "unverified")
        else "建议在对应要点补齐基线口径或个人职责边界，避免面试深挖失分。"
    )

    comment = CommentRepository(db).create(
        resume.id,
        CommentCreateRequest(
            node_id=node_id,
            claim_id=None if claim_id.startswith("resume:") else claim_id,
            quote_text=quote_text,
            author_type="user",
            severity=severity,
            body=" ".join(parts),
            suggested_text=suggested_text,
        ),
    )
    return InterviewPushCommentResponse(
        comment=comment,
        resume_id=resume.id,
        node_id=node_id,
    )


@ai_router.post("/start")
async def start_interview_sse(
    req: AiInterviewStartRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> StreamingResponse:
    db = ws.active_db()
    resume = get_resume_or_404(db, req.resume_id)
    claims = ClaimRepository(db).list_all()

    match = None
    effective_match_id = req.match_id or resume.match_id
    if effective_match_id:
        match = JobMatchRepository(db).get(effective_match_id)
        if req.match_id and match is None:
            raise HTTPException(status_code=404, detail="Job match not found")

    source_session = None
    if req.source_session_id:
        source_session = InterviewSessionRepository(db).get(req.source_session_id)
        if source_session is None:
            raise HTTPException(
                status_code=404, detail="Source interview session not found"
            )

    llm_cfg = load_llm_config(ws.config)
    generator = stream_interview_start(
        db=db,
        llm_config=llm_cfg,
        req=req,
        resume=resume,
        claims=claims,
        match=match,
        source_session=source_session,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


@ai_router.post("/{session_id}/turn")
async def submit_interview_turn_sse(
    session_id: str,
    req: AiInterviewTurnRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> StreamingResponse:
    db = ws.active_db()
    session = InterviewSessionRepository(db).get(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Interview session not found")
    resume = get_resume_or_404(db, session.resume_id)

    llm_cfg = load_llm_config(ws.config)
    generator = stream_interview_turn(
        db=db,
        llm_config=llm_cfg,
        session=session,
        resume=resume,
        action=req.action,
        answer=req.answer,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


@ai_router.post("/{session_id}/review")
async def generate_interview_review_sse(
    session_id: str,
    ws: WorkspaceContext = Depends(get_workspace),
) -> StreamingResponse:
    db = ws.active_db()
    session = InterviewSessionRepository(db).get(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Interview session not found")
    resume = get_resume_or_404(db, session.resume_id)

    llm_cfg = load_llm_config(ws.config)
    generator = stream_interview_review(
        db=db,
        llm_config=llm_cfg,
        session=session,
        resume=resume,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )
