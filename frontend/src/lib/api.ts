import type {
  AiConfigResponse,
  AiConfigUpdateRequest,
  AiInterviewSseEvent,
  AiInterviewStartRequest,
  AiInterviewTurnRequest,
  AiJobMatchRequest,
  AiJobMatchSseEvent,
  AiModelsResponse,
  AiPolishRequest,
  AiPolishSseEvent,
  AiProbeRequest,
  AiResumeImportSseEvent,
  AiTestResponse,
  AppSettings,
  ApplicationCreateRequest,
  ApplicationListResponse,
  ApplicationRecord,
  ApplicationUpdateRequest,
  ClaimFilterParams,
  ClaimLedgerDocument,
  ClaimRecord,
  ClaimReferencesResponse,
  ClaimValidateResponse,
  ClaimWriteInput,
  CommentCreateRequest,
  CommentFilterParams,
  CommentUpdateRequest,
  DeriveResumeRequest,
  DeriveResumeResult,
  ExportRequest,
  ExportResult,
  FrozenSnapshotExportPdfResponse,
  FrozenSnapshotPreviewResponse,
  GateReport,
  HealthResponse,
  ImportHtmlRequest,
  ImportLedgerRequest,
  ImportLedgerResponse,
  InterviewPushCommentRequest,
  InterviewPushCommentResponse,
  InterviewSessionRecord,
  JobMatchCreateRequest,
  JobMatchRecord,
  JobMatchUpdateRequest,
  MediaUploadResponse,
  OfferCompareRequest,
  OfferCompareResponse,
  PreviewRequest,
  PreviewResponse,
  ResetDemoResponse,
  ResumeCloneRequest,
  ResumeCommentRecord,
  ResumeCreateRequest,
  ResumeImportCommitRequest,
  ResumeImportCommitResponse,
  ResumeRecord,
  ResumeUpdateRequest,
  SettingsUpdateRequest,
  SnapshotSummary,
  SwitchModeResponse,
  TemplatesResponse,
  WorkspaceMode,
} from "@/types/api";

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(message: string, status: number, payload: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

export class ExportGateError extends ApiError {
  gateReport: GateReport;

  constructor(message: string, gateReport: GateReport, payload: unknown) {
    super(message, 422, payload);
    this.name = "ExportGateError";
    this.gateReport = gateReport;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractErrorMessage(payload: unknown, status: number): string {
  if (isRecord(payload)) {
    const detail = payload.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0];
      if (isRecord(first) && typeof first.msg === "string") {
        return first.msg;
      }
    }
  }
  return `请求失败 (${status})`;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  const contentType = response.headers.get("content-type") ?? "";
  let payload: unknown = null;
  if (contentType.includes("application/json")) {
    payload = await response.json();
  } else if (response.status !== 204) {
    const text = await response.text();
    payload = text ? text : null;
  }

  if (!response.ok) {
    if (
      response.status === 422 &&
      isRecord(payload) &&
      payload.code === "EXPORT_BLOCKED" &&
      isRecord(payload.gate_report)
    ) {
      throw new ExportGateError(
        extractErrorMessage(payload, response.status),
        payload.gate_report as unknown as GateReport,
        payload,
      );
    }
    throw new ApiError(
      extractErrorMessage(payload, response.status),
      response.status,
      payload,
    );
  }

  return payload as T;
}

function buildQuery(params?: Record<string, string | undefined>): string {
  if (!params) return "";
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, value);
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export const api = {
  // System & Workspace
  getHealth(signal?: AbortSignal): Promise<HealthResponse> {
    return request<HealthResponse>("/api/health", { signal });
  },
  getSettings(signal?: AbortSignal): Promise<AppSettings> {
    return request<AppSettings>("/api/settings", { signal });
  },
  updateSettings(patch: SettingsUpdateRequest): Promise<AppSettings> {
    return request<AppSettings>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  },
  switchMode(mode: WorkspaceMode): Promise<SwitchModeResponse> {
    return request<SwitchModeResponse>("/api/workspace/switch-mode", {
      method: "POST",
      body: JSON.stringify({ mode }),
    });
  },
  resetDemo(): Promise<ResetDemoResponse> {
    return request<ResetDemoResponse>("/api/workspace/reset-demo", {
      method: "POST",
    });
  },

  // Claims & Ledger IO
  getClaims(
    filters?: ClaimFilterParams,
    signal?: AbortSignal,
  ): Promise<ClaimRecord[]> {
    const query = buildQuery({
      category: filters?.category,
      status: filters?.status,
      q: filters?.q,
    });
    return request<ClaimRecord[]>(`/api/claims${query}`, { signal });
  },
  createClaim(claim: ClaimWriteInput): Promise<ClaimRecord> {
    return request<ClaimRecord>("/api/claims", {
      method: "POST",
      body: JSON.stringify(claim),
    });
  },
  updateClaim(id: string, claim: ClaimWriteInput): Promise<ClaimRecord> {
    return request<ClaimRecord>(`/api/claims/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ ...claim, id }),
    });
  },
  deleteClaim(id: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/claims/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
  getClaimReferences(id: string): Promise<ClaimReferencesResponse> {
    return request<ClaimReferencesResponse>(
      `/api/claims/${encodeURIComponent(id)}/references`,
    );
  },
  validateClaims(
    payload?: Record<string, unknown>,
  ): Promise<ClaimValidateResponse> {
    return request<ClaimValidateResponse>("/api/claims/validate", {
      method: "POST",
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
    });
  },
  exportLedger(): Promise<ClaimLedgerDocument> {
    return request<ClaimLedgerDocument>("/api/io/export-ledger");
  },
  importLedger(req: ImportLedgerRequest): Promise<ImportLedgerResponse> {
    return request<ImportLedgerResponse>("/api/io/import-ledger", {
      method: "POST",
      body: JSON.stringify({
        payload: req.payload,
        mode: req.mode ?? "merge",
      }),
    });
  },

  // Templates & Media
  getTemplates(signal?: AbortSignal): Promise<TemplatesResponse> {
    return request<TemplatesResponse>("/api/templates", { signal });
  },
  uploadMedia(file: File): Promise<MediaUploadResponse> {
    const formData = new FormData();
    formData.append("file", file);
    return request<MediaUploadResponse>("/api/media/upload", {
      method: "POST",
      body: formData,
    });
  },

  // Resumes, Snapshots, Preview & Export
  getResumes(signal?: AbortSignal): Promise<ResumeRecord[]> {
    return request<ResumeRecord[]>("/api/resumes", { signal });
  },
  getResume(id: string, signal?: AbortSignal): Promise<ResumeRecord> {
    return request<ResumeRecord>(`/api/resumes/${encodeURIComponent(id)}`, {
      signal,
    });
  },
  createResume(req: ResumeCreateRequest): Promise<ResumeRecord> {
    return request<ResumeRecord>("/api/resumes", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
  updateResume(
    id: string,
    patch: ResumeUpdateRequest,
    signal?: AbortSignal,
  ): Promise<ResumeRecord> {
    return request<ResumeRecord>(`/api/resumes/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(patch),
      signal,
    });
  },
  deleteResume(id: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/resumes/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
  cloneResume(id: string, req: ResumeCloneRequest): Promise<ResumeRecord> {
    return request<ResumeRecord>(`/api/resumes/${encodeURIComponent(id)}/clone`, {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
  importHtmlResume(req: ImportHtmlRequest): Promise<ResumeRecord> {
    return request<ResumeRecord>("/api/resumes/import-html", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
  getSnapshots(resumeId: string): Promise<SnapshotSummary[]> {
    return request<SnapshotSummary[]>(
      `/api/resumes/${encodeURIComponent(resumeId)}/snapshots`,
    );
  },
  createSnapshot(resumeId: string, label = ""): Promise<SnapshotSummary> {
    return request<SnapshotSummary>(
      `/api/resumes/${encodeURIComponent(resumeId)}/snapshots`,
      {
        method: "POST",
        body: JSON.stringify({ label }),
      },
    );
  },
  restoreSnapshot(resumeId: string, snapshotId: string): Promise<ResumeRecord> {
    return request<ResumeRecord>(
      `/api/resumes/${encodeURIComponent(resumeId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
      {
        method: "POST",
      },
    );
  },
  previewResume(
    resumeId: string,
    req?: PreviewRequest,
    signal?: AbortSignal,
  ): Promise<PreviewResponse> {
    return request<PreviewResponse>(
      `/api/resumes/${encodeURIComponent(resumeId)}/preview`,
      {
        method: "POST",
        body: req !== undefined ? JSON.stringify(req) : undefined,
        signal,
      },
    );
  },
  exportResume(resumeId: string, req: ExportRequest): Promise<ExportResult> {
    return request<ExportResult>(
      `/api/resumes/${encodeURIComponent(resumeId)}/export`,
      {
        method: "POST",
        body: JSON.stringify(req),
      },
    );
  },
  getExportDownloadUrl(snapshotId: string): string {
    return `/api/exports/${encodeURIComponent(snapshotId)}/download`;
  },

  // Comments & Gate Sync
  getComments(
    resumeId: string,
    filters?: CommentFilterParams,
    signal?: AbortSignal,
  ): Promise<ResumeCommentRecord[]> {
    const query = buildQuery({
      status: filters?.status,
      author_type: filters?.author_type,
    });
    return request<ResumeCommentRecord[]>(
      `/api/resumes/${encodeURIComponent(resumeId)}/comments${query}`,
      { signal },
    );
  },
  createComment(
    resumeId: string,
    req: CommentCreateRequest,
  ): Promise<ResumeCommentRecord> {
    return request<ResumeCommentRecord>(
      `/api/resumes/${encodeURIComponent(resumeId)}/comments`,
      {
        method: "POST",
        body: JSON.stringify(req),
      },
    );
  },
  updateComment(
    resumeId: string,
    commentId: string,
    patch: CommentUpdateRequest,
  ): Promise<ResumeCommentRecord> {
    return request<ResumeCommentRecord>(
      `/api/resumes/${encodeURIComponent(resumeId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: "PUT",
        body: JSON.stringify(patch),
      },
    );
  },
  deleteComment(
    resumeId: string,
    commentId: string,
  ): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/api/resumes/${encodeURIComponent(resumeId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: "DELETE",
      },
    );
  },
  syncGateComments(resumeId: string): Promise<ResumeCommentRecord[]> {
    return request<ResumeCommentRecord[]>(
      `/api/resumes/${encodeURIComponent(resumeId)}/comments/sync-gates`,
      {
        method: "POST",
      },
    );
  },

  // AI / LLM Configuration & Polish SSE
  getAiConfig(signal?: AbortSignal): Promise<AiConfigResponse> {
    return request<AiConfigResponse>("/api/ai/config", { signal });
  },
  updateAiConfig(patch: AiConfigUpdateRequest): Promise<AiConfigResponse> {
    return request<AiConfigResponse>("/api/ai/config", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  },
  fetchAiModels(req: AiProbeRequest): Promise<AiModelsResponse> {
    return request<AiModelsResponse>("/api/ai/models", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
  testAiConnection(req: AiProbeRequest): Promise<AiTestResponse> {
    return request<AiTestResponse>("/api/ai/test", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
  async streamPolishComment(
    req: AiPolishRequest,
    onEvent: (evt: AiPolishSseEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await fetch("/api/ai/polish-comment", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(req),
      signal,
    });

    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = await response.text().catch(() => null);
      }
      throw new ApiError(
        extractErrorMessage(payload, response.status),
        response.status,
        payload,
      );
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new ApiError("浏览器不支持读取 SSE 流响应", 500, null);
    }

    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const dispatchBlock = (rawBlock: string) => {
      const block = rawBlock.trim();
      if (!block) return;
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) return;
      try {
        const parsed = JSON.parse(dataLines.join("\n"));
        onEvent({ event: eventName, data: parsed } as AiPolishSseEvent);
      } catch {
        // Ignore malformed non-JSON heartbeat chunks safely.
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          dispatchBlock(part);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        dispatchBlock(buffer);
      }
    } finally {
      reader.releaseLock();
    }
  },

  // Job Matches & Tailor Derivation
  getMatches(signal?: AbortSignal): Promise<JobMatchRecord[]> {
    return request<JobMatchRecord[]>("/api/matches", { signal });
  },
  getMatch(id: string, signal?: AbortSignal): Promise<JobMatchRecord> {
    return request<JobMatchRecord>(`/api/matches/${encodeURIComponent(id)}`, {
      signal,
    });
  },
  createMatch(req: JobMatchCreateRequest): Promise<JobMatchRecord> {
    return request<JobMatchRecord>("/api/matches", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
  updateMatch(
    id: string,
    patch: JobMatchUpdateRequest,
  ): Promise<JobMatchRecord> {
    return request<JobMatchRecord>(`/api/matches/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  },
  deleteMatch(id: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/api/matches/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      },
    );
  },
  deriveResumeFromMatch(
    matchId: string,
    req: DeriveResumeRequest,
  ): Promise<DeriveResumeResult> {
    return request<DeriveResumeResult>(
      `/api/matches/${encodeURIComponent(matchId)}/derive-resume`,
      {
        method: "POST",
        body: JSON.stringify(req),
      },
    );
  },
  async streamJobMatchAnalysis(
    req: AiJobMatchRequest,
    onEvent: (evt: AiJobMatchSseEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await fetch("/api/ai/job-match", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(req),
      signal,
    });

    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = await response.text().catch(() => null);
      }
      throw new ApiError(
        extractErrorMessage(payload, response.status),
        response.status,
        payload,
      );
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new ApiError("浏览器不支持读取 SSE 流响应", 500, null);
    }

    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const dispatchBlock = (rawBlock: string) => {
      const block = rawBlock.trim();
      if (!block) return;
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) return;
      try {
        const parsed = JSON.parse(dataLines.join("\n"));
        onEvent({ event: eventName, data: parsed } as AiJobMatchSseEvent);
      } catch {
        // Ignore malformed chunks safely.
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          dispatchBlock(part);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        dispatchBlock(buffer);
      }
    } finally {
      reader.releaseLock();
    }
  },

  // Interview Grill (LangGraph Checkpointed Sessions)
  getInterviews(
    resumeId?: string,
    signal?: AbortSignal,
  ): Promise<InterviewSessionRecord[]> {
    const query = resumeId
      ? `?resume_id=${encodeURIComponent(resumeId)}`
      : "";
    return request<InterviewSessionRecord[]>(`/api/interviews${query}`, {
      signal,
    });
  },
  getInterview(
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<InterviewSessionRecord> {
    return request<InterviewSessionRecord>(
      `/api/interviews/${encodeURIComponent(sessionId)}`,
      { signal },
    );
  },
  deleteInterview(sessionId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/api/interviews/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
    );
  },
  pushInterviewComment(
    sessionId: string,
    req: InterviewPushCommentRequest,
  ): Promise<InterviewPushCommentResponse> {
    return request<InterviewPushCommentResponse>(
      `/api/interviews/${encodeURIComponent(sessionId)}/push-comment`,
      {
        method: "POST",
        body: JSON.stringify(req),
      },
    );
  },
  async streamInterviewStart(
    req: AiInterviewStartRequest,
    onEvent: (evt: AiInterviewSseEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    await streamInterviewSse("/api/ai/interview/start", req, onEvent, signal);
  },
  async streamInterviewTurn(
    sessionId: string,
    req: AiInterviewTurnRequest,
    onEvent: (evt: AiInterviewSseEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    await streamInterviewSse(
      `/api/ai/interview/${encodeURIComponent(sessionId)}/turn`,
      req,
      onEvent,
      signal,
    );
  },
  async streamInterviewReview(
    sessionId: string,
    onEvent: (evt: AiInterviewSseEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    await streamInterviewSse(
      `/api/ai/interview/${encodeURIComponent(sessionId)}/review`,
      {},
      onEvent,
      signal,
    );
  },

  // Applications Tracker, Frozen Snapshots & Multi-Offer Decision Comparison
  getApplications(
    params?: { status?: string; q?: string },
    signal?: AbortSignal,
  ): Promise<ApplicationListResponse> {
    const query = new URLSearchParams();
    if (params?.status && params.status !== "all") {
      query.set("status", params.status);
    }
    if (params?.q && params.q.trim()) {
      query.set("q", params.q.trim());
    }
    const qs = query.toString();
    return request<ApplicationListResponse>(
      `/api/applications${qs ? `?${qs}` : ""}`,
      { signal },
    );
  },
  createApplication(req: ApplicationCreateRequest): Promise<ApplicationRecord> {
    return request<ApplicationRecord>("/api/applications", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
  updateApplication(
    id: string,
    patch: ApplicationUpdateRequest,
  ): Promise<ApplicationRecord> {
    return request<ApplicationRecord>(
      `/api/applications/${encodeURIComponent(id)}`,
      {
        method: "PUT",
        body: JSON.stringify(patch),
      },
    );
  },
  deleteApplication(id: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/api/applications/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  },
  compareOffers(req: OfferCompareRequest): Promise<OfferCompareResponse> {
    return request<OfferCompareResponse>("/api/applications/compare-offers", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
  previewFrozenSnapshot(
    resumeId: string,
    snapshotId: string,
    signal?: AbortSignal,
  ): Promise<FrozenSnapshotPreviewResponse> {
    return request<FrozenSnapshotPreviewResponse>(
      `/api/resumes/${encodeURIComponent(resumeId)}/snapshots/${encodeURIComponent(snapshotId)}/preview`,
      { signal },
    );
  },
  exportFrozenSnapshotPdf(
    resumeId: string,
    snapshotId: string,
  ): Promise<FrozenSnapshotExportPdfResponse> {
    return request<FrozenSnapshotExportPdfResponse>(
      `/api/resumes/${encodeURIComponent(resumeId)}/snapshots/${encodeURIComponent(snapshotId)}/export-pdf`,
      { method: "POST" },
    );
  },

  // AI Resume Import (Parse SSE & Two-Mode Commit)
  async streamResumeImportParse(
    input: { file?: File | null; pastedText?: string },
    onEvent: (evt: AiResumeImportSseEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const formData = new FormData();
    if (input.file) {
      formData.append("file", input.file);
    }
    if (input.pastedText && input.pastedText.trim()) {
      formData.append("pasted_text", input.pastedText);
    }

    const response = await fetch("/api/ai/resume-import/parse", {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
      },
      body: formData,
      signal,
    });

    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = await response.text().catch(() => null);
      }
      throw new ApiError(
        extractErrorMessage(payload, response.status),
        response.status,
        payload,
      );
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new ApiError("浏览器不支持读取 SSE 流响应", 500, null);
    }

    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const dispatchBlock = (rawBlock: string) => {
      const block = rawBlock.trim();
      if (!block) return;
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) return;
      try {
        const parsed = JSON.parse(dataLines.join("\n"));
        onEvent({ event: eventName, data: parsed } as AiResumeImportSseEvent);
      } catch {
        // Ignore malformed non-JSON heartbeat chunks safely.
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          dispatchBlock(part);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        dispatchBlock(buffer);
      }
    } finally {
      reader.releaseLock();
    }
  },
  commitResumeImport(
    req: ResumeImportCommitRequest,
  ): Promise<ResumeImportCommitResponse> {
    return request<ResumeImportCommitResponse>("/api/ai/resume-import/commit", {
      method: "POST",
      body: JSON.stringify(req),
    });
  },
};

async function streamInterviewSse(
  url: string,
  body: unknown,
  onEvent: (evt: AiInterviewSseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = await response.text().catch(() => null);
    }
    throw new ApiError(
      extractErrorMessage(payload, response.status),
      response.status,
      payload,
    );
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new ApiError("浏览器不支持读取 SSE 流响应", 500, null);
  }

  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const dispatchBlock = (rawBlock: string) => {
    const block = rawBlock.trim();
    if (!block) return;
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    try {
      const parsed = JSON.parse(dataLines.join("\n"));
      onEvent({ event: eventName, data: parsed } as AiInterviewSseEvent);
    } catch {
      // Ignore malformed chunks safely.
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        dispatchBlock(part);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      dispatchBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}
