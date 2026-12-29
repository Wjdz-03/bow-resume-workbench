import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  HelpCircle,
  History,
  Lightbulb,
  Loader2,
  MessageSquareCode,
  MessageSquarePlus,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { BowRibbonIcon } from "@/components/ui/bow-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type {
  AiInterviewStartRequest,
  ClaimAssessment,
  ClaimAssessmentStatus,
  FeedbackPolicy,
  InterviewMode,
  InterviewSessionRecord,
  JdCapabilityStatus,
  JobMatchRecord,
  PredictedPriority,
} from "@/types/api";

const MODE_LABELS: Record<InterviewMode, string> = {
  predict: "Predict 预测",
  grill: "Grill 模拟",
  retry: "Retry 复练",
};

const CLAIM_STATUS_META: Record<
  ClaimAssessmentStatus,
  { label: string; badge: BadgeProps["variant"]; dot: string }
> = {
  verified: { label: "已验证", badge: "success", dot: "bg-positive" },
  partial: { label: "部分验证", badge: "warning", dot: "bg-warning" },
  unverified: { label: "未验证", badge: "danger", dot: "bg-negative" },
  contradictory: { label: "存在矛盾", badge: "danger", dot: "bg-negative" },
  not_covered: { label: "未覆盖", badge: "muted", dot: "bg-ink-faint" },
};

const JD_STATUS_BADGE: Record<JdCapabilityStatus, BadgeProps["variant"]> = {
  有证据: "success",
  部分证据: "warning",
  无证据: "danger",
  待确认: "muted",
};

const PRIORITY_META: Record<
  PredictedPriority,
  { label: string; badge: BadgeProps["variant"] }
> = {
  high: { label: "高概率必问", badge: "danger" },
  supplement: { label: "补充深挖", badge: "info" },
  pressure: { label: "压力反事实", badge: "warning" },
};

const ROUND_PRESETS = ["技术面", "二面深挖", "HR 初筛", "主管压力面"];

export function InterviewPage() {
  const { sessionId } = useParams<{ sessionId?: string }>();
  const navigate = useNavigate();

  const workspaceMode = useWorkspaceStore((s) => s.mode);
  const initialized = useWorkspaceStore((s) => s.initialized);
  const switchingMode = useWorkspaceStore((s) => s.switchingMode);
  const resumes = useWorkspaceStore((s) => s.resumes);
  const claims = useWorkspaceStore((s) => s.claims);

  const [sessions, setSessions] = useState<InterviewSessionRecord[]>([]);
  const [matches, setMatches] = useState<JobMatchRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(sessionId ?? null);
  const [loadingList, setLoadingList] = useState(true);
  const [showNewForm, setShowNewForm] = useState(false);
  const [activeTab, setActiveTab] = useState<"stage" | "review">("stage");

  // New session form state
  const [formResumeId, setFormResumeId] = useState<string>("");
  const [formMatchId, setFormMatchId] = useState<string>("__none__");
  const [formMode, setFormMode] = useState<InterviewMode>("grill");
  const [formRound, setFormRound] = useState<string>("技术面");
  const [formFeedback, setFormFeedback] = useState<FeedbackPolicy>("immediate");
  const [formBudget, setFormBudget] = useState<number>(8);
  const [formFocusNotes, setFormFocusNotes] = useState<string>("");

  // Active turn & streaming state
  const [answerDraft, setAnswerDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamStage, setStreamStage] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<{
    text: string;
    studioResumeId?: string;
  } | null>(null);
  const [pushingClaimId, setPushingClaimId] = useState<string | null>(null);
  const [expandedClaimId, setExpandedClaimId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const answerInputRef = useRef<HTMLTextAreaElement | null>(null);

  const claimsById = useMemo(
    () => Object.fromEntries(claims.map((c) => [c.id, c])),
    [claims],
  );
  const resumesById = useMemo(
    () => Object.fromEntries(resumes.map((r) => [r.id, r])),
    [resumes],
  );

  useEffect(() => {
    if (!formResumeId && resumes.length > 0) {
      setFormResumeId(resumes[0].id);
    }
  }, [resumes, formResumeId]);

  const sessionIdRef = useRef<string | undefined>(sessionId);
  sessionIdRef.current = sessionId;

  const loadWorkspaceInterviews = useCallback(async () => {
    setLoadingList(true);
    setErrorMsg(null);
    try {
      const [list, matchList] = await Promise.all([
        api.getInterviews(),
        api.getMatches().catch(() => [] as JobMatchRecord[]),
      ]);
      setSessions(list);
      setMatches(matchList);
      const urlSid = sessionIdRef.current;
      if (urlSid && list.some((s) => s.id === urlSid)) {
        setSelectedId(urlSid);
        setShowNewForm(false);
      } else if (list.length > 0) {
        setSelectedId((prev) =>
          prev && list.some((s) => s.id === prev) ? prev : list[0].id,
        );
        setShowNewForm(false);
      } else {
        setSelectedId(null);
        setShowNewForm(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载面试会话失败");
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!initialized || switchingMode) return;
    void loadWorkspaceInterviews();
  }, [initialized, switchingMode, workspaceMode, loadWorkspaceInterviews]);

  useEffect(() => {
    if (sessionId && sessions.some((s) => s.id === sessionId)) {
      setSelectedId(sessionId);
    }
  }, [sessionId, sessions]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) ?? null,
    [sessions, selectedId],
  );

  // Auto-select Review tab when opening a completed session with a review report
  useEffect(() => {
    if (!activeSession) return;
    if (
      activeSession.status === "completed" &&
      activeSession.mode !== "predict" &&
      activeSession.review_report
    ) {
      setActiveTab("review");
    } else {
      setActiveTab("stage");
    }
  }, [activeSession?.id]);

  const upsertSessionInList = useCallback(
    (updated: InterviewSessionRecord) => {
      setSessions((prev) => {
        const idx = prev.findIndex((item) => item.id === updated.id);
        if (idx === -1) return [updated, ...prev];
        const next = [...prev];
        next[idx] = updated;
        return next;
      });
      setSelectedId(updated.id);
      setShowNewForm(false);
    },
    [],
  );

  const handleStartSession = async (overrideReq?: Partial<AiInterviewStartRequest>) => {
    const targetResumeId = overrideReq?.resume_id || formResumeId || resumes[0]?.id;
    if (!targetResumeId) {
      setErrorMsg("请先在「简历工作室」创建至少一份简历后再开始模拟面试。");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStreaming(true);
    setStreamStage("正在初始化面试契约...");
    setErrorMsg(null);
    setNoticeMsg(null);

    const payload: AiInterviewStartRequest = {
      resume_id: targetResumeId,
      match_id:
        overrideReq?.match_id !== undefined
          ? overrideReq.match_id
          : formMatchId === "__none__"
            ? null
            : formMatchId,
      mode: overrideReq?.mode ?? formMode,
      round: overrideReq?.round ?? formRound,
      duration_minutes: overrideReq?.duration_minutes ?? 30,
      question_budget: overrideReq?.question_budget ?? formBudget,
      max_followups_per_claim: overrideReq?.max_followups_per_claim ?? 3,
      feedback_policy: overrideReq?.feedback_policy ?? formFeedback,
      hint_policy: "on_request",
      focus_notes: overrideReq?.focus_notes ?? formFocusNotes,
      source_session_id: overrideReq?.source_session_id ?? null,
      target_claim_ids: overrideReq?.target_claim_ids ?? [],
    };

    try {
      let created: InterviewSessionRecord | null = null;
      await api.streamInterviewStart(
        payload,
        (evt) => {
          if (evt.event === "progress") {
            setStreamStage(evt.data.message);
          } else if (evt.event === "final") {
            created = evt.data.session;
          } else if (evt.event === "error") {
            throw new Error(evt.data.message);
          }
        },
        controller.signal,
      );
      if (created) {
        const rec = created as InterviewSessionRecord;
        upsertSessionInList(rec);
        setActiveTab("stage");
        setAnswerDraft("");
        navigate(`/interview/${encodeURIComponent(rec.id)}`, { replace: true });
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorMsg(err instanceof Error ? err.message : "启动面试失败");
      }
    } finally {
      setStreaming(false);
      setStreamStage("");
    }
  };

  const handleSubmitTurn = async (action: "answer" | "hint") => {
    if (!activeSession) return;
    if (action === "answer" && !answerDraft.trim()) {
      setErrorMsg("请先输入你的回答再提交。");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStreaming(true);
    setStreamStage(
      action === "hint"
        ? "正在生成答题结构提示..."
        : "正在基于事实账本评估回答并决定下一步追问...",
    );
    setErrorMsg(null);
    setNoticeMsg(null);

    try {
      let updated: InterviewSessionRecord | null = null;
      await api.streamInterviewTurn(
        activeSession.id,
        { action, answer: action === "answer" ? answerDraft.trim() : "" },
        (evt) => {
          if (evt.event === "progress") {
            setStreamStage(evt.data.message);
          } else if (evt.event === "final") {
            updated = evt.data.session;
          } else if (evt.event === "error") {
            throw new Error(evt.data.message);
          }
        },
        controller.signal,
      );
      if (updated) {
        const rec = updated as InterviewSessionRecord;
        upsertSessionInList(rec);
        if (action === "answer") {
          setAnswerDraft("");
          if (rec.status === "completed" && rec.review_report) {
            setActiveTab("review");
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorMsg(err instanceof Error ? err.message : "提交失败");
      }
    } finally {
      setStreaming(false);
      setStreamStage("");
    }
  };

  const handleGenerateReview = async () => {
    if (!activeSession) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStreaming(true);
    setStreamStage("正在基于真实问答证据生成复盘报告...");
    setErrorMsg(null);

    try {
      let updated: InterviewSessionRecord | null = null;
      await api.streamInterviewReview(
        activeSession.id,
        (evt) => {
          if (evt.event === "progress") {
            setStreamStage(evt.data.message);
          } else if (evt.event === "final") {
            updated = evt.data.session;
          } else if (evt.event === "error") {
            throw new Error(evt.data.message);
          }
        },
        controller.signal,
      );
      if (updated) {
        upsertSessionInList(updated);
        setActiveTab("review");
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorMsg(err instanceof Error ? err.message : "生成复盘失败");
      }
    } finally {
      setStreaming(false);
      setStreamStage("");
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await api.deleteInterview(id);
      setSessions((prev) => {
        const rest = prev.filter((item) => item.id !== id);
        if (selectedId === id) {
          setSelectedId(rest[0]?.id ?? null);
          if (rest.length === 0) setShowNewForm(true);
        }
        return rest;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "删除会话失败");
    }
  };

  const handlePushRiskComment = async (claimId: string) => {
    if (!activeSession) return;
    setPushingClaimId(claimId);
    setErrorMsg(null);
    try {
      const res = await api.pushInterviewComment(activeSession.id, {
        claim_id: claimId,
      });
      setNoticeMsg({
        text: `已写入简历画布批注（定位节点：${res.node_id}），可前往工作室一键 AI 改写或核实口径。`,
        studioResumeId: res.resume_id,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "推送批注失败");
    } finally {
      setPushingClaimId(null);
    }
  };

  const handleLaunchRetryFromSession = async (
    source: InterviewSessionRecord,
    explicitClaimIds?: string[],
  ) => {
    const weakIds =
      explicitClaimIds && explicitClaimIds.length > 0
        ? explicitClaimIds
        : Object.values(source.claim_assessments)
            .filter((a) =>
              a.status === "partial" ||
              a.status === "unverified" ||
              a.status === "contradictory",
            )
            .map((a) => a.claim_id);

    await handleStartSession({
      resume_id: source.resume_id,
      match_id: source.match_id,
      mode: "retry",
      round: `${source.contract.round} · 弱项复练`,
      feedback_policy: "immediate",
      question_budget: Math.max(3, Math.min(8, weakIds.length * 2 || 4)),
      source_session_id: source.id,
      target_claim_ids: weakIds,
    });
  };

  const assessmentList = useMemo<ClaimAssessment[]>(() => {
    if (!activeSession) return [];
    const queue = activeSession.contract.claim_queue;
    const seen = new Set<string>();
    const ordered: ClaimAssessment[] = [];
    for (const cid of queue) {
      const item = activeSession.claim_assessments[cid];
      if (item) {
        ordered.push(item);
        seen.add(cid);
      }
    }
    for (const item of Object.values(activeSession.claim_assessments)) {
      if (!seen.has(item.claim_id)) ordered.push(item);
    }
    return ordered;
  }, [activeSession]);

  const weakCount = useMemo(
    () =>
      assessmentList.filter(
        (a) =>
          a.status === "partial" ||
          a.status === "unverified" ||
          a.status === "contradictory",
      ).length,
    [assessmentList],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 px-5 py-6 lg:px-7">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BowRibbonIcon className="h-6 w-6" />
            <h1 className="text-[24px] font-bold tracking-tight text-ink">
              模拟面试追问室
            </h1>
            <Badge variant="brand">LangGraph 断点续面</Badge>
          </div>
          <p className="text-[13px] text-ink-muted">
            基于事实账本与目标 JD 锁定评分契约 · 支持 Predict 预测、Grill 一次一问深挖、证据复盘与 Retry 变体复练
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={loadingList || streaming}
            onClick={() => void loadWorkspaceInterviews()}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loadingList && "animate-spin")} />
            <span>刷新会话</span>
          </Button>
          <Button
            size="sm"
            disabled={streaming}
            onClick={() => {
              setShowNewForm(true);
              setErrorMsg(null);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建面试</span>
          </Button>
        </div>
      </div>

      {/* Feedback Banners */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[11px] border border-negative-border bg-negative-soft px-4 py-2.5 text-xs text-negative"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs underline cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      {noticeMsg && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[11px] border border-positive-border bg-positive-soft px-4 py-2.5 text-xs text-positive">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{noticeMsg.text}</span>
          </div>
          {noticeMsg.studioResumeId && (
            <Link
              to={`/studio/${encodeURIComponent(noticeMsg.studioResumeId)}`}
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              <span>前往简历工作室处理</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      )}

      {/* 3-Column Interview Workbench */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[270px_minmax(0,1fr)_316px]">
        {/* Left Sidebar: Session History */}
        <aside className="flex flex-col rounded-[16px] border border-border-hairline bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
              <History className="h-4 w-4 text-brand" />
              <span>面试会话记录</span>
            </div>
            <Badge variant="secondary" className="tabular-nums">
              {sessions.length}
            </Badge>
          </div>

          {loadingList ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>加载中...</span>
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-[11px] border border-dashed border-border-control bg-surface-muted/60 px-3 py-8 text-center text-xs text-ink-muted">
              暂无历史面试记录，可在右侧配置参数后直接开始。
            </div>
          ) : (
            <div className="space-y-2">
              {sessions.map((item) => {
                const selected = !showNewForm && item.id === selectedId;
                const resumeTitle =
                  resumesById[item.resume_id]?.title ?? item.resume_id;
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedId(item.id);
                      setShowNewForm(false);
                      setErrorMsg(null);
                      navigate(`/interview/${encodeURIComponent(item.id)}`, {
                        replace: true,
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(item.id);
                        setShowNewForm(false);
                      }
                    }}
                    className={cn(
                      "group rounded-[11px] border p-3 text-left transition-colors cursor-pointer",
                      selected
                        ? "border-brand-border bg-brand-soft"
                        : "border-border-hairline bg-surface-raised/70 hover:border-border-control hover:bg-surface-active",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={
                              item.mode === "retry"
                                ? "warning"
                                : item.mode === "predict"
                                  ? "info"
                                  : "brand"
                            }
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {MODE_LABELS[item.mode]}
                          </Badge>
                          <Badge
                            variant={
                              item.status === "active" ? "success" : "secondary"
                            }
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {item.status === "active" ? "进行中" : "已完成"}
                          </Badge>
                        </div>
                        <div className="mt-1.5 truncate text-[13px] font-semibold text-ink">
                          {item.contract.role} · {item.contract.round}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                          {resumeTitle}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`删除会话 ${item.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteSession(item.id);
                        }}
                        className="rounded p-1 text-ink-faint opacity-0 transition-opacity hover:bg-negative-soft hover:text-negative group-hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-ink-faint tabular-nums">
                      <span>
                        {item.mode === "predict"
                          ? `${item.predicted_questions.length} 道预测题`
                          : `已答 ${item.turns.length}/${item.contract.question_budget} 轮`}
                      </span>
                      {item.checkpoint_ready && (
                        <span className="font-medium text-positive">断点就绪</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Center Main Stage: Setup Form OR Predict / Grill / Review View */}
        <section className="min-w-0 space-y-4">
          {showNewForm || !activeSession ? (
            <div className="rounded-[16px] border border-border-hairline bg-surface p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border-hairline pb-4">
                <div className="flex items-center gap-2">
                  <MessageSquareCode className="h-5 w-5 text-brand" />
                  <h2 className="text-[17px] font-semibold text-ink">
                    配置新的面试契约
                  </h2>
                </div>
                {activeSession && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setShowNewForm(false)}
                  >
                    返回当前会话
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    目标简历（考察素材来源）
                  </label>
                  <Select value={formResumeId} onValueChange={setFormResumeId}>
                    <SelectTrigger aria-label="选择目标简历">
                      <SelectValue placeholder="请选择一份简历" />
                    </SelectTrigger>
                    <SelectContent>
                      {resumes.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    关联 JD 匹配（可选，优先考核心必备项）
                  </label>
                  <Select value={formMatchId} onValueChange={setFormMatchId}>
                    <SelectTrigger aria-label="选择关联 JD">
                      <SelectValue placeholder="不绑定 JD（仅按简历追问）" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">不绑定 JD（仅按简历与账本）</SelectItem>
                      {matches.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.company || "未命名公司"} · {m.role || "目标岗位"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    训练模式
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: "grill" as InterviewMode,
                          title: "Grill 模拟追问",
                          desc: "一次一问 + 断点续面",
                        },
                        {
                          id: "predict" as InterviewMode,
                          title: "Predict 预测题库",
                          desc: "JD 能力矩阵 + 高概率题单",
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFormMode(opt.id)}
                        className={cn(
                          "rounded-[10px] border p-3 text-left transition-colors cursor-pointer",
                          formMode === opt.id
                            ? "border-brand-border bg-brand-soft"
                            : "border-border-hairline bg-surface-raised hover:border-border-control",
                        )}
                      >
                        <div className="text-xs font-semibold text-ink">
                          {opt.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-ink-muted">
                          {opt.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-ink-secondary">
                    面试轮次
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ROUND_PRESETS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setFormRound(r)}
                        className={cn(
                          "rounded-[8px] border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                          formRound === r
                            ? "border-brand-border bg-brand-soft text-brand"
                            : "border-border-control bg-surface-raised text-ink-secondary hover:bg-surface-active",
                        )}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <Input
                    value={formRound}
                    onChange={(e) => setFormRound(e.target.value)}
                    placeholder="或输入自定义轮次（如：后端一面）"
                    className="h-8 text-xs"
                  />
                </div>

                {formMode !== "predict" && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-ink-secondary">
                        反馈节奏
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setFormFeedback("immediate")}
                          className={cn(
                            "rounded-[9px] border px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                            formFeedback === "immediate"
                              ? "border-brand-border bg-brand-soft text-ink"
                              : "border-border-hairline bg-surface-raised text-ink-secondary",
                          )}
                        >
                          <div className="font-semibold">边练边评（推荐）</div>
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            每题后显示证据短评与缺口
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormFeedback("deferred")}
                          className={cn(
                            "rounded-[9px] border px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                            formFeedback === "deferred"
                              ? "border-brand-border bg-brand-soft text-ink"
                              : "border-border-hairline bg-surface-raised text-ink-secondary",
                          )}
                        >
                          <div className="font-semibold">真实模拟</div>
                          <div className="mt-0.5 text-[11px] text-ink-muted">
                            静默记账，结束后统一复盘
                          </div>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-ink-secondary">
                        总题数预算
                      </label>
                      <div className="flex items-center gap-2">
                        {[6, 8, 10, 12].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setFormBudget(n)}
                            className={cn(
                              "h-9 flex-1 rounded-[8px] border text-xs font-semibold tabular-nums transition-colors cursor-pointer",
                              formBudget === n
                                ? "border-brand-border bg-brand-soft text-brand"
                                : "border-border-control bg-surface-raised text-ink-secondary hover:bg-surface-active",
                            )}
                          >
                            {n} 题
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="mt-4 space-y-1.5">
                <label className="text-xs font-semibold text-ink-secondary">
                  自定义侧重（可选）
                </label>
                <Input
                  value={formFocusNotes}
                  onChange={(e) => setFormFocusNotes(e.target.value)}
                  placeholder="例如：重点深挖 RAG 检索重排与异步状态机幂等设计，少问前端细节..."
                />
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border-hairline pt-4">
                <p className="text-xs text-ink-muted">
                  调用「设置」页配置的 Magpie / OpenAI 兼容模型；对话断点实时写入本地{" "}
                  <code className="font-mono text-ink-secondary">checkpoints.db</code>
                </p>
                <Button
                  disabled={streaming || !formResumeId}
                  onClick={() => void handleStartSession()}
                >
                  {streaming ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  <span>
                    {streaming
                      ? streamStage || "正在启动..."
                      : formMode === "predict"
                        ? "生成面试预测清单"
                        : "开始模拟追问"}
                  </span>
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Session Top Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border-hairline bg-surface px-4 py-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="brand">{MODE_LABELS[activeSession.mode]}</Badge>
                    <h2 className="truncate text-[15px] font-semibold text-ink">
                      {activeSession.contract.role} · {activeSession.contract.round}
                    </h2>
                    {activeSession.checkpoint_ready && (
                      <Badge variant="success" className="text-[11px]">
                        <ShieldCheck className="h-3 w-3" />
                        <span>LangGraph 断点已保护</span>
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted tabular-nums">
                    <span>
                      简历：{resumesById[activeSession.resume_id]?.title ?? activeSession.resume_id}
                    </span>
                    {activeSession.mode !== "predict" && (
                      <span>
                        进度：{activeSession.turns.length} / {activeSession.contract.question_budget} 轮
                      </span>
                    )}
                    <span>
                      反馈：{activeSession.contract.feedback_policy === "immediate" ? "边练边评" : "真实模拟"}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeSession.mode !== "predict" && (
                    <div className="inline-flex rounded-[8px] border border-border-hairline bg-surface-muted p-0.5">
                      <button
                        type="button"
                        onClick={() => setActiveTab("stage")}
                        className={cn(
                          "rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                          activeTab === "stage"
                            ? "bg-surface-active text-ink"
                            : "text-ink-muted hover:text-ink",
                        )}
                      >
                        追问实况 ({activeSession.turns.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("review")}
                        className={cn(
                          "rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                          activeTab === "review"
                            ? "bg-surface-active text-ink"
                            : "text-ink-muted hover:text-ink",
                        )}
                      >
                        证据复盘
                      </button>
                    </div>
                  )}

                  {activeSession.mode !== "predict" &&
                    activeSession.status === "active" && (
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={streaming}
                        onClick={() => void handleGenerateReview()}
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" />
                        <span>提前结束并复盘</span>
                      </Button>
                    )}

                  {weakCount > 0 && activeSession.status === "completed" && (
                    <Button
                      size="xs"
                      disabled={streaming}
                      onClick={() => void handleLaunchRetryFromSession(activeSession)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>一键发起弱项复练</span>
                    </Button>
                  )}
                </div>
              </div>

              {/* Streaming Status Bar */}
              {streaming && (
                <div className="flex items-center gap-2 rounded-[11px] border border-info-border bg-info-soft px-4 py-2.5 text-xs font-medium text-info">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span>{streamStage || "模型思考中..."}</span>
                </div>
              )}

              {/* === PREDICT MODE VIEW === */}
              {activeSession.mode === "predict" ? (
                <div className="space-y-4">
                  {activeSession.jd_matrix.length > 0 && (
                    <div className="rounded-[14px] border border-border-hairline bg-surface p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-[14px] font-semibold text-ink">
                          JD 能力—简历证据矩阵
                        </h3>
                        <Button
                          size="xs"
                          disabled={streaming}
                          onClick={() =>
                            void handleStartSession({
                              resume_id: activeSession.resume_id,
                              match_id: activeSession.match_id,
                              mode: "grill",
                              round: activeSession.contract.round,
                            })
                          }
                        >
                          <Play className="h-3 w-3" />
                          <span>以此配置直接开始模拟追问</span>
                        </Button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-border-hairline text-ink-muted">
                              <th className="py-2 pr-3 font-medium">岗位能力</th>
                              <th className="py-2 pr-3 font-medium">简历证据</th>
                              <th className="py-2 pr-3 font-medium">状态</th>
                              <th className="py-2 font-medium">面试考察动作</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border-rule">
                            {activeSession.jd_matrix.map((row, i) => (
                              <tr key={`${row.capability}-${i}`}>
                                <td className="py-2.5 pr-3 font-medium text-ink">
                                  {row.capability}
                                </td>
                                <td className="py-2.5 pr-3 text-ink-secondary">
                                  {row.resume_evidence}
                                </td>
                                <td className="py-2.5 pr-3">
                                  <Badge variant={JD_STATUS_BADGE[row.status]}>
                                    {row.status}
                                  </Badge>
                                </td>
                                <td className="py-2.5 text-ink-muted">
                                  {row.interview_action}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="space-y-3">
                    {activeSession.predicted_questions.map((pq, idx) => {
                      const pm = PRIORITY_META[pq.priority] ?? PRIORITY_META.high;
                      return (
                        <article
                          key={pq.id}
                          className="rounded-[14px] border border-border-hairline bg-surface p-4"
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-brand">
                                Q{idx + 1}
                              </span>
                              <Badge variant={pm.badge}>{pm.label}</Badge>
                              <Badge variant="secondary">{pq.claim_type}</Badge>
                              <span className="font-mono text-[11px] text-ink-muted">
                                {pq.claim_id}
                              </span>
                            </div>
                            <span className="text-[11px] text-ink-muted">
                              来源：{pq.source}
                            </span>
                          </div>
                          <p className="text-[14px] font-semibold leading-relaxed text-ink">
                            {pq.question}
                          </p>
                          <div className="mt-3 grid grid-cols-1 gap-2.5 rounded-[10px] border border-border-rule bg-surface-raised/70 p-3 text-xs md:grid-cols-2">
                            <div>
                              <div className="font-semibold text-ink-secondary">
                                考察意图
                              </div>
                              <p className="mt-0.5 text-ink-muted">
                                {pq.intent || "核验真实职责与实现深度"}
                              </p>
                              {pq.followup && (
                                <div className="mt-2">
                                  <span className="font-semibold text-warning">
                                    下一层追问：
                                  </span>
                                  <span className="text-ink-secondary">
                                    {pq.followup}
                                  </span>
                                </div>
                              )}
                            </div>
                            <div>
                              <div className="font-semibold text-ink-secondary">
                                回答应覆盖的真实事实
                              </div>
                              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-muted">
                                {pq.must_cover.map((m, i) => (
                                  <li key={i}>{m}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ) : activeTab === "review" ? (
                /* === EVIDENCE REVIEW TAB === */
                <div className="space-y-4">
                  {!activeSession.review_report ? (
                    <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-border-control bg-surface px-6 py-12 text-center">
                      <ClipboardCheck className="mb-2 h-6 w-6 text-ink-muted" />
                      <p className="text-sm font-semibold text-ink">
                        尚未生成本轮证据复盘报告
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        你可以继续完成追问，或随时点击下方按钮基于当前已答证据提前复盘。
                      </p>
                      <Button
                        size="sm"
                        className="mt-4"
                        disabled={streaming}
                        onClick={() => void handleGenerateReview()}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>立即生成证据复盘</span>
                      </Button>
                    </div>
                  ) : (
                    <>
                      {/* Scope Card (explicitly no fake percentage score) */}
                      <div className="rounded-[14px] border border-border-hairline bg-surface p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <ClipboardCheck className="h-5 w-5 text-brand" />
                            <h3 className="text-[16px] font-semibold text-ink">
                              Resume Mastery Review（证据复盘）
                            </h3>
                          </div>
                          <Badge variant="info">纯证据判定 · 无虚构总分</Badge>
                        </div>
                        <p className="mt-2.5 text-[13px] leading-relaxed text-ink-secondary">
                          {activeSession.review_report.scope_summary}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2 text-xs">
                          <Badge variant="success">
                            已验证 {activeSession.review_report.verified_items.length}
                          </Badge>
                          <Badge variant="warning">
                            部分验证 {activeSession.review_report.partial_items.length}
                          </Badge>
                          <Badge variant="danger">
                            未验证 / 矛盾 {activeSession.review_report.risk_items.length}
                          </Badge>
                          <Badge variant="muted">
                            未覆盖 {activeSession.review_report.uncovered_claim_ids.length}
                          </Badge>
                        </div>
                      </div>

                      {/* Risk & Contradictory Items */}
                      {activeSession.review_report.risk_items.length > 0 && (
                        <div className="space-y-2.5 rounded-[14px] border border-negative-border bg-surface p-4">
                          <h4 className="flex items-center gap-1.5 text-[14px] font-semibold text-negative">
                            <Ban className="h-4 w-4" />
                            <span>未验证 / 存在矛盾（高风险项）</span>
                          </h4>
                          {activeSession.review_report.risk_items.map((item) => (
                            <div
                              key={item.claim_id}
                              className="rounded-[11px] border border-negative-border/80 bg-negative-soft/60 p-3.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-negative">
                                    {item.claim_id}
                                  </span>
                                  <Badge variant="danger">{item.action_advice}</Badge>
                                </div>
                                <Button
                                  variant="outline"
                                  size="xs"
                                  disabled={pushingClaimId === item.claim_id}
                                  onClick={() => void handlePushRiskComment(item.claim_id)}
                                >
                                  <MessageSquarePlus className="h-3 w-3" />
                                  <span>推回简历批注</span>
                                </Button>
                              </div>
                              <p className="mt-1.5 text-xs font-medium text-ink">
                                {item.source_label}
                              </p>
                              {item.contradictions.length > 0 && (
                                <p className="mt-1 text-xs text-negative">
                                  矛盾依据：{item.contradictions.join("；")}
                                </p>
                              )}
                              {item.missing.length > 0 && (
                                <p className="mt-1 text-xs text-ink-secondary">
                                  缺失证据：{item.missing.join("；")}
                                </p>
                              )}
                              <p className="mt-1.5 text-xs text-ink-muted">
                                下一步：{item.next_step}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Partial Items */}
                      {activeSession.review_report.partial_items.length > 0 && (
                        <div className="space-y-2.5 rounded-[14px] border border-warning-border bg-surface p-4">
                          <h4 className="flex items-center gap-1.5 text-[14px] font-semibold text-warning">
                            <AlertTriangle className="h-4 w-4" />
                            <span>部分验证（需补齐细节或变体复练）</span>
                          </h4>
                          {activeSession.review_report.partial_items.map((item) => (
                            <div
                              key={item.claim_id}
                              className="rounded-[11px] border border-warning-border/80 bg-warning-soft/60 p-3.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-warning">
                                    {item.claim_id}
                                  </span>
                                  <Badge variant="warning">{item.action_advice}</Badge>
                                </div>
                                <Button
                                  variant="outline"
                                  size="xs"
                                  disabled={pushingClaimId === item.claim_id}
                                  onClick={() => void handlePushRiskComment(item.claim_id)}
                                >
                                  <MessageSquarePlus className="h-3 w-3" />
                                  <span>推回简历批注</span>
                                </Button>
                              </div>
                              <p className="mt-1.5 text-xs font-medium text-ink">
                                {item.source_label}
                              </p>
                              <p className="mt-1 text-xs text-ink-secondary">
                                已有证据：{item.evidence_summary}
                              </p>
                              {item.missing.length > 0 && (
                                <p className="mt-1 text-xs text-warning">
                                  仍缺：{item.missing.join("；")}
                                </p>
                              )}
                              <p className="mt-1.5 text-xs text-ink-muted">
                                下一步：{item.next_step}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Verified Items */}
                      {activeSession.review_report.verified_items.length > 0 && (
                        <div className="space-y-2 rounded-[14px] border border-positive-border bg-surface p-4">
                          <h4 className="flex items-center gap-1.5 text-[14px] font-semibold text-positive">
                            <CheckCircle2 className="h-4 w-4" />
                            <span>已验证 Claim</span>
                          </h4>
                          {activeSession.review_report.verified_items.map((item) => (
                            <div
                              key={item.claim_id}
                              className="rounded-[10px] border border-positive-border/70 bg-positive-soft/60 p-3 text-xs"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-positive">
                                  {item.claim_id}
                                </span>
                                <span className="font-medium text-ink">
                                  {item.source_label}
                                </span>
                              </div>
                              <p className="mt-1 text-ink-secondary">
                                回答证据：{item.evidence_summary}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Priority Actions & Next-Layer Traps & Retry Queue */}
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="rounded-[14px] border border-border-hairline bg-surface p-4">
                          <h4 className="text-[13px] font-semibold text-ink">
                            面试前优先级行动清单
                          </h4>
                          <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-ink-secondary">
                            {activeSession.review_report.priority_actions.map(
                              (act, i) => (
                                <li key={i}>{act}</li>
                              ),
                            )}
                          </ol>
                          {activeSession.review_report.next_layer_traps.length >
                            0 && (
                            <div className="mt-3 border-t border-border-rule pt-3">
                              <div className="text-xs font-semibold text-warning">
                                再追两层最容易暴露的问题
                              </div>
                              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-ink-muted">
                                {activeSession.review_report.next_layer_traps.map(
                                  (trap, i) => (
                                    <li key={i}>{trap}</li>
                                  ),
                                )}
                              </ul>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col justify-between rounded-[14px] border border-brand-border bg-surface p-4">
                          <div>
                            <h4 className="text-[13px] font-semibold text-ink">
                              弱项复练队列（Retry Queue）
                            </h4>
                            {activeSession.review_report.retry_queue.length ===
                            0 ? (
                              <p className="mt-2 text-xs text-positive">
                                当前已覆盖的 Claim 均已通过验证，暂无待复练弱项。
                              </p>
                            ) : (
                              <div className="mt-2 space-y-2">
                                {activeSession.review_report.retry_queue.map(
                                  (rq) => (
                                    <div
                                      key={rq.claim_id}
                                      className="rounded-[9px] border border-border-hairline bg-surface-raised p-2.5 text-xs"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono font-semibold text-brand">
                                          {rq.claim_id}
                                        </span>
                                        <Badge variant="warning" className="text-[10px]">
                                          {rq.recommended_angle}
                                        </Badge>
                                      </div>
                                      <p className="mt-1 text-ink-muted">
                                        {rq.reason}
                                      </p>
                                    </div>
                                  ),
                                )}
                              </div>
                            )}
                          </div>

                          {activeSession.review_report.retry_queue.length > 0 && (
                            <Button
                              className="mt-4 w-full"
                              size="sm"
                              disabled={streaming}
                              onClick={() =>
                                void handleLaunchRetryFromSession(
                                  activeSession,
                                  activeSession.review_report!.retry_queue.map(
                                    (q) => q.claim_id,
                                  ),
                                )
                              }
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>一键发起弱项复练（变体/反事实）</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                /* === GRILL / RETRY LIVE Q&A TIMELINE === */
                <div className="space-y-4">
                  {/* Completed Turns */}
                  {activeSession.turns.map((turn) => {
                    const meta =
                      CLAIM_STATUS_META[turn.assessment_status] ??
                      CLAIM_STATUS_META.partial;
                    const showFeedback =
                      activeSession.contract.feedback_policy === "immediate" ||
                      activeSession.status === "completed";
                    return (
                      <div
                        key={`${turn.question_id}-${turn.turn_index}`}
                        className="space-y-3 rounded-[14px] border border-border-hairline bg-surface p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-brand">
                              第 {turn.turn_index} 轮
                            </span>
                            <Badge variant="secondary">{turn.claim_type}</Badge>
                            {turn.angle && (
                              <Badge variant="info">{turn.angle}</Badge>
                            )}
                            <span className="font-mono text-[11px] text-ink-muted">
                              {turn.claim_id}
                            </span>
                          </div>
                          {showFeedback && (
                            <Badge variant={meta.badge}>{meta.label}</Badge>
                          )}
                        </div>

                        {/* Interviewer Question */}
                        <div className="rounded-[10px] border border-border-rule bg-surface-raised px-3.5 py-2.5 text-[13px] font-medium leading-relaxed text-ink">
                          <span className="mr-1.5 font-semibold text-brand">
                            面试官：
                          </span>
                          {turn.question}
                        </div>

                        {/* Candidate Answer */}
                        <div className="rounded-[10px] border border-border-hairline bg-surface-muted/70 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-secondary">
                          <span className="mr-1.5 font-semibold text-ink">
                            你的回答：
                          </span>
                          {turn.answer}
                        </div>

                        {/* Evidence Feedback (Immediate mode or after completion) */}
                        {showFeedback && (
                          <div className="space-y-1.5 rounded-[10px] border border-border-rule bg-surface-raised/60 px-3.5 py-2.5 text-xs">
                            {turn.feedback && (
                              <p className="font-medium text-ink">
                                证据评语：{turn.feedback}
                              </p>
                            )}
                            {turn.retry_delta && (
                              <p className="font-medium text-positive">
                                复练增量：{turn.retry_delta}
                              </p>
                            )}
                            {turn.evidence_found.length > 0 && (
                              <p className="text-positive">
                                已覆盖：{turn.evidence_found.join("；")}
                              </p>
                            )}
                            {turn.missing.length > 0 && (
                              <p className="text-warning">
                                仍缺：{turn.missing.join("；")}
                              </p>
                            )}
                            {turn.contradictions.length > 0 && (
                              <p className="text-negative">
                                矛盾冲突：{turn.contradictions.join("；")}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Active Pending Question Composer */}
                  {activeSession.status === "active" &&
                  activeSession.pending_question ? (
                    <div className="rounded-[16px] border border-brand-border bg-surface p-5">
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="brand">
                            {activeSession.pending_question.is_retry_variant
                              ? "复练变体题"
                              : activeSession.pending_question.is_followup
                                ? "深挖追问"
                                : "当前问题"}
                          </Badge>
                          <Badge variant="secondary">
                            {activeSession.pending_question.claim_type}
                          </Badge>
                          {activeSession.pending_question.angle && (
                            <Badge variant="info">
                              {activeSession.pending_question.angle}
                            </Badge>
                          )}
                          <span className="font-mono text-xs text-ink-muted">
                            {activeSession.pending_question.claim_id}
                          </span>
                        </div>
                        <span className="flex items-center gap-1 text-[11px] text-ink-muted">
                          <Clock className="h-3 w-3" />
                          <span>一次一问 · 随时可暂停续面</span>
                        </span>
                      </div>

                      <p className="text-[15px] font-semibold leading-relaxed text-ink">
                        {activeSession.pending_question.question}
                      </p>

                      {activeSession.pending_question.hints_given.length > 0 && (
                        <div className="mt-3 space-y-1.5 rounded-[10px] border border-info-border bg-info-soft/70 p-3 text-xs text-info">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <Lightbulb className="h-3.5 w-3.5" />
                            <span>答题结构提示（仅提供拆解思路，不编造事实）</span>
                          </div>
                          {activeSession.pending_question.hints_given.map(
                            (h, idx) => (
                              <p key={idx} className="leading-relaxed text-ink">
                                {h}
                              </p>
                            ),
                          )}
                        </div>
                      )}

                      <div className="mt-4 space-y-2.5">
                        <Textarea
                          ref={answerInputRef}
                          value={answerDraft}
                          disabled={streaming}
                          onChange={(e) => setAnswerDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (
                              (e.ctrlKey || e.metaKey) &&
                              e.key === "Enter" &&
                              !streaming
                            ) {
                              e.preventDefault();
                              void handleSubmitTurn("answer");
                            }
                          }}
                          placeholder="像真实面试一样用自己的话作答：说明原始问题、你的具体动作、关键代码/数据流、口径依据与取舍代价（Ctrl+Enter 快速提交）..."
                          className="min-h-[120px]"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={
                              streaming ||
                              activeSession.contract.hint_policy === "none"
                            }
                            onClick={() => void handleSubmitTurn("hint")}
                          >
                            <HelpCircle className="h-3.5 w-3.5" />
                            <span>答题结构提示</span>
                          </Button>

                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={streaming || !answerDraft.trim()}
                              onClick={() => void handleSubmitTurn("answer")}
                            >
                              {streaming ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )}
                              <span>提交回答</span>
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    activeSession.status === "completed" && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-positive-border bg-positive-soft/60 px-4 py-3 text-xs text-positive">
                        <span className="font-medium">
                          本轮模拟追问已收尾，所有问答与证据已归档。
                        </span>
                        <Button
                          size="xs"
                          onClick={() => setActiveTab("review")}
                        >
                          查看完整证据复盘
                        </Button>
                      </div>
                    )
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {/* Right Sidebar: Live Claim Verification Ledger */}
        <aside className="flex flex-col rounded-[16px] border border-border-hairline bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
              <BookOpen className="h-4 w-4 text-brand" />
              <span>Claim 验证账本</span>
            </div>
            <Badge variant="secondary" className="tabular-nums">
              {assessmentList.length} 条
            </Badge>
          </div>

          {!activeSession ? (
            <div className="rounded-[11px] border border-dashed border-border-control bg-surface-muted/60 px-3 py-8 text-center text-xs text-ink-muted">
              启动或选中一场面试后，此处将实时追踪每条简历 Claim 的证据验证状态与缺口。
            </div>
          ) : (
            <div className="space-y-2.5">
              {assessmentList.map((item) => {
                const meta =
                  CLAIM_STATUS_META[item.status] ??
                  CLAIM_STATUS_META.not_covered;
                const isExpanded = expandedClaimId === item.claim_id;
                const ledgerClaim = claimsById[item.claim_id];
                const isWeak =
                  item.status === "partial" ||
                  item.status === "unverified" ||
                  item.status === "contradictory";

                return (
                  <div
                    key={item.claim_id}
                    className="rounded-[11px] border border-border-hairline bg-surface-raised/70 p-3 text-xs transition-colors hover:border-border-control"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedClaimId((prev) =>
                          prev === item.claim_id ? null : item.claim_id,
                        )
                      }
                      className="flex w-full items-start justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)}
                          />
                          <span className="truncate font-mono font-semibold text-ink">
                            {item.claim_id}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-ink-muted">
                          {item.source_label}
                        </p>
                      </div>
                      <Badge variant={meta.badge} className="shrink-0 text-[10px]">
                        {meta.label}
                      </Badge>
                    </button>

                    {item.retry_delta && (
                      <p className="mt-1.5 rounded-[6px] border border-positive-border/60 bg-positive-soft px-2 py-1 text-[11px] text-positive">
                        {item.retry_delta}
                      </p>
                    )}

                    {isExpanded && (
                      <div className="mt-2.5 space-y-2 border-t border-border-rule pt-2.5 text-[11px]">
                        {ledgerClaim && (
                          <div className="space-y-1 rounded-[7px] bg-surface-muted/80 p-2">
                            <div className="font-semibold text-ink-secondary">
                              账本源事实与个人边界
                            </div>
                            <p className="leading-relaxed text-ink-muted">
                              {ledgerClaim.source_fact}
                            </p>
                            {ledgerClaim.boundary && (
                              <p className="text-ink-faint">
                                边界：{ledgerClaim.boundary}
                              </p>
                            )}
                          </div>
                        )}

                        {item.evidence_found.length > 0 && (
                          <div>
                            <div className="font-semibold text-positive">
                              本轮已验证证据
                            </div>
                            <ul className="mt-0.5 list-disc pl-3.5 text-ink-secondary">
                              {item.evidence_found.map((e, i) => (
                                <li key={i}>{e}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {item.missing.length > 0 && (
                          <div>
                            <div className="font-semibold text-warning">
                              仍缺证据
                            </div>
                            <ul className="mt-0.5 list-disc pl-3.5 text-ink-secondary">
                              {item.missing.map((m, i) => (
                                <li key={i}>{m}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {item.contradictions.length > 0 && (
                          <div>
                            <div className="font-semibold text-negative">
                              矛盾风险
                            </div>
                            <ul className="mt-0.5 list-disc pl-3.5 text-negative">
                              {item.contradictions.map((c, i) => (
                                <li key={i}>{c}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {isWeak && (
                          <Button
                            variant="outline"
                            size="xs"
                            className="w-full"
                            disabled={pushingClaimId === item.claim_id}
                            onClick={() => void handlePushRiskComment(item.claim_id)}
                          >
                            <MessageSquarePlus className="h-3 w-3" />
                            <span>推回简历批注</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
