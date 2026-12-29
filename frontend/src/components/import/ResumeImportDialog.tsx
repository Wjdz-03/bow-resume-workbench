import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileText,
  FileUp,
  Loader2,
  Settings,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  AiConfigResponse,
  DuplicateAction,
  ImportCommitMode,
  ImportedClaimDraft,
  ResponsibilityLevel,
  ResumeImportCommitResponse,
  ResumeImportPreview,
  TemplateMeta,
  VerificationStatus,
} from "@/types/api";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = ".pdf,.docx,.html,.htm,.md,.markdown,.txt";

const CATEGORY_OPTIONS = ["实习", "工作", "项目", "技能", "竞赛与荣誉", "教育"];
const RESPONSIBILITY_OPTIONS: ResponsibilityLevel[] = [
  "项目负责人",
  "主导方案或交付",
  "负责模块",
  "参与",
];
const VERIFICATION_OPTIONS: VerificationStatus[] = ["待确认", "已确认"];

const STAGE_ORDER: Array<{
  key: "extract" | "redact" | "parse" | "audit";
  label: string;
}> = [
  { key: "extract", label: "提取文本" },
  { key: "redact", label: "本地脱敏" },
  { key: "parse", label: "AI 拆解" },
  { key: "audit", label: "校验去重" },
];

export interface ResumeImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultMode: ImportCommitMode;
  onCompleted?: (result: ResumeImportCommitResponse) => void | Promise<void>;
}

export function ResumeImportDialog({
  open,
  onOpenChange,
  defaultMode,
  onCompleted,
}: ResumeImportDialogProps) {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [aiConfig, setAiConfig] = useState<AiConfigResponse | null>(null);
  const [templates, setTemplates] = useState<TemplateMeta[]>([]);

  const [inputTab, setInputTab] = useState<"file" | "paste">("file");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState("");

  const [parsing, setParsing] = useState(false);
  const [activeStage, setActiveStage] = useState<
    "extract" | "redact" | "parse" | "audit" | null
  >(null);
  const [stageMessage, setStageMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [preview, setPreview] = useState<ResumeImportPreview | null>(null);
  const [draftClaims, setDraftClaims] = useState<ImportedClaimDraft[]>([]);
  const [commitMode, setCommitMode] = useState<ImportCommitMode>(defaultMode);
  const [resumeTitle, setResumeTitle] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [templateId, setTemplateId] = useState("asu-default");
  const [committing, setCommitting] = useState(false);

  const loadInitialConfig = () => {
    setConfigLoading(true);
    setConfigError(null);
    return Promise.all([
      api.getAiConfig(),
      api.getTemplates().catch(() => ({ html: [], latex: [] })),
    ]);
  };

  // Reset transient state and load AI config + template list whenever opened
  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setParsing(false);
      return;
    }

    setCommitMode(defaultMode);
    setErrorMsg(null);
    setConfigError(null);
    setPreview(null);
    setDraftClaims([]);
    setSelectedFile(null);
    setPastedText("");
    setActiveStage(null);
    setStageMessage("");

    let cancelled = false;
    loadInitialConfig()
      .then(([cfg, tpl]) => {
        if (cancelled) return;
        setAiConfig(cfg);
        setTemplates(tpl.html ?? []);
        setConfigLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setAiConfig(null);
        setConfigError(
          err instanceof Error ? err.message : "无法读取大模型配置，请确认后端服务正常运行。",
        );
        setConfigLoading(false);
      });

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [open, defaultMode]);

  const handleRetryConfig = () => {
    loadInitialConfig()
      .then(([cfg, tpl]) => {
        setAiConfig(cfg);
        setTemplates(tpl.html ?? []);
        setConfigLoading(false);
      })
      .catch((err) => {
        setAiConfig(null);
        setConfigError(
          err instanceof Error ? err.message : "无法读取大模型配置，请确认后端服务正常运行。",
        );
        setConfigLoading(false);
      });
  };

  const selectedCount = useMemo(
    () => draftClaims.filter((c) => c.selected).length,
    [draftClaims],
  );
  const duplicateCount = useMemo(
    () => draftClaims.filter((c) => Boolean(c.duplicate_of_claim_id)).length,
    [draftClaims],
  );
  const driftCount = useMemo(
    () => draftClaims.filter((c) => c.drifted_metrics.length > 0).length,
    [draftClaims],
  );

  const handleFilePick = (file: File | null) => {
    setErrorMsg(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg("上传文件不能超过 5 MB，请压缩文件体积或改为粘贴文本导入。");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleCancelParse = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setParsing(false);
    setActiveStage(null);
    setStageMessage("");
  };

  const handleStartParse = async () => {
    setErrorMsg(null);
    if (inputTab === "file" && !selectedFile) {
      setErrorMsg("请先选择一份简历文件（PDF / Word / HTML / Markdown / TXT）。");
      return;
    }
    if (inputTab === "paste" && pastedText.trim().length < 20) {
      setErrorMsg("请粘贴至少 20 字的简历内容后再开始拆解。");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setParsing(true);
    setActiveStage("extract");
    setStageMessage("正在读取简历内容...");

    let receivedTerminal = false;

    try {
      await api.streamResumeImportParse(
        inputTab === "file"
          ? { file: selectedFile }
          : { pastedText: pastedText.trim() },
        (evt) => {
          if (evt.event === "stage") {
            setActiveStage(evt.data.stage);
            setStageMessage(evt.data.message);
          } else if (evt.event === "final") {
            receivedTerminal = true;
            const data = evt.data;
            setPreview(data);
            setDraftClaims(data.claims.map((c) => ({ ...c })));
            setResumeTitle(data.suggested_title || "导入主简历");
            setTargetRole(
              data.suggested_target_role || data.profile.target_role || "",
            );
            setParsing(false);
            setActiveStage(null);
          } else if (evt.event === "error") {
            receivedTerminal = true;
            setErrorMsg(evt.data.message || "AI 拆解失败，请稍后重试。");
            setParsing(false);
            setActiveStage(null);
          }
        },
        controller.signal,
      );
      if (!receivedTerminal && !controller.signal.aborted) {
        setErrorMsg("AI 拆解连接意外中断（未收到完整结果），请重新点击「开始 AI 拆解」。");
        setParsing(false);
        setActiveStage(null);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // User explicitly cancelled; keep form clean and responsive
        setParsing(false);
        setActiveStage(null);
        setStageMessage("");
        return;
      }
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "拆解简历失败，请检查模型配置后重试。",
        );
      }
      setParsing(false);
      setActiveStage(null);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const updateClaim = (
    tempId: string,
    patch: Partial<ImportedClaimDraft>,
  ) => {
    setDraftClaims((prev) =>
      prev.map((item) =>
        item.temp_id === tempId ? { ...item, ...patch } : item,
      ),
    );
  };

  const handleCommit = async () => {
    if (!preview) return;
    if (commitMode === "ledger_only" && selectedCount === 0) {
      setErrorMsg("请至少勾选 1 条经历 Claim，或切换为同步生成主简历。");
      return;
    }

    setCommitting(true);
    setErrorMsg(null);
    try {
      const result = await api.commitResumeImport({
        mode: commitMode,
        source_label: preview.source_label,
        claims: draftClaims.map((c) => ({
          temp_id: c.temp_id,
          selected: c.selected,
          category: c.category,
          tags: c.tags,
          source_fact: c.source_fact,
          candidate_wording: c.candidate_wording,
          responsibility_level: c.responsibility_level,
          verification_status: c.verification_status,
          allowed_uses: c.allowed_uses,
          boundary: c.boundary,
          risk_notes: c.risk_notes,
          duplicate_of_claim_id: c.duplicate_of_claim_id,
          duplicate_action: c.duplicate_action,
        })),
        resume_title: resumeTitle.trim() || preview.suggested_title || "导入主简历",
        target_role: targetRole.trim() || preview.suggested_target_role,
        template_id: templateId,
        resume_draft:
          commitMode === "ledger_and_resume" ? preview.resume_draft : null,
      });
      await onCompleted?.(result);
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "写入工作区失败，请重试。",
      );
    } finally {
      setCommitting(false);
    }
  };

  const handleGoSettings = () => {
    onOpenChange(false);
    navigate("/settings");
  };

  const stageIndex = activeStage
    ? STAGE_ORDER.findIndex((s) => s.key === activeStage)
    : -1;

  const isConfigured = Boolean(aiConfig?.configured);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-4xl flex-col gap-0 overflow-hidden p-0">
        {/* Header */}
        <DialogHeader className="border-b border-border-hairline px-6 py-4">
          <div className="flex items-center gap-2.5 pr-6">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-brand-soft text-accent-text">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-[16px]">
                AI 导入既有简历并拆解入库
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-[12px]">
                上传或粘贴现有简历，经 AI 结构化拆解与数字核验后，由你自主决定仅入账本或同步生成关联主简历。
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {configLoading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-[13px] text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent-text" />
              <span>正在检查大模型 API 配置...</span>
            </div>
          ) : configError ? (
            <div className="bow-grouped-card mx-auto my-6 max-w-xl p-6 text-center">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-negative-soft text-negative">
                <AlertCircle className="h-5 w-5" />
              </div>
              <h3 className="text-[15px] font-semibold text-ink">
                检查大模型配置失败
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">
                {configError}
              </p>
              <div className="mt-5 flex items-center justify-center gap-2.5">
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  关闭
                </Button>
                <Button variant="default" onClick={handleRetryConfig}>
                  重试检测
                </Button>
              </div>
            </div>
          ) : !isConfigured ? (
            /* Prerequisite Gate: LLM API Required */
            <div className="bow-grouped-card mx-auto my-6 max-w-xl p-6 text-center">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-warning-soft text-warning">
                <Settings className="h-5 w-5" />
              </div>
              <h3 className="text-[15px] font-semibold text-ink">
                请先配置大模型 API
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">
                AI 简历拆解需要调用你在本地配置的大模型接口（支持 Magpie 本地网关、DeepSeek、通义千问或任意 OpenAI 兼容服务）。请先在设置页填写 Base URL 与模型名称。
              </p>
              <div className="mt-5 flex items-center justify-center gap-2.5">
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  暂不导入
                </Button>
                <Button variant="default" onClick={handleGoSettings}>
                  <Settings className="h-4 w-4" />
                  前往设置配置 API
                </Button>
              </div>
            </div>
          ) : !preview ? (
            /* Step 1: Input & Streaming Progress */
            <div className="space-y-4">
              {/* Transparent AI & Privacy Notice */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border-hairline bg-surface-muted/70 px-3.5 py-2.5 text-[12px] text-ink-secondary">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-positive" />
                  <span>
                    当前模型：
                    <strong className="font-semibold text-ink">
                      {aiConfig?.model}
                    </strong>
                    {aiConfig?.redact_pii
                      ? " · 已开启本地隐私脱敏（发送前遮蔽手机号与邮箱，返回后自动还原）"
                      : " · 隐私脱敏当前已关闭，可在设置页开启"}
                  </span>
                </div>
                <Badge variant="muted">预览确认前不写入数据库</Badge>
              </div>

              {/* Input Mode Switch */}
              <div className="flex items-center justify-between gap-3">
                <SegmentedControl
                  ariaLabel="简历导入方式"
                  value={inputTab}
                  disabled={parsing}
                  onValueChange={(next) => {
                    setInputTab(next);
                    setErrorMsg(null);
                  }}
                  options={[
                    { value: "file", label: "上传文件" },
                    { value: "paste", label: "粘贴文本" },
                  ]}
                />
                <span className="text-[11px] text-ink-muted">
                  支持 .pdf / .docx / .html / .md / .txt（≤ 5 MB）
                </span>
              </div>

              {inputTab === "file" ? (
                <div className="bow-grouped-card p-5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_EXTENSIONS}
                    className="hidden"
                    aria-label="选择简历文件"
                    onChange={(e) =>
                      handleFilePick(e.target.files?.[0] ?? null)
                    }
                  />
                  <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-border-strong bg-surface-muted/40 px-4 py-8 text-center">
                    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-brand-soft text-accent-text">
                      <FileUp className="h-5 w-5" />
                    </div>
                    {selectedFile ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-center gap-2 text-[13px] font-medium text-ink">
                          <FileText className="h-4 w-4 text-accent-text" />
                          <span>{selectedFile.name}</span>
                          <span className="text-[11px] text-ink-muted">
                            ({(selectedFile.size / 1024).toFixed(1)} KB)
                          </span>
                        </div>
                        <div className="flex items-center justify-center gap-2 pt-1">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={parsing}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            重新选择文件
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={parsing}
                            onClick={() => setSelectedFile(null)}
                          >
                            <X className="h-3.5 w-3.5" />
                            清除
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[13px] font-medium text-ink">
                          选择你已有的简历文件开始 AI 拆解
                        </p>
                        <p className="text-[12px] text-ink-muted">
                          支持可选文字版 PDF、Word (.docx)、HTML、Markdown 或 TXT；纯图片扫描件 PDF 请先复制文字后切换「粘贴文本」。
                        </p>
                        <div className="pt-2">
                          <Button
                            type="button"
                            variant="tinted"
                            size="sm"
                            disabled={parsing}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Upload className="h-3.5 w-3.5" />
                            选择本地简历文件
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="resume-import-paste-input"
                    className="block text-[12px] font-medium text-ink-secondary"
                  >
                    粘贴简历全文
                  </label>
                  <Textarea
                    id="resume-import-paste-input"
                    aria-label="粘贴简历全文"
                    rows={10}
                    disabled={parsing}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="直接粘贴你现有简历的纯文本或 Markdown 内容（建议包含基本信息、教育背景、实习/项目经历与专业技能）..."
                    className="font-sans text-[13px] leading-relaxed"
                  />
                  <div className="flex items-center justify-between text-[11px] text-ink-muted">
                    <span>系统将自动保留原文数字边界，禁止模型虚构指标。</span>
                    <span>已输入 {pastedText.trim().length} 字</span>
                  </div>
                </div>
              )}

              {/* SSE Stage Progress Bar */}
              {parsing && (
                <div
                  role="status"
                  aria-live="polite"
                  className="bow-grouped-card space-y-3 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
                      <Loader2 className="h-4 w-4 animate-spin text-accent-text" />
                      <span>{stageMessage || "正在解析简历..."}</span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={handleCancelParse}
                    >
                      取消解析
                    </Button>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {STAGE_ORDER.map((step, idx) => {
                      const done = stageIndex > idx;
                      const current = stageIndex === idx;
                      return (
                        <div
                          key={step.key}
                          className={cn(
                            "flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                            done
                              ? "border-positive/30 bg-positive-soft text-positive"
                              : current
                                ? "border-brand/30 bg-brand-soft text-accent-text"
                                : "border-border-hairline bg-surface-muted/50 text-ink-muted",
                          )}
                        >
                          {done ? (
                            <Check className="h-3 w-3 shrink-0" />
                          ) : current ? (
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-full bg-ink-muted/40" />
                          )}
                          <span className="truncate">{step.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[10px] border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-[12px] text-negative"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          ) : (
            /* Step 2: Review Extracted Claims + Explicit Commit Mode Choice */
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="bow-grouped-card grid grid-cols-2 gap-3 p-3.5 sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-ink-muted">识别候选人 / 岗位</div>
                  <div className="mt-0.5 truncate text-[13px] font-semibold text-ink">
                    {preview.profile.name || "未识别姓名"}
                    {preview.suggested_target_role
                      ? ` · ${preview.suggested_target_role}`
                      : ""}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-ink-muted">拆解经历 Claim</div>
                  <div className="mt-0.5 text-[13px] font-semibold text-ink">
                    已勾选 {selectedCount} / {draftClaims.length} 条
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-ink-muted">账本查重</div>
                  <div className="mt-0.5 text-[13px] font-semibold text-ink">
                    {duplicateCount > 0 ? `${duplicateCount} 条疑似重复` : "无重复冲突"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-ink-muted">数字防捏造核验</div>
                  <div
                    className={cn(
                      "mt-0.5 text-[13px] font-semibold",
                      driftCount > 0 ? "text-negative" : "text-positive",
                    )}
                  >
                    {driftCount > 0 ? `${driftCount} 条需核对` : "全部与原文一致"}
                  </div>
                </div>
              </div>

              {/* Warnings Banner */}
              {preview.warnings.length > 0 && (
                <div className="space-y-1 rounded-[10px] border border-warning/35 bg-warning-soft px-3.5 py-2.5 text-[12px] text-ink">
                  {preview.warnings.map((warn, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                      <span>{warn}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Editable Claim Drafts */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[13px] font-semibold text-ink">
                    拆解出的事实主张（默认标记为「待确认」，支持勾选与行内微调）
                  </h3>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        setDraftClaims((prev) =>
                          prev.map((c) => ({ ...c, selected: true })),
                        )
                      }
                    >
                      全选
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        setDraftClaims((prev) =>
                          prev.map((c) => ({ ...c, selected: false })),
                        )
                      }
                    >
                      全不选
                    </Button>
                  </div>
                </div>

                {draftClaims.length === 0 ? (
                  <div className="bow-grouped-card p-5 text-center text-[13px] text-ink-muted">
                    本次未拆出独立经历 Claim；若仅需导入基础排版结构，可选择下方「生成已关联主简历」。
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {draftClaims.map((claim, idx) => (
                      <div
                        key={claim.temp_id}
                        className={cn(
                          "bow-grouped-card space-y-2.5 p-3.5 transition-opacity",
                          !claim.selected && "opacity-60",
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-ink">
                            <input
                              type="checkbox"
                              checked={claim.selected}
                              onChange={(e) =>
                                updateClaim(claim.temp_id, {
                                  selected: e.target.checked,
                                })
                              }
                              className="h-4 w-4 rounded accent-brand"
                            />
                            <span>#{idx + 1}</span>
                            <span className="font-mono text-[11px] font-normal text-ink-muted">
                              {claim.temp_id}
                            </span>
                          </label>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Select
                              value={claim.category}
                              onValueChange={(val) =>
                                updateClaim(claim.temp_id, { category: val })
                              }
                            >
                              <SelectTrigger className="h-7 w-[108px] text-[11px]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {CATEGORY_OPTIONS.map((opt) => (
                                  <SelectItem key={opt} value={opt}>
                                    {opt}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            <Select
                              value={claim.responsibility_level}
                              onValueChange={(val) =>
                                updateClaim(claim.temp_id, {
                                  responsibility_level: val as ResponsibilityLevel,
                                })
                              }
                            >
                              <SelectTrigger className="h-7 w-[124px] text-[11px]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {RESPONSIBILITY_OPTIONS.map((opt) => (
                                  <SelectItem key={opt} value={opt}>
                                    {opt}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            <Select
                              value={claim.verification_status}
                              onValueChange={(val) =>
                                updateClaim(claim.temp_id, {
                                  verification_status: val as VerificationStatus,
                                })
                              }
                            >
                              <SelectTrigger className="h-7 w-[92px] text-[11px]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {VERIFICATION_OPTIONS.map((opt) => (
                                  <SelectItem key={opt} value={opt}>
                                    {opt}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        {claim.drifted_metrics.length > 0 && (
                          <div className="flex items-center gap-1.5 rounded-[8px] bg-negative-soft px-2.5 py-1.5 text-[11px] text-negative">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              原文未见数字：{claim.drifted_metrics.join("、")}，请核实后修改。
                            </span>
                          </div>
                        )}

                        {claim.duplicate_of_claim_id && (
                          <div className="space-y-1.5 rounded-[8px] bg-warning-soft px-2.5 py-1.5 text-[11px] text-ink">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                疑似重复（匹配 {claim.duplicate_of_claim_id}
                                {claim.duplicate_of_status
                                  ? ` · 当前状态：${claim.duplicate_of_status}`
                                  : ""}
                                ，相似度 {Math.round(claim.duplicate_similarity * 100)}%）
                              </span>
                              <Select
                                value={claim.duplicate_action}
                                onValueChange={(val) =>
                                  updateClaim(claim.temp_id, {
                                    duplicate_action: val as DuplicateAction,
                                  })
                                }
                              >
                                <SelectTrigger className="h-7 w-[176px] text-[11px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="skip">
                                    跳过并复用现有 Claim
                                  </SelectItem>
                                  <SelectItem value="overwrite">
                                    覆盖更新现有 Claim
                                  </SelectItem>
                                  <SelectItem value="create">
                                    仍新建为独立 Claim
                                  </SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            {claim.duplicate_action === "overwrite" &&
                              claim.duplicate_of_status === "已确认" &&
                              claim.verification_status !== "已确认" && (
                                <div className="text-[11px] text-negative">
                                  注意：覆盖会将原「已确认」Claim 降级为「{claim.verification_status}」并清空上次核验日期，需重新核验后才能通过终稿导出门禁。
                                </div>
                              )}
                          </div>
                        )}

                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-ink-muted">
                              候选对外口径（用于简历展示）
                            </label>
                            <Textarea
                              rows={2}
                              value={claim.candidate_wording}
                              onChange={(e) =>
                                updateClaim(claim.temp_id, {
                                  candidate_wording: e.target.value,
                                })
                              }
                              className="text-[12px]"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-ink-muted">
                              源事实记录（用于面试核验）
                            </label>
                            <Textarea
                              rows={2}
                              value={claim.source_fact}
                              onChange={(e) =>
                                updateClaim(claim.temp_id, {
                                  source_fact: e.target.value,
                                })
                              }
                              className="text-[12px]"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-ink-muted">
                            个人职责边界（区分主导、负责与参与范围）
                          </label>
                          <Input
                            aria-label="个人职责边界"
                            value={claim.boundary}
                            onChange={(e) =>
                              updateClaim(claim.temp_id, {
                                boundary: e.target.value,
                              })
                            }
                            placeholder="例如：负责后端检索接口设计与实现，不含底层模型训练"
                            className="h-8 text-[12px]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Explicit Two-Mode Choice (Radiogroup) */}
              <div className="space-y-2.5 pt-1">
                <h3 className="text-[13px] font-semibold text-ink">
                  选择本次入库方式
                </h3>
                <div
                  role="radiogroup"
                  aria-label="选择入库方式"
                  className="grid gap-2.5 sm:grid-cols-2"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={commitMode === "ledger_only"}
                    onClick={() => setCommitMode("ledger_only")}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-[12px] border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
                      commitMode === "ledger_only"
                        ? "border-brand bg-brand-soft"
                        : "border-border-hairline bg-surface hover:bg-surface-muted/60",
                    )}
                  >
                    <CheckCircle2
                      className={cn(
                        "mt-0.5 h-4 w-4 shrink-0",
                        commitMode === "ledger_only"
                          ? "text-accent-text"
                          : "text-ink-muted",
                      )}
                    />
                    <div className="space-y-0.5">
                      <div className="text-[13px] font-semibold text-ink">
                        仅拆入事实账本
                      </div>
                      <div className="text-[11px] leading-relaxed text-ink-secondary">
                        只将上方勾选的经历沉淀进事实账本，不创建新简历，方便先逐条核验再按 JD 组装。
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={commitMode === "ledger_and_resume"}
                    onClick={() => setCommitMode("ledger_and_resume")}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-[12px] border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
                      commitMode === "ledger_and_resume"
                        ? "border-brand bg-brand-soft"
                        : "border-border-hairline bg-surface hover:bg-surface-muted/60",
                    )}
                  >
                    <CheckCircle2
                      className={cn(
                        "mt-0.5 h-4 w-4 shrink-0",
                        commitMode === "ledger_and_resume"
                          ? "text-accent-text"
                          : "text-ink-muted",
                      )}
                    />
                    <div className="space-y-0.5">
                      <div className="text-[13px] font-semibold text-ink">
                        拆入事实账本 + 生成已关联主简历
                      </div>
                      <div className="text-[11px] leading-relaxed text-ink-secondary">
                        同时在简历工作室生成一份自动绑定好 `claim_id` 的主简历并创建初始快照，开箱可预览排版。
                      </div>
                    </div>
                  </button>
                </div>

                {commitMode === "ledger_and_resume" && (
                  <div className="bow-grouped-card grid gap-3 p-3.5 sm:grid-cols-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="import-resume-title"
                        className="block text-[11px] font-medium text-ink-muted"
                      >
                        新主简历标题
                      </label>
                      <Input
                        id="import-resume-title"
                        aria-label="新主简历标题"
                        value={resumeTitle}
                        onChange={(e) => setResumeTitle(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="import-target-role"
                        className="block text-[11px] font-medium text-ink-muted"
                      >
                        目标岗位
                      </label>
                      <Input
                        id="import-target-role"
                        aria-label="目标岗位"
                        value={targetRole}
                        onChange={(e) => setTargetRole(e.target.value)}
                        placeholder="如 AI 全栈应用开发工程师"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-medium text-ink-muted">
                        初始排版模板
                      </label>
                      <Select value={templateId} onValueChange={setTemplateId}>
                        <SelectTrigger className="h-9 text-[12px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {templates.length > 0 ? (
                            templates.map((tpl) => (
                              <SelectItem key={tpl.id} value={tpl.id}>
                                {tpl.name}
                              </SelectItem>
                            ))
                          ) : (
                            <SelectItem value="asu-default">
                              ASu 单栏高密度
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[10px] border border-negative/30 bg-negative-soft px-3.5 py-2.5 text-[12px] text-negative"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {isConfigured && (
          <DialogFooter className="border-t border-border-hairline px-6 py-3.5">
            {!preview ? (
              <div className="flex w-full items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                >
                  关闭
                </Button>
                <Button
                  type="button"
                  variant="default"
                  disabled={parsing}
                  onClick={() => void handleStartParse()}
                >
                  {parsing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      正在 AI 拆解...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      开始 AI 拆解
                    </>
                  )}
                </Button>
              </div>
            ) : (
              <div className="flex w-full items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={committing}
                  onClick={() => {
                    setPreview(null);
                    setErrorMsg(null);
                  }}
                >
                  <ArrowLeft className="h-4 w-4" />
                  返回重新导入
                </Button>
                <Button
                  type="button"
                  variant="default"
                  disabled={committing}
                  onClick={() => void handleCommit()}
                >
                  {committing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      正在写入工作区...
                    </>
                  ) : commitMode === "ledger_and_resume" ? (
                    "确认入库并生成主简历"
                  ) : (
                    "确认仅写入事实账本"
                  )}
                </Button>
              </div>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
