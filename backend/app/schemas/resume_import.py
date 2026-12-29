from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

from app.schemas.claims import ClaimRecord
from app.schemas.common import ResponsibilityLevel, VerificationStatus
from app.schemas.resume import CanonicalResumeContent, ProfileInfo, ResumeRecord

DuplicateAction = Literal["create", "skip", "overwrite"]
ImportCommitMode = Literal["ledger_only", "ledger_and_resume"]


class ImportedClaimDraft(BaseModel):
    temp_id: str
    selected: bool = True
    category: str = "项目"
    tags: list[str] = Field(default_factory=list)
    source_fact: str
    candidate_wording: str
    responsibility_level: ResponsibilityLevel = "负责模块"
    verification_status: VerificationStatus = "待确认"
    allowed_uses: list[str] = Field(default_factory=lambda: ["简历", "面试"])
    boundary: str = ""
    risk_notes: list[str] = Field(default_factory=list)
    drifted_metrics: list[str] = Field(default_factory=list)
    duplicate_of_claim_id: Optional[str] = None
    duplicate_of_status: Optional[VerificationStatus] = None
    duplicate_similarity: float = 0.0
    duplicate_action: DuplicateAction = "create"


class ResumeImportPreview(BaseModel):
    source_format: str
    source_label: str
    char_count: int
    page_count: Optional[int] = None
    truncated: bool = False
    model: str = ""
    redacted_pii: bool = False
    retries_used: int = 0
    warnings: list[str] = Field(default_factory=list)
    suggested_title: str = "导入主简历"
    suggested_target_role: str = ""
    profile: ProfileInfo = Field(default_factory=ProfileInfo)
    claims: list[ImportedClaimDraft] = Field(default_factory=list)
    resume_draft: CanonicalResumeContent = Field(default_factory=CanonicalResumeContent)


class ImportedClaimCommitItem(BaseModel):
    temp_id: str
    selected: bool = True
    category: str = "项目"
    tags: list[str] = Field(default_factory=list)
    source_fact: str
    candidate_wording: str
    responsibility_level: ResponsibilityLevel = "负责模块"
    verification_status: VerificationStatus = "待确认"
    allowed_uses: list[str] = Field(default_factory=lambda: ["简历", "面试"])
    boundary: str = ""
    risk_notes: list[str] = Field(default_factory=list)
    duplicate_of_claim_id: Optional[str] = None
    duplicate_action: DuplicateAction = "create"


class ResumeImportCommitRequest(BaseModel):
    mode: ImportCommitMode = "ledger_only"
    source_label: str = "简历导入"
    claims: list[ImportedClaimCommitItem] = Field(default_factory=list)
    resume_title: str = "导入主简历"
    target_role: str = ""
    template_id: str = "asu-default"
    resume_draft: Optional[CanonicalResumeContent] = None


class ResumeImportCommitResponse(BaseModel):
    mode: ImportCommitMode
    created_claims_count: int = 0
    updated_claims_count: int = 0
    skipped_claims_count: int = 0
    claims: list[ClaimRecord] = Field(default_factory=list)
    resume: Optional[ResumeRecord] = None
    bound_nodes_count: int = 0
