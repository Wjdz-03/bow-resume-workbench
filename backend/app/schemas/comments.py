from typing import Optional

from pydantic import BaseModel, Field

from app.schemas.common import (
    CommentAuthorType,
    CommentSeverity,
    CommentStatus,
    ExportFormat,
    ExportMode,
)


class ResumeCommentRecord(BaseModel):
    id: str
    resume_id: str
    node_id: str
    claim_id: Optional[str] = None
    quote_text: str = ""
    author_type: CommentAuthorType
    severity: CommentSeverity
    body: str
    suggested_text: Optional[str] = None
    status: CommentStatus = "open"
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class CommentCreateRequest(BaseModel):
    node_id: str
    claim_id: Optional[str] = None
    quote_text: str = ""
    author_type: CommentAuthorType = "user"
    severity: CommentSeverity = "info"
    body: str
    suggested_text: Optional[str] = None


class CommentUpdateRequest(BaseModel):
    body: Optional[str] = None
    severity: Optional[CommentSeverity] = None
    suggested_text: Optional[str] = None
    status: Optional[CommentStatus] = None


class GateIssue(BaseModel):
    code: str
    severity: CommentSeverity
    node_id: str = ""
    claim_id: Optional[str] = None
    message: str


class GateReport(BaseModel):
    can_export_final: bool
    blocker_count: int = 0
    warning_count: int = 0
    issues: list[GateIssue] = Field(default_factory=list)


class ExportRequest(BaseModel):
    format: ExportFormat
    mode: ExportMode = "final"
    latex_template_id: str = "latex-asu"


class ExportResult(BaseModel):
    snapshot_id: str
    format: ExportFormat
    mode: ExportMode
    filename: str
    export_dir: str
    html_path: Optional[str] = None
    pdf_path: Optional[str] = None
    latex_path: Optional[str] = None
    download_url: str
    gate_report: GateReport
