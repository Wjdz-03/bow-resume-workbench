from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr

ApplicationStatus = Literal[
    "已投递",
    "筛选中",
    "测评中",
    "面试",
    "Offer",
    "拒绝/已结束",
    "待确认",
]

APPLICATION_STATUS_ORDER: tuple[ApplicationStatus, ...] = (
    "已投递",
    "筛选中",
    "测评中",
    "面试",
    "Offer",
    "拒绝/已结束",
    "待确认",
)

OfferDimensionKey = Literal[
    "compensation",
    "growth",
    "team",
    "stability",
    "personal_cost",
]

OFFER_DIMENSION_LABELS: dict[OfferDimensionKey, str] = {
    "compensation": "薪资结构",
    "growth": "成长空间",
    "team": "业务与团队",
    "stability": "稳定性与风险",
    "personal_cost": "个人成本",
}

OFFER_DIMENSION_KEYS: tuple[OfferDimensionKey, ...] = (
    "compensation",
    "growth",
    "team",
    "stability",
    "personal_cost",
)


class OfferDimensionEntry(BaseModel):
    fact: str = ""
    score: Optional[int] = Field(default=None, ge=1, le=5)
    evidence: str = ""
    pending_question: str = ""


class OfferDetails(BaseModel):
    city: str = ""
    deadline: str = ""
    compensation_summary: str = ""
    probation_note: str = ""
    benefits_note: str = ""
    uncertainties: list[str] = Field(default_factory=list)
    negotiation_points: list[str] = Field(default_factory=list)
    decision_conclusion: str = ""
    dimensions: dict[OfferDimensionKey, OfferDimensionEntry] = Field(
        default_factory=dict
    )


class ApplicationRecord(BaseModel):
    id: str
    company: str
    role: str
    applied_date: Optional[str] = None
    status: ApplicationStatus = "已投递"
    resume_id: Optional[str] = None
    snapshot_id: Optional[str] = None
    match_id: Optional[str] = None
    evidence_note: str = ""
    next_step: str = ""
    offer_details: OfferDetails = Field(default_factory=OfferDetails)
    created_at: str = ""
    updated_at: str = ""


class ApplicationListResponse(BaseModel):
    items: list[ApplicationRecord] = Field(default_factory=list)
    funnel_counts: dict[str, int] = Field(default_factory=dict)
    total: int = 0


class ApplicationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company: StrictStr = Field(..., min_length=1)
    role: StrictStr = Field(..., min_length=1)
    applied_date: Optional[StrictStr] = None
    status: ApplicationStatus = "已投递"
    resume_id: Optional[StrictStr] = None
    match_id: Optional[StrictStr] = None
    evidence_note: StrictStr = ""
    next_step: StrictStr = ""
    offer_details: Optional[OfferDetails] = None


class ApplicationUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company: Optional[StrictStr] = None
    role: Optional[StrictStr] = None
    applied_date: Optional[StrictStr] = None
    status: Optional[ApplicationStatus] = None
    resume_id: Optional[StrictStr] = None
    match_id: Optional[StrictStr] = None
    evidence_note: Optional[StrictStr] = None
    next_step: Optional[StrictStr] = None
    offer_details: Optional[OfferDetails] = None
    refreeze_snapshot: Optional[StrictBool] = None


class OfferCompareRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    application_ids: list[StrictStr] = Field(..., min_length=2)
    weights: dict[OfferDimensionKey, float] = Field(
        default_factory=lambda: {
            "compensation": 25.0,
            "growth": 25.0,
            "team": 20.0,
            "stability": 15.0,
            "personal_cost": 15.0,
        }
    )


class OfferDimensionBreakdown(BaseModel):
    dimension: OfferDimensionKey
    label: str
    weight_pct: float
    fact: str = ""
    score: Optional[int] = None
    evidence: str = ""
    pending_question: str = ""
    warning: str = ""


class OfferCompareEntry(BaseModel):
    application_id: str
    company: str
    role: str
    city: str = ""
    deadline: str = ""
    compensation_summary: str = ""
    weighted_score: Optional[float] = None
    covered_dimensions: list[OfferDimensionKey] = Field(default_factory=list)
    missing_dimensions: list[OfferDimensionKey] = Field(default_factory=list)
    covered_weight_pct: float = 0.0
    breakdown: list[OfferDimensionBreakdown] = Field(default_factory=list)
    uncertainties: list[str] = Field(default_factory=list)
    negotiation_points: list[str] = Field(default_factory=list)


class PendingConfirmationItem(BaseModel):
    application_id: str
    company: str
    dimension: OfferDimensionKey
    dimension_label: str
    weight_pct: float
    question: str
    impact_note: str


class OfferTradeoffItem(BaseModel):
    chosen_id: str
    chosen_label: str
    kept_advantages: list[str] = Field(default_factory=list)
    given_up: list[str] = Field(default_factory=list)


class OfferCompareResponse(BaseModel):
    scale_note: str
    normalized_weights: dict[OfferDimensionKey, float]
    weight_note: str = ""
    ranking_status: Literal["ranked", "insufficient_or_close"]
    ranking_summary: str
    offers: list[OfferCompareEntry] = Field(default_factory=list)
    pending_confirmations: list[PendingConfirmationItem] = Field(default_factory=list)
    tradeoffs: list[OfferTradeoffItem] = Field(default_factory=list)
