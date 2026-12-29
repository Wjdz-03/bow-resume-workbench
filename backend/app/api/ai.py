from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, StrictBool, StrictStr

from app.api.deps import WorkspaceContext, get_resume_or_404, get_workspace
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.matches import JobMatchRepository
from app.db.repositories.resumes import ResumeRepository
from app.schemas.matches import AiJobMatchRequest
from app.schemas.resume_import import (
    ResumeImportCommitRequest,
    ResumeImportCommitResponse,
)
from app.services.ai_polish import extract_node_context, stream_polish_comment
from app.services.job_match_ai import stream_job_match_analysis
from app.services.resume_importer import (
    commit_resume_import,
    stream_resume_import_parse,
)
from app.services.resume_text_extractor import (
    MAX_RESUME_UPLOAD_BYTES,
    ResumeExtractError,
    extract_resume_text,
)
from app.services.env_store import (
    LlmRuntimeConfig,
    load_llm_config,
    mask_api_key,
    save_llm_config,
)
from app.services.llm_client import (
    LlmClientError,
    LlmTestResult,
    fetch_models_with_base_url,
    normalize_base_url,
    test_connection,
)

router = APIRouter(prefix="/api/ai", tags=["ai"])


class AiConfigResponse(BaseModel):
    base_url: str
    model: str
    has_api_key: bool
    api_key_masked: str
    redact_pii: bool
    configured: bool
    env_file: str


class AiConfigUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_url: Optional[StrictStr] = None
    api_key: Optional[StrictStr] = None
    clear_api_key: Optional[StrictBool] = None
    model: Optional[StrictStr] = None
    redact_pii: Optional[StrictBool] = None


class AiProbeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_url: Optional[StrictStr] = None
    api_key: Optional[StrictStr] = None
    clear_api_key: Optional[StrictBool] = None
    model: Optional[StrictStr] = None


class AiModelsResponse(BaseModel):
    base_url: str
    models: list[str]


class AiPolishRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resume_id: StrictStr
    node_id: StrictStr
    comment_id: Optional[StrictStr] = None
    instruction: Optional[StrictStr] = None
    current_label: Optional[StrictStr] = None
    current_text: Optional[StrictStr] = None
    claim_id: Optional[StrictStr] = None


def _to_config_response(cfg: LlmRuntimeConfig, ws: WorkspaceContext) -> AiConfigResponse:
    return AiConfigResponse(
        base_url=cfg.base_url,
        model=cfg.model,
        has_api_key=bool(cfg.api_key),
        api_key_masked=mask_api_key(cfg.api_key),
        redact_pii=cfg.redact_pii,
        configured=bool(cfg.base_url.strip() and cfg.model.strip()),
        env_file=str(ws.config.env_file),
    )


def _merge_probe_config(
    base_cfg: LlmRuntimeConfig, req: AiProbeRequest
) -> LlmRuntimeConfig:
    next_url = base_cfg.base_url
    if req.base_url is not None:
        try:
            next_url = normalize_base_url(req.base_url)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    next_key = base_cfg.api_key
    if req.clear_api_key:
        next_key = ""
    elif req.api_key is not None and req.api_key.strip():
        next_key = req.api_key.strip()

    next_model = base_cfg.model
    if req.model is not None:
        next_model = req.model.strip()

    return base_cfg.model_copy(
        update={
            "base_url": next_url,
            "api_key": next_key,
            "model": next_model,
        }
    )


@router.get("/config", response_model=AiConfigResponse)
def get_ai_config(ws: WorkspaceContext = Depends(get_workspace)) -> AiConfigResponse:
    cfg = load_llm_config(ws.config)
    return _to_config_response(cfg, ws)


@router.put("/config", response_model=AiConfigResponse)
def update_ai_config(
    req: AiConfigUpdateRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> AiConfigResponse:
    normalized_url: Optional[str] = None
    if req.base_url is not None:
        try:
            normalized_url = normalize_base_url(req.base_url)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    try:
        updated = save_llm_config(
            ws.config,
            base_url=normalized_url,
            api_key=req.api_key,
            clear_api_key=bool(req.clear_api_key),
            model=req.model,
            redact_pii=req.redact_pii,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return _to_config_response(updated, ws)


@router.post("/models", response_model=AiModelsResponse)
async def list_ai_models(
    req: AiProbeRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> AiModelsResponse:
    effective = _merge_probe_config(load_llm_config(ws.config), req)
    try:
        resolved_base_url, models = await fetch_models_with_base_url(effective)
    except LlmClientError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    return AiModelsResponse(base_url=resolved_base_url, models=models)


@router.post("/test", response_model=LlmTestResult)
async def test_ai_connection(
    req: AiProbeRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> LlmTestResult:
    effective = _merge_probe_config(load_llm_config(ws.config), req)
    return await test_connection(effective)


@router.post("/polish-comment")
async def polish_comment_sse(
    req: AiPolishRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> StreamingResponse:
    db = ws.active_db()
    resume = get_resume_or_404(db, req.resume_id)

    comment = None
    if req.comment_id:
        found = CommentRepository(db).get(req.comment_id)
        if found is None or found.resume_id != resume.id:
            raise HTTPException(status_code=404, detail="Comment not found")
        comment = found

    node_preview = extract_node_context(resume.content, req.node_id)
    effective_claim_id = (
        req.claim_id
        or (comment.claim_id if comment else None)
        or (node_preview.claim_id if node_preview else None)
    )
    claim = ClaimRepository(db).get(effective_claim_id) if effective_claim_id else None

    llm_cfg = load_llm_config(ws.config)
    generator = stream_polish_comment(
        llm_config=llm_cfg,
        resume=resume,
        node_id=req.node_id,
        claim=claim,
        comment=comment,
        instruction=req.instruction or "",
        override_label=req.current_label,
        override_text=req.current_text,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/job-match")
async def analyze_job_match_sse(
    req: AiJobMatchRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> StreamingResponse:
    db = ws.active_db()
    claims = ClaimRepository(db).list_all()
    source_resume = (
        ResumeRepository(db).get(req.source_resume_id)
        if req.source_resume_id
        else None
    )
    if req.source_resume_id and source_resume is None:
        raise HTTPException(status_code=404, detail="Source resume not found")

    llm_cfg = load_llm_config(ws.config)
    generator = stream_job_match_analysis(
        llm_config=llm_cfg,
        repo=JobMatchRepository(db),
        claims=claims,
        source_resume=source_resume,
        match_id=req.match_id,
        company=req.company,
        role=req.role,
        jd_text=req.jd_text,
        captured_at=req.captured_at,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/resume-import/parse", response_model=None)
async def parse_resume_import_sse(
    file: Optional[UploadFile] = File(default=None),
    pasted_text: Optional[str] = Form(default=None),
    ws: WorkspaceContext = Depends(get_workspace),
):
    llm_cfg = load_llm_config(ws.config)
    if not llm_cfg.base_url.strip() or not llm_cfg.model.strip():
        return JSONResponse(
            status_code=400,
            content={
                "code": "LLM_NOT_CONFIGURED",
                "detail": "请先前往「设置」页配置大模型 API（Base URL 与模型）后再使用 AI 简历导入。",
            },
        )

    raw_bytes: Optional[bytes] = None
    filename: Optional[str] = None
    if file is not None:
        filename = file.filename
        raw_bytes = await file.read(MAX_RESUME_UPLOAD_BYTES + 1)

    try:
        extracted = extract_resume_text(
            filename=filename,
            raw_bytes=raw_bytes,
            pasted_text=pasted_text,
        )
    except ResumeExtractError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={"code": exc.code, "detail": exc.message},
        )

    existing_claims = ClaimRepository(ws.active_db()).list_all()
    generator = stream_resume_import_parse(
        llm_config=llm_cfg,
        extracted=extracted,
        existing_claims=existing_claims,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/resume-import/commit",
    response_model=ResumeImportCommitResponse,
    status_code=201,
)
def commit_resume_import_endpoint(
    req: ResumeImportCommitRequest,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ResumeImportCommitResponse:
    return commit_resume_import(db=ws.active_db(), req=req)
