from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr

from app.schemas.comments import ResumeCommentRecord

InterviewMode = Literal["predict", "grill", "retry"]
InterviewSessionStatus = Literal["active", "completed"]
FeedbackPolicy = Literal["deferred", "immediate"]
HintPolicy = Literal["on_request", "none"]
ClaimType = Literal["Ownership", "Metric", "Technical", "Architecture", "Result"]
ClaimAssessmentStatus = Literal[
    "verified",
    "partial",
    "unverified",
    "contradictory",
    "not_covered",
]
JdCapabilityStatus = Literal["有证据", "部分证据", "无证据", "待确认"]
PredictedPriority = Literal["high", "supplement", "pressure"]
TurnNextAction = Literal[
    "followup_deep",
    "followup_clarify",
    "downgrade",
    "next_claim",
    "review",
]
ResumeActionAdvice = Literal["保留", "补事实", "补知识", "降低表述强度", "暂缓使用"]


class QuestionScoringContract(BaseModel):
    intent: str = ""
    required_evidence: list[str] = Field(default_factory=list)
    followup_triggers: list[str] = Field(default_factory=list)
    stop_condition: str = ""


class ActiveInterviewQuestion(BaseModel):
    question_id: str
    claim_id: str
    claim_type: ClaimType = "Technical"
    angle: str = ""
    question: str
    is_followup: bool = False
    is_retry_variant: bool = False
    scoring_contract: QuestionScoringContract = Field(
        default_factory=QuestionScoringContract
    )
    hints_given: list[str] = Field(default_factory=list)


class JdCapabilityItem(BaseModel):
    capability: str
    resume_evidence: str = "未提供"
    status: JdCapabilityStatus = "待确认"
    interview_action: str = ""


class PredictedQuestion(BaseModel):
    id: str
    claim_id: str
    claim_type: ClaimType = "Technical"
    priority: PredictedPriority = "high"
    question: str
    source: str = ""
    intent: str = ""
    must_cover: list[str] = Field(default_factory=list)
    followup: str = ""


class InterviewTurn(BaseModel):
    turn_index: int
    question_id: str
    claim_id: str
    claim_type: ClaimType = "Technical"
    angle: str = ""
    question: str
    answer: str
    hints_used: list[str] = Field(default_factory=list)
    assessment_status: ClaimAssessmentStatus = "partial"
    evidence_found: list[str] = Field(default_factory=list)
    missing: list[str] = Field(default_factory=list)
    contradictions: list[str] = Field(default_factory=list)
    next_action: TurnNextAction = "next_claim"
    feedback: str = ""
    retry_delta: str = ""
    created_at: str = ""


class ClaimAssessment(BaseModel):
    claim_id: str
    claim_type: ClaimType = "Technical"
    source_label: str = ""
    node_id: Optional[str] = None
    status: ClaimAssessmentStatus = "not_covered"
    evidence_found: list[str] = Field(default_factory=list)
    missing: list[str] = Field(default_factory=list)
    contradictions: list[str] = Field(default_factory=list)
    followup_depth: int = 0
    consecutive_no_new_evidence: int = 0
    last_question_id: Optional[str] = None
    previous_status: Optional[ClaimAssessmentStatus] = None
    retry_delta: str = ""


class ReviewClaimItem(BaseModel):
    claim_id: str
    source_label: str = ""
    status: ClaimAssessmentStatus
    evidence_summary: str = ""
    missing: list[str] = Field(default_factory=list)
    contradictions: list[str] = Field(default_factory=list)
    action_advice: ResumeActionAdvice = "补事实"
    next_step: str = ""


class RetryQueueItem(BaseModel):
    claim_id: str
    source_label: str = ""
    reason: str = ""
    recommended_angle: str = "变体"


class InterviewReviewReport(BaseModel):
    scope_summary: str = ""
    covered_claim_ids: list[str] = Field(default_factory=list)
    uncovered_claim_ids: list[str] = Field(default_factory=list)
    verified_items: list[ReviewClaimItem] = Field(default_factory=list)
    partial_items: list[ReviewClaimItem] = Field(default_factory=list)
    risk_items: list[ReviewClaimItem] = Field(default_factory=list)
    next_layer_traps: list[str] = Field(default_factory=list)
    priority_actions: list[str] = Field(default_factory=list)
    retry_queue: list[RetryQueueItem] = Field(default_factory=list)
    generated_at: str = ""


class InterviewContract(BaseModel):
    role: str = "待确认"
    round: str = "技术面"
    duration_minutes: int = 30
    question_budget: int = 8
    max_followups_per_claim: int = 4
    feedback_policy: FeedbackPolicy = "deferred"
    hint_policy: HintPolicy = "on_request"
    focus_notes: str = ""
    source_session_id: Optional[str] = None
    claim_queue: list[str] = Field(default_factory=list)
    language: str = "zh-CN"


class InterviewSessionRecord(BaseModel):
    id: str
    resume_id: str
    match_id: Optional[str] = None
    thread_id: str
    mode: InterviewMode = "grill"
    status: InterviewSessionStatus = "active"
    contract: InterviewContract = Field(default_factory=InterviewContract)
    jd_matrix: list[JdCapabilityItem] = Field(default_factory=list)
    predicted_questions: list[PredictedQuestion] = Field(default_factory=list)
    pending_question: Optional[ActiveInterviewQuestion] = None
    turns: list[InterviewTurn] = Field(default_factory=list)
    claim_assessments: dict[str, ClaimAssessment] = Field(default_factory=dict)
    review_report: Optional[InterviewReviewReport] = None
    checkpoint_ready: bool = False
    created_at: str = ""
    updated_at: str = ""


class AiInterviewStartRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resume_id: StrictStr
    match_id: Optional[StrictStr] = None
    mode: InterviewMode = "grill"
    round: StrictStr = "技术面"
    duration_minutes: StrictInt = Field(default=30, ge=10, le=90)
    question_budget: StrictInt = Field(default=8, ge=3, le=16)
    max_followups_per_claim: StrictInt = Field(default=3, ge=1, le=5)
    feedback_policy: FeedbackPolicy = "deferred"
    hint_policy: HintPolicy = "on_request"
    focus_notes: StrictStr = ""
    source_session_id: Optional[StrictStr] = None
    target_claim_ids: list[StrictStr] = Field(default_factory=list)


class AiInterviewTurnRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["answer", "hint"] = "answer"
    answer: StrictStr = ""


class InterviewPushCommentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    claim_id: StrictStr
    note: Optional[StrictStr] = None


class InterviewPushCommentResponse(BaseModel):
    comment: ResumeCommentRecord
    resume_id: str
    node_id: str
