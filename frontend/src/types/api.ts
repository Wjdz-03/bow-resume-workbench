export type VerificationStatus = "已确认" | "待确认" | "已过期" | "不采用";
export type ResponsibilityLevel =
  | "参与"
  | "负责模块"
  | "主导方案或交付"
  | "项目负责人";
export type AudienceType = "general" | "hr" | "tech";
export type CommentAuthorType = "user" | "gate" | "ai_match";
export type CommentSeverity = "info" | "warning" | "blocker";
export type CommentStatus = "open" | "resolved" | "dismissed";
export type SnapshotTriggerType = "manual" | "auto" | "export" | "application";
export type ExportFormat = "html" | "pdf" | "latex";
export type ExportMode = "final" | "draft";
export type WorkspaceMode = "real" | "demo";

export interface HealthResponse {
  status: string;
  mode: WorkspaceMode;
  asu_assets_ok: boolean;
  asu_scripts_ok: boolean;
  node_ok: boolean;
  browser_path: string | null;
  workspace_dir: string;
}

export interface AppSettings {
  strict_evidence: boolean;
  browser_path: string;
  default_template_id: string;
  active_mode: WorkspaceMode;
}

export interface SettingsUpdateRequest {
  strict_evidence?: boolean;
  browser_path?: string;
  default_template_id?: string;
}

export interface SwitchModeResponse {
  mode: WorkspaceMode;
  workspace_dir: string;
}

export interface ResetDemoResponse {
  status: string;
}

export interface ClaimSource {
  type: string;
  location: string;
  public: boolean;
  note?: string | null;
}

export interface InterviewDetails {
  decisions: string[];
  difficulties: string[];
  verification: string[];
  result?: string | null;
}

export interface ClaimRecord {
  id: string;
  category: string;
  tags: string[];
  source_fact: string;
  candidate_wording: string;
  sources: ClaimSource[];
  responsibility_level: ResponsibilityLevel;
  verification_status: VerificationStatus;
  allowed_uses: string[];
  interview_details: InterviewDetails;
  boundary: string;
  risk_notes: string[];
  last_verified?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export type ClaimWriteInput = Omit<ClaimRecord, "id" | "created_at" | "updated_at"> & {
  id?: string;
};

export interface ClaimLedgerDocument {
  schema_version: number;
  profile: Record<string, unknown>;
  claims: ClaimRecord[];
}

export interface ClaimReference {
  resume_id: string;
  resume_title: string;
  node_id: string;
  text: string;
}

export interface ClaimReferencesResponse {
  claim_id: string;
  references: ClaimReference[];
}

export interface ClaimValidateResponse {
  valid: boolean;
  errors: string[];
}

export interface ImportLedgerRequest {
  payload: Record<string, unknown>;
  mode?: "merge" | "replace";
}

export interface ImportLedgerResponse {
  imported_count: number;
  claims: ClaimRecord[];
}

export interface TemplateMeta {
  id: string;
  name: string;
  family: "asu" | "classic-18" | "latex";
  category: string;
  body_classes: string;
  layout_mode: "asu-single" | "single" | "sidebar" | "two-column" | "latex";
  default_pages: "one-page" | "two-page" | "adaptive";
  english_subtitles: boolean;
  source_relpath: string;
  description: string;
}

export interface TemplatesResponse {
  html: TemplateMeta[];
  latex: TemplateMeta[];
}

export interface MediaUploadResponse {
  filename: string;
  rel_path: string;
  url: string;
  size_bytes: number;
  sha256: string;
}

export interface FitSettings {
  spacing: string;
  line_height: string;
  scale: number;
}

export interface TemplateSettings {
  family: string;
  template_id: string;
  page_mode: string;
  layout: string;
  fit: FitSettings;
  section_order: string[];
  hidden_sections: string[];
  sidebar_sections: string[];
  page_break_before: string[];
}

export interface ProfileInfo {
  name: string;
  target_role: string;
  headline_items: string[];
  city: string;
  birth_date: string;
  political_status: string;
  language: string;
  phone: string;
  email: string;
  wechat_or_portfolio: string;
  photo: string;
}

export interface BulletItem {
  id: string;
  label: string;
  text: string;
  level: number;
  claim_id?: string | null;
}

export interface EducationItem {
  id: string;
  school: string;
  major_degree: string;
  dates: string;
  logo: string;
  bullets: BulletItem[];
}

export interface SubProjectItem {
  id: string;
  name: string;
  subtitle: string;
  url: string;
  bullets: BulletItem[];
}

export interface ExperienceItem {
  id: string;
  organization: string;
  logo: string;
  role: string;
  dates: string;
  bullets: BulletItem[];
  sub_projects: SubProjectItem[];
}

export interface ProjectItem {
  id: string;
  organization: string;
  logo: string;
  name: string;
  subtitle: string;
  dates: string;
  url: string;
  bullets: BulletItem[];
}

export interface SkillItem {
  id: string;
  label: string;
  text: string;
  claim_id?: string | null;
}

export interface SchoolItem {
  id: string;
  label: string;
  text: string;
  claim_id?: string | null;
}

export interface SelfEvaluationItem {
  id: string;
  label: string;
  text: string;
  claim_id?: string | null;
}

export interface CanonicalResumeContent {
  schema_version: number;
  template: TemplateSettings;
  profile: ProfileInfo;
  education: EducationItem[];
  experience: ExperienceItem[];
  projects: ProjectItem[];
  skills: SkillItem[];
  school: SchoolItem[];
  self_evaluation: SelfEvaluationItem[];
}

export interface ResumeRecord {
  id: string;
  title: string;
  target_role: string;
  audience: AudienceType;
  paired_resume_id?: string | null;
  match_id?: string | null;
  template_family: string;
  template_id: string;
  content: CanonicalResumeContent;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ResumeCreateRequest {
  title: string;
  target_role?: string;
  audience?: AudienceType;
  paired_resume_id?: string | null;
  template_family?: string;
  template_id?: string;
  content?: CanonicalResumeContent;
}

export interface ResumeUpdateRequest {
  title?: string;
  target_role?: string;
  audience?: AudienceType;
  paired_resume_id?: string | null;
  template_family?: string;
  template_id?: string;
  content?: CanonicalResumeContent;
}

export interface ResumeCloneRequest {
  title: string;
  audience?: AudienceType;
  pair_with_source?: boolean;
}

export interface ImportHtmlRequest {
  html: string;
  title?: string | null;
  target_role?: string | null;
}

export interface SnapshotSummary {
  id: string;
  trigger_type: SnapshotTriggerType;
  label: string;
  content_hash: string;
  artifact_format: string | null;
  pdf_path: string | null;
  export_dir: string | null;
  created_at: string;
}

export interface GateIssue {
  code: string;
  severity: CommentSeverity;
  node_id: string;
  claim_id?: string | null;
  message: string;
}

export interface GateReport {
  can_export_final: boolean;
  blocker_count: number;
  warning_count: number;
  issues: GateIssue[];
}

export interface PreviewRequest {
  content?: CanonicalResumeContent;
  template_id?: string;
}

export interface PreviewResponse {
  html: string;
  gate_report: GateReport;
  referenced_assets: string[];
  referenced_media: string[];
}

export interface ExportRequest {
  format: ExportFormat;
  mode?: ExportMode;
  latex_template_id?: string;
}

export interface ExportResult {
  snapshot_id: string;
  format: ExportFormat;
  mode: ExportMode;
  filename: string;
  export_dir: string;
  html_path?: string | null;
  pdf_path?: string | null;
  latex_path?: string | null;
  download_url: string;
  gate_report: GateReport;
}

export interface ResumeCommentRecord {
  id: string;
  resume_id: string;
  node_id: string;
  claim_id?: string | null;
  quote_text: string;
  author_type: CommentAuthorType;
  severity: CommentSeverity;
  body: string;
  suggested_text?: string | null;
  status: CommentStatus;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface CommentCreateRequest {
  node_id: string;
  claim_id?: string | null;
  quote_text?: string;
  author_type?: CommentAuthorType;
  severity?: CommentSeverity;
  body: string;
  suggested_text?: string | null;
}

export interface CommentUpdateRequest {
  body?: string;
  severity?: CommentSeverity;
  suggested_text?: string | null;
  status?: CommentStatus;
}

export interface ClaimFilterParams {
  category?: string;
  status?: string;
  q?: string;
}

export interface CommentFilterParams {
  status?: CommentStatus;
  author_type?: CommentAuthorType;
}

export interface AiConfigResponse {
  base_url: string;
  model: string;
  has_api_key: boolean;
  api_key_masked: string;
  redact_pii: boolean;
  configured: boolean;
  env_file: string;
}

export interface AiConfigUpdateRequest {
  base_url?: string;
  api_key?: string;
  clear_api_key?: boolean;
  model?: string;
  redact_pii?: boolean;
}

export interface AiProbeRequest {
  base_url?: string;
  api_key?: string;
  clear_api_key?: boolean;
  model?: string;
}

export interface AiModelsResponse {
  base_url: string;
  models: string[];
}

export interface AiTestResponse {
  ok: boolean;
  latency_ms: number;
  base_url: string;
  model: string;
  reply_preview: string;
  available_models: string[];
  error?: string | null;
}

export interface AiPolishRequest {
  resume_id: string;
  node_id: string;
  comment_id?: string | null;
  instruction?: string | null;
  current_label?: string | null;
  current_text?: string | null;
  claim_id?: string | null;
}

export interface AiPolishCandidate {
  variant: "conservative" | "impactful";
  title: string;
  label: string;
  text: string;
  rationale: string;
  drifted_metrics: string[];
  passed_audit: boolean;
}

export interface AiPolishResult {
  node_id: string;
  original_label: string;
  original_text: string;
  has_label: boolean;
  claim_id?: string | null;
  redacted_pii: boolean;
  retries_used: number;
  model: string;
  candidates: AiPolishCandidate[];
}

export type AiPolishSseEvent =
  | {
      event: "stage";
      data: { stage: string; label: string; attempt?: number };
    }
  | {
      event: "warning";
      data: {
        code: string;
        message: string;
        drifted_metrics?: string[];
        attempt?: number;
        max_retries?: number;
      };
    }
  | {
      event: "result";
      data: AiPolishResult;
    }
  | {
      event: "done";
      data: { ok: boolean };
    }
  | {
      event: "error";
      data: { message: string; status?: number };
    };

export type MatchVerdict =
  | "建议投递"
  | "补充材料后投递"
  | "谨慎投递"
  | "暂不建议投递"
  | "待评估";
export type HardRequirementStatus = "已满足" | "未满足" | "待确认";
export type MatrixMatchStatus =
  | "已匹配"
  | "表达缺口"
  | "证据不足"
  | "真实缺口"
  | "待确认";
export type RequirementImportance = "核心必备" | "重要加分" | "一般参考";
export type DeriveEdition = "general" | "hr" | "tech" | "dual";

export interface HardRequirementItem {
  id: string;
  requirement: string;
  status: HardRequirementStatus;
  evidence: string;
  note: string;
}

export interface MatchMatrixItem {
  id: string;
  requirement: string;
  importance: RequirementImportance;
  status: MatrixMatchStatus;
  claim_ids: string[];
  evidence: string;
  risk_or_next_step: string;
}

export interface JobMatchRecord {
  id: string;
  company: string;
  role: string;
  jd_text: string;
  captured_at?: string | null;
  verdict: MatchVerdict;
  hard_requirements: HardRequirementItem[];
  matrix: MatchMatrixItem[];
  created_at?: string | null;
  updated_at?: string | null;
}

export interface JobMatchCreateRequest {
  company: string;
  role: string;
  jd_text: string;
  captured_at?: string | null;
  verdict?: MatchVerdict;
  hard_requirements?: HardRequirementItem[];
  matrix?: MatchMatrixItem[];
}

export interface JobMatchUpdateRequest {
  company?: string;
  role?: string;
  jd_text?: string;
  captured_at?: string | null;
  verdict?: MatchVerdict;
  hard_requirements?: HardRequirementItem[];
  matrix?: MatchMatrixItem[];
}

export interface DeriveResumeRequest {
  source_resume_id: string;
  edition: DeriveEdition;
  title_prefix?: string | null;
  attach_gap_comments?: boolean;
}

export interface DeriveResumeResult {
  created_resumes: ResumeRecord[];
  attached_comment_count: number;
  reordered_experience: boolean;
  reordered_projects: boolean;
  recommended_claim_ids: string[];
}

export interface AiJobMatchRequest {
  match_id?: string | null;
  company: string;
  role: string;
  jd_text: string;
  captured_at?: string | null;
  source_resume_id?: string | null;
}

export type AiJobMatchSseEvent =
  | {
      event: "stage";
      data: { stage: string; label: string };
    }
  | {
      event: "warning";
      data: { code: string; message: string };
    }
  | {
      event: "result";
      data: {
        match: JobMatchRecord;
        validation_notes: string[];
        model: string;
        redacted_pii: boolean;
      };
    }
  | {
      event: "done";
      data: { ok: boolean };
    }
  | {
      event: "error";
      data: { message: string; status?: number };
    };

// Interview Grill (LangGraph Checkpointed Sessions)
export type InterviewMode = "predict" | "grill" | "retry";
export type InterviewSessionStatus = "active" | "completed";
export type FeedbackPolicy = "deferred" | "immediate";
export type HintPolicy = "on_request" | "none";
export type ClaimType =
  | "Ownership"
  | "Metric"
  | "Technical"
  | "Architecture"
  | "Result";
export type ClaimAssessmentStatus =
  | "verified"
  | "partial"
  | "unverified"
  | "contradictory"
  | "not_covered";
export type JdCapabilityStatus = "有证据" | "部分证据" | "无证据" | "待确认";
export type PredictedPriority = "high" | "supplement" | "pressure";
export type TurnNextAction =
  | "followup_deep"
  | "followup_clarify"
  | "downgrade"
  | "next_claim"
  | "review";
export type ResumeActionAdvice =
  | "保留"
  | "补事实"
  | "补知识"
  | "降低表述强度"
  | "暂缓使用";

export interface QuestionScoringContract {
  intent: string;
  required_evidence: string[];
  followup_triggers: string[];
  stop_condition: string;
}

export interface ActiveInterviewQuestion {
  question_id: string;
  claim_id: string;
  claim_type: ClaimType;
  angle: string;
  question: string;
  is_followup: boolean;
  is_retry_variant: boolean;
  scoring_contract: QuestionScoringContract;
  hints_given: string[];
}

export interface JdCapabilityItem {
  capability: string;
  resume_evidence: string;
  status: JdCapabilityStatus;
  interview_action: string;
}

export interface PredictedQuestion {
  id: string;
  claim_id: string;
  claim_type: ClaimType;
  priority: PredictedPriority;
  question: string;
  source: string;
  intent: string;
  must_cover: string[];
  followup: string;
}

export interface InterviewTurn {
  turn_index: number;
  question_id: string;
  claim_id: string;
  claim_type: ClaimType;
  angle: string;
  question: string;
  answer: string;
  hints_used: string[];
  assessment_status: ClaimAssessmentStatus;
  evidence_found: string[];
  missing: string[];
  contradictions: string[];
  next_action: TurnNextAction;
  feedback: string;
  retry_delta: string;
  created_at: string;
}

export interface ClaimAssessment {
  claim_id: string;
  claim_type: ClaimType;
  source_label: string;
  node_id: string | null;
  status: ClaimAssessmentStatus;
  evidence_found: string[];
  missing: string[];
  contradictions: string[];
  followup_depth: number;
  consecutive_no_new_evidence: number;
  last_question_id: string | null;
  previous_status: ClaimAssessmentStatus | null;
  retry_delta: string;
}

export interface ReviewClaimItem {
  claim_id: string;
  source_label: string;
  status: ClaimAssessmentStatus;
  evidence_summary: string;
  missing: string[];
  contradictions: string[];
  action_advice: ResumeActionAdvice;
  next_step: string;
}

export interface RetryQueueItem {
  claim_id: string;
  source_label: string;
  reason: string;
  recommended_angle: string;
}

export interface InterviewReviewReport {
  scope_summary: string;
  covered_claim_ids: string[];
  uncovered_claim_ids: string[];
  verified_items: ReviewClaimItem[];
  partial_items: ReviewClaimItem[];
  risk_items: ReviewClaimItem[];
  next_layer_traps: string[];
  priority_actions: string[];
  retry_queue: RetryQueueItem[];
  generated_at: string;
}

export interface InterviewContract {
  role: string;
  round: string;
  duration_minutes: number;
  question_budget: number;
  max_followups_per_claim: number;
  feedback_policy: FeedbackPolicy;
  hint_policy: HintPolicy;
  focus_notes: string;
  source_session_id: string | null;
  claim_queue: string[];
  language: string;
}

export interface InterviewSessionRecord {
  id: string;
  resume_id: string;
  match_id: string | null;
  thread_id: string;
  mode: InterviewMode;
  status: InterviewSessionStatus;
  contract: InterviewContract;
  jd_matrix: JdCapabilityItem[];
  predicted_questions: PredictedQuestion[];
  pending_question: ActiveInterviewQuestion | null;
  turns: InterviewTurn[];
  claim_assessments: Record<string, ClaimAssessment>;
  review_report: InterviewReviewReport | null;
  checkpoint_ready: boolean;
  created_at: string;
  updated_at: string;
}

export interface AiInterviewStartRequest {
  resume_id: string;
  match_id?: string | null;
  mode: InterviewMode;
  round?: string;
  duration_minutes?: number;
  question_budget?: number;
  max_followups_per_claim?: number;
  feedback_policy?: FeedbackPolicy;
  hint_policy?: HintPolicy;
  focus_notes?: string;
  source_session_id?: string | null;
  target_claim_ids?: string[];
}

export interface AiInterviewTurnRequest {
  action: "answer" | "hint";
  answer?: string;
}

export interface InterviewPushCommentRequest {
  claim_id: string;
  note?: string | null;
}

export interface InterviewPushCommentResponse {
  comment: ResumeCommentRecord;
  resume_id: string;
  node_id: string;
}

export type AiInterviewSseEvent =
  | {
      event: "progress";
      data: { stage: string; message: string };
    }
  | {
      event: "final";
      data: {
        session: InterviewSessionRecord;
        redacted_pii: boolean;
      };
    }
  | {
      event: "error";
      data: { message: string };
    };

// Application Tracker & Multi-Offer Decision Comparison
export type ApplicationStatus =
  | "已投递"
  | "筛选中"
  | "测评中"
  | "面试"
  | "Offer"
  | "拒绝/已结束"
  | "待确认";

export type OfferDimensionKey =
  | "compensation"
  | "growth"
  | "team"
  | "stability"
  | "personal_cost";

export interface OfferDimensionEntry {
  fact: string;
  score: number | null;
  evidence: string;
  pending_question: string;
}

export interface OfferDetails {
  city: string;
  deadline: string;
  compensation_summary: string;
  probation_note: string;
  benefits_note: string;
  uncertainties: string[];
  negotiation_points: string[];
  decision_conclusion: string;
  dimensions: Partial<Record<OfferDimensionKey, OfferDimensionEntry>>;
}

export interface ApplicationRecord {
  id: string;
  company: string;
  role: string;
  applied_date: string | null;
  status: ApplicationStatus;
  resume_id: string | null;
  snapshot_id: string | null;
  match_id: string | null;
  evidence_note: string;
  next_step: string;
  offer_details: OfferDetails;
  created_at: string;
  updated_at: string;
}

export interface ApplicationListResponse {
  items: ApplicationRecord[];
  funnel_counts: Record<ApplicationStatus, number>;
  total: number;
}

export interface ApplicationCreateRequest {
  company: string;
  role: string;
  applied_date?: string | null;
  status?: ApplicationStatus;
  resume_id?: string | null;
  match_id?: string | null;
  evidence_note?: string;
  next_step?: string;
  offer_details?: OfferDetails;
}

export interface ApplicationUpdateRequest {
  company?: string;
  role?: string;
  applied_date?: string | null;
  status?: ApplicationStatus;
  resume_id?: string | null;
  match_id?: string | null;
  evidence_note?: string;
  next_step?: string;
  offer_details?: OfferDetails;
  refreeze_snapshot?: boolean;
}

export interface OfferCompareRequest {
  application_ids: string[];
  weights?: Record<OfferDimensionKey, number>;
}

export interface OfferDimensionBreakdown {
  dimension: OfferDimensionKey;
  label: string;
  weight_pct: number;
  fact: string;
  score: number | null;
  evidence: string;
  pending_question: string;
  warning: string;
}

export interface OfferCompareEntry {
  application_id: string;
  company: string;
  role: string;
  city: string;
  deadline: string;
  compensation_summary: string;
  weighted_score: number | null;
  covered_dimensions: OfferDimensionKey[];
  missing_dimensions: OfferDimensionKey[];
  covered_weight_pct: number;
  breakdown: OfferDimensionBreakdown[];
  uncertainties: string[];
  negotiation_points: string[];
}

export interface PendingConfirmationItem {
  application_id: string;
  company: string;
  dimension: OfferDimensionKey;
  dimension_label: string;
  weight_pct: number;
  question: string;
  impact_note: string;
}

export interface OfferTradeoffItem {
  chosen_id: string;
  chosen_label: string;
  kept_advantages: string[];
  given_up: string[];
}

export interface OfferCompareResponse {
  scale_note: string;
  normalized_weights: Record<OfferDimensionKey, number>;
  weight_note: string;
  ranking_status: "ranked" | "insufficient_or_close";
  ranking_summary: string;
  offers: OfferCompareEntry[];
  pending_confirmations: PendingConfirmationItem[];
  tradeoffs: OfferTradeoffItem[];
}

export interface FrozenSnapshotPreviewResponse {
  snapshot: SnapshotSummary;
  html: string;
  has_pdf: boolean;
  download_url: string | null;
}

export interface FrozenSnapshotExportPdfResponse {
  snapshot_id: string;
  pdf_path: string;
  download_url: string;
  cached: boolean;
}

export type DuplicateAction = "create" | "skip" | "overwrite";
export type ImportCommitMode = "ledger_only" | "ledger_and_resume";

export interface ImportedClaimDraft {
  temp_id: string;
  selected: boolean;
  category: string;
  tags: string[];
  source_fact: string;
  candidate_wording: string;
  responsibility_level: ResponsibilityLevel;
  verification_status: VerificationStatus;
  allowed_uses: string[];
  boundary: string;
  risk_notes: string[];
  drifted_metrics: string[];
  duplicate_of_claim_id: string | null;
  duplicate_of_status?: VerificationStatus | null;
  duplicate_similarity: number;
  duplicate_action: DuplicateAction;
}

export interface ResumeImportPreview {
  source_format: string;
  source_label: string;
  char_count: number;
  page_count: number | null;
  truncated: boolean;
  model: string;
  redacted_pii: boolean;
  retries_used: number;
  warnings: string[];
  suggested_title: string;
  suggested_target_role: string;
  profile: ProfileInfo;
  claims: ImportedClaimDraft[];
  resume_draft: CanonicalResumeContent;
}

export type AiResumeImportSseEvent =
  | {
      event: "stage";
      data: {
        stage: "extract" | "redact" | "parse" | "audit";
        message: string;
      };
    }
  | { event: "delta"; data: { text: string } }
  | { event: "final"; data: ResumeImportPreview }
  | { event: "error"; data: { code: string; message: string } };

export interface ImportedClaimCommitItem {
  temp_id: string;
  selected: boolean;
  category: string;
  tags: string[];
  source_fact: string;
  candidate_wording: string;
  responsibility_level: ResponsibilityLevel;
  verification_status: VerificationStatus;
  allowed_uses: string[];
  boundary: string;
  risk_notes: string[];
  duplicate_of_claim_id?: string | null;
  duplicate_action: DuplicateAction;
}

export interface ResumeImportCommitRequest {
  mode: ImportCommitMode;
  source_label: string;
  claims: ImportedClaimCommitItem[];
  resume_title?: string;
  target_role?: string;
  template_id?: string;
  resume_draft?: CanonicalResumeContent | null;
}

export interface ResumeImportCommitResponse {
  mode: ImportCommitMode;
  created_claims_count: number;
  updated_claims_count: number;
  skipped_claims_count: number;
  claims: ClaimRecord[];
  resume: ResumeRecord | null;
  bound_nodes_count: number;
}
