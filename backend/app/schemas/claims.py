from typing import Any, Optional

from pydantic import BaseModel, Field

from app.schemas.common import ResponsibilityLevel, VerificationStatus


class ClaimSource(BaseModel):
    type: str
    location: str
    public: bool = False
    note: Optional[str] = None


class InterviewDetails(BaseModel):
    decisions: list[str] = Field(default_factory=list)
    difficulties: list[str] = Field(default_factory=list)
    verification: list[str] = Field(default_factory=list)
    result: Optional[str] = None


class ClaimRecord(BaseModel):
    id: str
    category: str = ""
    tags: list[str] = Field(default_factory=list)
    source_fact: str
    candidate_wording: str
    sources: list[ClaimSource] = Field(default_factory=list)
    responsibility_level: ResponsibilityLevel
    verification_status: VerificationStatus
    allowed_uses: list[str] = Field(default_factory=list)
    interview_details: InterviewDetails = Field(default_factory=InterviewDetails)
    boundary: str = ""
    risk_notes: list[str] = Field(default_factory=list)
    last_verified: Optional[str] = None
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class ClaimLedgerDocument(BaseModel):
    schema_version: int = 1
    profile: dict[str, Any] = Field(default_factory=dict)
    claims: list[ClaimRecord] = Field(default_factory=list)
