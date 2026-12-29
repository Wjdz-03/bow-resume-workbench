from __future__ import annotations

from typing import Literal, Optional
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr

MatchVerdict = Literal[
    "建议投递",
    "补充材料后投递",
    "谨慎投递",
    "暂不建议投递",
    "待评估",
]
HardRequirementStatus = Literal["已满足", "未满足", "待确认"]
MatrixMatchStatus = Literal[
    "已匹配",
    "表达缺口",
    "证据不足",
    "真实缺口",
    "待确认",
]
RequirementImportance = Literal["核心必备", "重要加分", "一般参考"]
DeriveEdition = Literal["general", "hr", "tech", "dual"]


def _short_id(prefix: str) -> str:
    return f"{prefix}-{uuid4().hex[:8]}"


class HardRequirementItem(BaseModel):
    id: str = Field(default_factory=lambda: _short_id("hr"))
    requirement: str = ""
    status: HardRequirementStatus = "待确认"
    evidence: str = "未提供"
    note: str = ""


class MatchMatrixItem(BaseModel):
    id: str = Field(default_factory=lambda: _short_id("mx"))
    requirement: str = ""
    importance: RequirementImportance = "核心必备"
    status: MatrixMatchStatus = "待确认"
    claim_ids: list[str] = Field(default_factory=list)
    evidence: str = "未提供"
    risk_or_next_step: str = ""


class JobMatchRecord(BaseModel):
    id: str = Field(default_factory=lambda: f"match-{uuid4().hex[:10]}")
    company: str = ""
    role: str = ""
    jd_text: str = ""
    captured_at: Optional[str] = None
    verdict: MatchVerdict = "待评估"
    hard_requirements: list[HardRequirementItem] = Field(default_factory=list)
    matrix: list[MatchMatrixItem] = Field(default_factory=list)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class JobMatchCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company: StrictStr = ""
    role: StrictStr = ""
    jd_text: StrictStr = ""
    captured_at: Optional[StrictStr] = None
    verdict: MatchVerdict = "待评估"
    hard_requirements: list[HardRequirementItem] = Field(default_factory=list)
    matrix: list[MatchMatrixItem] = Field(default_factory=list)


class JobMatchUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company: Optional[StrictStr] = None
    role: Optional[StrictStr] = None
    jd_text: Optional[StrictStr] = None
    captured_at: Optional[StrictStr] = None
    verdict: Optional[MatchVerdict] = None
    hard_requirements: Optional[list[HardRequirementItem]] = None
    matrix: Optional[list[MatchMatrixItem]] = None


class DeriveResumeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_resume_id: StrictStr
    edition: DeriveEdition = "dual"
    title_prefix: Optional[StrictStr] = None
    attach_gap_comments: StrictBool = True


class AiJobMatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    match_id: Optional[StrictStr] = None
    company: StrictStr = ""
    role: StrictStr = ""
    jd_text: StrictStr
    captured_at: Optional[StrictStr] = None
    source_resume_id: Optional[StrictStr] = None
