import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  FilePlus2,
  GitBranch,
  Loader2,
  Plus,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  XCircle,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { BowRibbonIcon } from "@/components/ui/bow-icon";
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { AUDIENCE_LABELS, generateNodeId } from "@/lib/previewProtocol";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type {
  ClaimRecord,
  DeriveEdition,
  HardRequirementStatus,
  JobMatchRecord,
  MatchVerdict,
  MatrixMatchStatus,
  RequirementImportance,
} from "@/types/api";

const VERDICT_OPTIONS: MatchVerdict[] = [
  "建议投递",
  "补充材料后投递",
  "谨慎投递",
  "暂不建议投递",
  "待评估",
];

const VERDICT_BADGE: Record<MatchVerdict, BadgeProps["variant"]> = {
  建议投递: "success",
  补充材料后投递: "warning",
  谨慎投递: "warning",
  暂不建议投递: "danger",
  待评估: "muted",
};

const HARD_STATUS_OPTIONS: HardRequirementStatus[] = [
  "已满足",
  "未满足",
  "待确认",
];

const HARD_STATUS_BADGE: Record<HardRequirementStatus, BadgeProps["variant"]> = {
  已满足: "success",
  未满足: "danger",
  待确认: "warning",
};

const MATRIX_STATUS_OPTIONS: MatrixMatchStatus[] = [
  "已匹配",
  "表达缺口",
  "证据不足",
  "真实缺口",
  "待确认",
];

const MATRIX_STATUS_STYLE: Record<
  MatrixMatchStatus,
  { badge: BadgeProps["variant"]; pill: string; border: string }
> = {
  已匹配: {
    badge: "success",
    pill: "border-positive-border bg-positive-soft text-positive",
    border: "border-positive-border/60",
  },
  表达缺口: {
    badge: "warning",
    pill: "border-warning-border bg-warning-soft text-warning",
    border: "border-warning-border/75",
  },
  证据不足: {
    badge: "info",
    pill: "border-info-border bg-info-soft text-info",
    border: "border-info-border/70",
  },
  真实缺口: {
    badge: "danger",
    pill: "border-negative-border bg-negative-soft text-negative",
    border: "border-negative-border/70",
  },
  待确认: {
    badge: "muted",
    pill: "border-border-control bg-surface-muted text-ink-secondary",
    border: "border-border-hairline",
  },
};

const IMPORTANCE_OPTIONS: RequirementImportance[] = [
  "核心必备",
  "重要加分",
  "一般参考",
];

const EDITION_CARDS: Array<{
  value: DeriveEdition;
  title: string;
  desc: string;
  badge?: string;
}> = [
  {
    value: "dual",
    title: "双版配对（-hr + -tech）",
    desc: "同时生成互相关联的 HR 初筛版与技术面版，自动开启配对口径一致性校验。",
    badge: "推荐",
  },
  {
    value: "hr",
    title: "HR 初筛版（-hr）",
    desc: "面向 HR 快速筛选，优先突出匹配结果与岗位关键词。",
  },
  {
    value: "tech",
    title: "技术面版（-tech）",
    desc: "面向技术面试官，保留深入架构取舍、验证手段与个人边界。",
  },
  {
    value: "general",
    title: "通用定制版",
    desc: "基于母本生成单份针对该 JD 排序与挂批注的通用简历。",
  },
];

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function ClaimMultiSelect({
  selectedIds,
  claims,
  onChange,
}: {
  selectedIds: string[];
  claims: ClaimRecord[];
  onChange: (nextIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return claims;
    return claims.filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        c.source_fact.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [claims, query]);

  const toggle = (cid: string) => {
    if (selectedIds.includes(cid)) {
      onChange(selectedIds.filter((id) => id !== cid));
    } else {
      onChange([...selectedIds, cid]);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex flex-wrap items-center gap-1 rounded-[7px] border border-border-control bg-surface-muted px-2 py-1 text-left text-xs text-ink-secondary transition-colors hover:border-brand-border hover:text-ink cursor-pointer"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-brand" />
          {selectedIds.length === 0 ? (
            <span className="text-ink-muted">关联账本 Claim</span>
          ) : (
            selectedIds.map((cid) => {
              const found = claims.find((c) => c.id === cid);
              return (
                <span
                  key={cid}
                  className={cn(
                    "rounded px-1.5 py-0.5 font-mono text-[11px]",
                    found?.verification_status === "已确认"
                      ? "bg-positive-soft text-positive"
                      : "bg-warning-soft text-warning",
                  )}
                >
                  {cid}
                </span>
              );
            })
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2 p-3" align="start">
        <div className="text-xs font-semibold text-ink">
          选择关联的事实账本 Claim（可多选）
        </div>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索 Claim 编号、事实或标签..."
          className="h-8 text-xs"
        />
        <div className="max-h-52 space-y-1 overflow-y-auto">
          {filtered.map((claim) => {
            const checked = selectedIds.includes(claim.id);
            return (
              <button
                key={claim.id}
                type="button"
                onClick={() => toggle(claim.id)}
                className={cn(
                  "flex w-full items-start gap-2 rounded-[7px] border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer",
                  checked
                    ? "border-brand-border bg-brand-soft"
                    : "border-border-hairline bg-surface-raised hover:bg-surface-active",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                    checked
                      ? "border-brand bg-brand text-white"
                      : "border-border-control bg-surface-muted",
                  )}
                >
                  {checked && <Check className="h-3 w-3" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-brand">
                      {claim.id}
                    </span>
                    <Badge
                      variant={
                        claim.verification_status === "已确认"
                          ? "success"
                          : "warning"
                      }
                      className="px-1.5 py-0 text-[10px]"
                    >
                      {claim.verification_status}
                    </Badge>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-ink-secondary">
                    {claim.source_fact}
                  </p>
                </div>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <p className="py-4 text-center text-xs text-ink-muted">
              暂无匹配的 Claim 记录
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function MatchesPage() {
  const { matchId } = useParams<{ matchId?: string }>();
  const navigate = useNavigate();

  const workspaceMode = useWorkspaceStore((s) => s.mode);
  const initialized = useWorkspaceStore((s) => s.initialized);
  const switchingMode = useWorkspaceStore((s) => s.switchingMode);
  const claims = useWorkspaceStore((s) => s.claims);
  const resumes = useWorkspaceStore((s) => s.resumes);
  const fetchResumes = useWorkspaceStore((s) => s.fetchResumes);

  const [matches, setMatches] = useState<JobMatchRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listQuery, setListQuery] = useState("");
  const [draft, setDraft] = useState<JobMatchRecord | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState<MatrixMatchStatus | "ALL">("ALL");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // AI Match Streaming State
  const [analyzing, setAnalyzing] = useState(false);
  const [aiStage, setAiStage] = useState("");
  const [aiWarnings, setAiWarnings] = useState<string[]>([]);
  const [aiSourceResumeId, setAiSourceResumeId] = useState<string>("");
  const abortRef = useRef<AbortController | null>(null);

  // Create Dialog State
  const [createOpen, setCreateOpen] = useState(false);
  const [newCompany, setNewCompany] = useState("");
  const [newRole, setNewRole] = useState("");
  const [newCapturedAt, setNewCapturedAt] = useState(() => todayIso());
  const [newJdText, setNewJdText] = useState("");
  const [creating, setCreating] = useState(false);

  // Derive Resume Dialog State
  const [deriveOpen, setDeriveOpen] = useState(false);
  const [deriveSourceId, setDeriveSourceId] = useState("");
  const [deriveEdition, setDeriveEdition] = useState<DeriveEdition>("dual");
  const [derivePrefix, setDerivePrefix] = useState("");
  const [deriveAttachGaps, setDeriveAttachGaps] = useState(true);
  const [deriving, setDeriving] = useState(false);

  const defaultMotherResume = useMemo(
    () => resumes.find((r) => r.audience === "general") ?? resumes[0] ?? null,
    [resumes],
  );

  useEffect(() => {
    if (defaultMotherResume && !aiSourceResumeId) {
      setAiSourceResumeId(defaultMotherResume.id);
    }
  }, [defaultMotherResume, aiSourceResumeId]);

  const loadMatches = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const list = await api.getMatches();
      setMatches(list);
      return list;
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载 JD 匹配列表失败");
      return [];
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!initialized || switchingMode) return;
    abortRef.current?.abort();
    setDraft(null);
    setDirty(false);
    setAiWarnings([]);
    setNotice(null);
    void loadMatches();
  }, [initialized, switchingMode, workspaceMode, loadMatches]);

  // Keep active draft synced with route param matchId or first match.
  useEffect(() => {
    if (loadingList) return;
    if (matches.length === 0) {
      setDraft(null);
      return;
    }
    const target = matchId
      ? matches.find((m) => m.id === matchId) ?? matches[0]
      : matches[0];
    if (!target) return;
    if (matchId !== target.id) {
      navigate(`/matches/${target.id}`, { replace: true });
    }
    setDraft((prev) => {
      if (prev && prev.id === target.id && dirty) return prev;
      return structuredClone(target);
    });
    setStatusFilter("ALL");
  }, [loadingList, matches, matchId, navigate, dirty]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const filteredMatches = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    if (!q) return matches;
    return matches.filter(
      (m) =>
        m.company.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        m.verdict.toLowerCase().includes(q),
    );
  }, [matches, listQuery]);

  const statusCounts = useMemo(() => {
    const counts: Record<MatrixMatchStatus, number> = {
      已匹配: 0,
      表达缺口: 0,
      证据不足: 0,
      真实缺口: 0,
      待确认: 0,
    };
    for (const row of draft?.matrix ?? []) {
      counts[row.status] = (counts[row.status] ?? 0) + 1;
    }
    return counts;
  }, [draft?.matrix]);

  const visibleMatrixRows = useMemo(() => {
    if (!draft) return [];
    if (statusFilter === "ALL") return draft.matrix;
    return draft.matrix.filter((row) => row.status === statusFilter);
  }, [draft, statusFilter]);

  const derivedResumes = useMemo(() => {
    if (!draft) return [];
    return resumes.filter((r) => r.match_id === draft.id);
  }, [resumes, draft]);

  const updateDraft = (updater: (prev: JobMatchRecord) => JobMatchRecord) => {
    setDraft((prev) => (prev ? updater(prev) : prev));
    setDirty(true);
    setNotice(null);
  };

  const handleSaveDraft = async (): Promise<JobMatchRecord | null> => {
    if (!draft) return null;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.updateMatch(draft.id, {
        company: draft.company,
        role: draft.role,
        jd_text: draft.jd_text,
        captured_at: draft.captured_at ?? null,
        verdict: draft.verdict,
        hard_requirements: draft.hard_requirements,
        matrix: draft.matrix,
      });
      setMatches((prev) => prev.map((m) => (m.id === saved.id ? saved : m)));
      setDraft(structuredClone(saved));
      setDirty(false);
      setNotice("JD 匹配报告已保存。");
      return saved;
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存匹配报告失败");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMatch = async (id: string) => {
    setError(null);
    setNotice(null);
    try {
      await api.deleteMatch(id);
      const remaining = matches.filter((m) => m.id !== id);
      setMatches(remaining);
      setDirty(false);
      if (remaining.length > 0) {
        navigate(`/matches/${remaining[0].id}`, { replace: true });
      } else {
        setDraft(null);
        navigate("/matches", { replace: true });
      }
      void fetchResumes();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除匹配记录失败");
    }
  };

  const runAiAnalysis = async (params: {
    matchId?: string | null;
    company: string;
    role: string;
    jdText: string;
    capturedAt?: string | null;
  }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAnalyzing(true);
    setAiStage("正在连接大模型服务...");
    setAiWarnings([]);
    setError(null);
    setNotice(null);

    try {
      await api.streamJobMatchAnalysis(
        {
          match_id: params.matchId ?? null,
          company: params.company,
          role: params.role,
          jd_text: params.jdText,
          captured_at: params.capturedAt ?? null,
          source_resume_id: aiSourceResumeId || defaultMotherResume?.id || null,
        },
        (evt) => {
          if (evt.event === "stage") {
            setAiStage(evt.data.label);
          } else if (evt.event === "warning") {
            setAiWarnings((prev) => [...prev, evt.data.message]);
          } else if (evt.event === "result") {
            const saved = evt.data.match;
            setMatches((prev) => {
              const exists = prev.some((m) => m.id === saved.id);
              return exists
                ? prev.map((m) => (m.id === saved.id ? saved : m))
                : [saved, ...prev];
            });
            setDraft(structuredClone(saved));
            setDirty(false);
            setNotice(
              `AI 匹配分析完成（模型：${evt.data.model || "已配置模型"}），共拆解 ${saved.hard_requirements.length} 条硬性门槛与 ${saved.matrix.length} 条要求矩阵。`,
            );
            navigate(`/matches/${saved.id}`, { replace: true });
          } else if (evt.event === "error") {
            setError(evt.data.message);
          } else if (evt.event === "done") {
            setAiStage("");
          }
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "AI 匹配分析请求失败");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setAnalyzing(false);
    }
  };

  const handleCreateManualOrAi = async (withAi: boolean) => {
    if (!newCompany.trim() && !newRole.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const created = await api.createMatch({
        company: newCompany.trim(),
        role: newRole.trim(),
        jd_text: newJdText.trim(),
        captured_at: newCapturedAt.trim() || todayIso(),
        verdict: "待评估",
      });
      setMatches((prev) => [created, ...prev]);
      setDraft(structuredClone(created));
      setDirty(false);
      setCreateOpen(false);
      setNewCompany("");
      setNewRole("");
      setNewJdText("");
      navigate(`/matches/${created.id}`);

      if (withAi && created.jd_text.trim()) {
        await runAiAnalysis({
          matchId: created.id,
          company: created.company,
          role: created.role,
          jdText: created.jd_text,
          capturedAt: created.captured_at,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "新建 JD 匹配失败");
    } finally {
      setCreating(false);
    }
  };

  const openDeriveDialog = () => {
    if (!draft) return;
    const mother = defaultMotherResume;
    setDeriveSourceId(mother?.id ?? "");
    const candidateName = mother?.content.profile.name?.trim() || "候选人";
    const target = [draft.company.trim(), draft.role.trim()]
      .filter(Boolean)
      .join(" ");
    setDerivePrefix(target ? `${candidateName} · ${target}` : `${candidateName} · 定制简历`);
    setDeriveEdition("dual");
    setDeriveAttachGaps(true);
    setDeriveOpen(true);
  };

  const handleDeriveSubmit = async () => {
    if (!draft || !deriveSourceId) return;
    setDeriving(true);
    setError(null);
    try {
      // Save unsaved matrix edits before deriving so gap comments reflect latest state.
      if (dirty) {
        const saved = await handleSaveDraft();
        if (!saved) {
          setDeriving(false);
          return;
        }
      }
      const res = await api.deriveResumeFromMatch(draft.id, {
        source_resume_id: deriveSourceId,
        edition: deriveEdition,
        title_prefix: derivePrefix.trim() || null,
        attach_gap_comments: deriveAttachGaps,
      });
      await fetchResumes();
      setDeriveOpen(false);
      const first = res.created_resumes[0];
      if (first) {
        navigate(`/studio/${first.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "派生定制简历失败");
    } finally {
      setDeriving(false);
    }
  };

  const needsApiSetup =
    error !== null &&
    (error.includes("尚未配置") ||
      error.includes("无法连接到") ||
      error.includes("鉴权失败"));

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 px-5 py-6 lg:px-7">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-[24px] font-bold tracking-tight text-ink">
              JD 匹配台
            </h1>
            <BowRibbonIcon className="h-6 w-6" />
          </div>
          <p className="text-[13px] text-ink-muted">
            对照目标 JD 与事实账本拆解硬性门槛与 5 态证据矩阵（不给虚构总分），一键派生定制简历并自动挂载表达缺口批注
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => {
            setNewCapturedAt(todayIso());
            setCreateOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>新建 JD 匹配</span>
        </Button>
      </div>

      {/* Main Master-Detail Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[310px_minmax(0,1fr)]">
        {/* Left: Saved JD Matches List */}
        <aside className="flex flex-col gap-3 rounded-[16px] border border-border-hairline bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-brand" />
              <span className="text-[14px] font-semibold text-ink">
                目标岗位清单
              </span>
            </div>
            <Badge variant="outline" className="tabular-nums">
              {matches.length} 条
            </Badge>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <Input
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
              placeholder="搜索公司、岗位或结论..."
              className="h-9 pl-8 text-xs"
            />
          </div>

          <div className="max-h-[calc(100vh-290px)] space-y-2.5 overflow-y-auto pr-0.5">
            {loadingList ? (
              <div className="flex items-center justify-center py-10 text-xs text-ink-muted">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand" />
                <span>加载匹配记录...</span>
              </div>
            ) : filteredMatches.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-border-control bg-surface-muted/60 px-4 py-8 text-center">
                <Target className="mx-auto mb-2 h-5 w-5 text-ink-muted" />
                <p className="text-xs font-medium text-ink">暂无 JD 匹配记录</p>
                <p className="mt-1 text-[11px] text-ink-muted">
                  点击右上角「新建 JD 匹配」粘贴目标岗位描述开始分析。
                </p>
              </div>
            ) : (
              filteredMatches.map((item) => {
                const active = draft?.id === item.id;
                const matchedCnt = item.matrix.filter((r) => r.status === "已匹配").length;
                const gapCnt = item.matrix.filter((r) => r.status === "表达缺口").length;
                const linkedCount = resumes.filter((r) => r.match_id === item.id).length;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setDirty(false);
                      navigate(`/matches/${item.id}`);
                    }}
                    className={cn(
                      "w-full rounded-[12px] border p-3.5 text-left transition-colors cursor-pointer",
                      active
                        ? "border-brand-border bg-brand-soft/60"
                        : "border-border-hairline bg-surface-raised/65 hover:border-border-control hover:bg-surface-active/60",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-ink">
                          {item.company || "未填写公司"}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-ink-secondary">
                          {item.role || "未填写岗位"}
                        </div>
                      </div>
                      <Badge
                        variant={VERDICT_BADGE[item.verdict]}
                        className="shrink-0 text-[10px]"
                      >
                        {item.verdict}
                      </Badge>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-ink-muted">
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="text-positive">匹配 {matchedCnt}</span>
                        <span className="text-warning">表达缺口 {gapCnt}</span>
                        {linkedCount > 0 && (
                          <span className="text-info">已派生 {linkedCount}</span>
                        )}
                      </div>
                      {item.captured_at && (
                        <span className="font-mono text-[10px]">
                          {item.captured_at}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right: Active Match Analysis Workspace */}
        <div className="min-w-0 space-y-5">
          {!draft ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-[16px] border border-dashed border-border-control bg-surface p-10 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-[12px] border border-brand-border bg-brand-soft text-brand">
                <Target className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-ink">
                从一份目标 JD 开始精准匹配
              </h2>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-muted">
                粘贴真实招聘 JD，系统将对照事实账本拆解硬性门槛与 5 态证据矩阵，并支持一键派生双版简历、把「表达缺口」直接挂为画布批注。
              </p>
              <Button
                size="sm"
                className="mt-4"
                onClick={() => {
                  setNewCapturedAt(todayIso());
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新建第一份 JD 匹配</span>
              </Button>
            </div>
          ) : (
            <>
              {/* Top Meta & Primary Actions Card */}
              <section className="relative overflow-hidden rounded-[16px] border border-brand-border/55 bg-surface p-5">
                <BowRibbonIcon className="bow-desk-ornament pointer-events-none absolute -right-1.5 -top-1.5 h-10 w-10 rotate-12 opacity-90" />

                <div className="flex flex-wrap items-start justify-between gap-4 pr-8">
                  <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="space-y-1">
                      <label className="flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                        <Building2 className="h-3 w-3" />
                        <span>目标公司</span>
                      </label>
                      <Input
                        aria-label="目标公司"
                        value={draft.company}
                        onChange={(e) =>
                          updateDraft((p) => ({ ...p, company: e.target.value }))
                        }
                        placeholder="如：示例星云科技"
                        className="h-9 text-[13px] font-semibold"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                        <Target className="h-3 w-3" />
                        <span>目标岗位</span>
                      </label>
                      <Input
                        aria-label="目标岗位"
                        value={draft.role}
                        onChange={(e) =>
                          updateDraft((p) => ({ ...p, role: e.target.value }))
                        }
                        placeholder="如：AI 应用开发工程师"
                        className="h-9 text-[13px]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-ink-muted">
                        投递建议结论
                      </label>
                      <Select
                        value={draft.verdict}
                        onValueChange={(v) =>
                          updateDraft((p) => ({
                            ...p,
                            verdict: v as MatchVerdict,
                          }))
                        }
                      >
                        <SelectTrigger aria-label="投递建议结论" className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {VERDICT_OPTIONS.map((opt) => (
                            <SelectItem key={opt} value={opt}>
                              {opt}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                        <Calendar className="h-3 w-3" />
                        <span>JD 抓取日期</span>
                      </label>
                      <Input
                        aria-label="JD 抓取日期"
                        value={draft.captured_at ?? ""}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            captured_at: e.target.value,
                          }))
                        }
                        placeholder="YYYY-MM-DD"
                        className="h-9 font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* Action Toolbar */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border-hairline pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="indigo"
                      size="sm"
                      disabled={analyzing || !draft.jd_text.trim()}
                      onClick={() =>
                        void runAiAnalysis({
                          matchId: draft.id,
                          company: draft.company,
                          role: draft.role,
                          jdText: draft.jd_text,
                          capturedAt: draft.captured_at,
                        })
                      }
                    >
                      {analyzing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>{analyzing ? "AI 分析中..." : "AI 智能分析 JD"}</span>
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      disabled={resumes.length === 0}
                      onClick={openDeriveDialog}
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      <span>一键派生岗位简历</span>
                    </Button>

                    {resumes.length > 0 && (
                      <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                        <span className="hidden sm:inline">AI 参考简历：</span>
                        <Select
                          value={aiSourceResumeId || defaultMotherResume?.id || ""}
                          onValueChange={setAiSourceResumeId}
                        >
                          <SelectTrigger className="h-8 w-44 text-xs">
                            <SelectValue placeholder="选择参考简历" />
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
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving || !dirty}
                      onClick={() => void handleSaveDraft()}
                    >
                      {saving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      <span>{dirty ? "保存修改" : "已保存"}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="删除匹配记录"
                      title="删除此 JD 匹配记录"
                      className="border-negative-border/60 bg-negative-soft text-negative hover:bg-negative/25"
                      onClick={() => void handleDeleteMatch(draft.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Live SSE Stage / Warnings / Notice / Error */}
                {analyzing && aiStage && (
                  <div className="mt-3 flex items-center gap-2 rounded-[9px] border border-info-border bg-info-soft px-3.5 py-2 text-xs text-info">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span>{aiStage}</span>
                  </div>
                )}
                {aiWarnings.map((w, idx) => (
                  <div
                    key={`${w}-${idx}`}
                    className="mt-2.5 flex items-start gap-2 rounded-[9px] border border-warning-border bg-warning-soft px-3.5 py-2 text-xs text-warning"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
                {notice && (
                  <div
                    role="status"
                    className="mt-3 flex items-center gap-2 rounded-[9px] border border-positive-border bg-positive-soft px-3.5 py-2 text-xs text-positive"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{notice}</span>
                  </div>
                )}
                {error && (
                  <div
                    role="alert"
                    className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[9px] border border-negative-border bg-negative-soft px-3.5 py-2.5 text-xs text-negative"
                  >
                    <div className="flex items-start gap-2">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                    {needsApiSetup && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="border-negative-border bg-surface text-ink"
                        onClick={() => navigate("/settings")}
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        <span>前往设置配置 API</span>
                      </Button>
                    )}
                  </div>
                )}
              </section>

              {/* 5-State Evidence Breakdown Strip (No fake percentage total score!) */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                <button
                  type="button"
                  onClick={() => setStatusFilter("ALL")}
                  className={cn(
                    "rounded-[12px] border px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                    statusFilter === "ALL"
                      ? "border-brand-border bg-brand-soft"
                      : "border-border-hairline bg-surface hover:bg-surface-raised",
                  )}
                >
                  <div className="text-[11px] font-medium text-ink-muted">
                    全部要求项
                  </div>
                  <div className="mt-1 text-xl font-bold text-ink tabular-nums">
                    {draft.matrix.length}
                  </div>
                </button>
                {MATRIX_STATUS_OPTIONS.map((st) => {
                  const active = statusFilter === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(active ? "ALL" : st)}
                      className={cn(
                        "rounded-[12px] border px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                        active
                          ? MATRIX_STATUS_STYLE[st].pill
                          : "border-border-hairline bg-surface hover:bg-surface-raised",
                      )}
                    >
                      <div className="text-[11px] font-medium opacity-85">
                        {st}
                      </div>
                      <div className="mt-1 text-xl font-bold tabular-nums">
                        {statusCounts[st]}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* JD Raw Text Panel */}
              <section className="rounded-[16px] border border-border-hairline bg-surface p-4">
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-[14px] font-semibold text-ink">
                    岗位 JD 原文
                  </h2>
                  <span className="text-xs text-ink-muted">
                    修改 JD 后可重新点击上方「AI 智能分析 JD」更新矩阵
                  </span>
                </div>
                <Textarea
                  aria-label="岗位 JD 原文"
                  value={draft.jd_text}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, jd_text: e.target.value }))
                  }
                  placeholder="粘贴完整招聘 JD（岗位职责 + 任职要求）..."
                  className="min-h-[120px] font-sans text-[13px] leading-relaxed"
                />
              </section>

              {/* Section A: Hard Requirements */}
              <section className="rounded-[16px] border border-warning-border bg-surface p-5">
                <div className="mb-3.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-warning" />
                    <h2 className="text-[15px] font-semibold text-ink">
                      硬性门槛核验
                    </h2>
                    <Badge variant="warning" className="text-[11px]">
                      独立评估 · 不被加分项抵消
                    </Badge>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        hard_requirements: [
                          ...p.hard_requirements,
                          {
                            id: generateNodeId("hr"),
                            requirement: "",
                            status: "待确认",
                            evidence: "未提供",
                            note: "",
                          },
                        ],
                      }))
                    }
                  >
                    <Plus className="h-3 w-3" />
                    <span>添加门槛</span>
                  </Button>
                </div>

                {draft.hard_requirements.length === 0 ? (
                  <p className="rounded-[10px] border border-dashed border-border-control bg-surface-muted/60 py-6 text-center text-xs text-ink-muted">
                    暂无硬性门槛记录，可点击「AI 智能分析 JD」自动提取或手工添加。
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {draft.hard_requirements.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-[11px] border border-border-hairline bg-surface-raised/65 p-3"
                      >
                        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[120px_1fr_1fr_auto]">
                          <Select
                            value={item.status}
                            onValueChange={(v) =>
                              updateDraft((p) => ({
                                ...p,
                                hard_requirements: p.hard_requirements.map((x) =>
                                  x.id === item.id
                                    ? {
                                        ...x,
                                        status: v as HardRequirementStatus,
                                      }
                                    : x,
                                ),
                              }))
                            }
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <Badge
                                variant={HARD_STATUS_BADGE[item.status]}
                                className="px-1.5 py-0 text-[11px]"
                              >
                                {item.status}
                              </Badge>
                            </SelectTrigger>
                            <SelectContent>
                              {HARD_STATUS_OPTIONS.map((st) => (
                                <SelectItem key={st} value={st}>
                                  {st}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Input
                            value={item.requirement}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                hard_requirements: p.hard_requirements.map((x) =>
                                  x.id === item.id
                                    ? { ...x, requirement: e.target.value }
                                    : x,
                                ),
                              }))
                            }
                            placeholder="门槛条件（学历 / 届别 / 地点 / 实习时长...）"
                            className="h-8 text-xs"
                          />
                          <Input
                            value={item.evidence}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                hard_requirements: p.hard_requirements.map((x) =>
                                  x.id === item.id
                                    ? { ...x, evidence: e.target.value }
                                    : x,
                                ),
                              }))
                            }
                            placeholder="直接证据（或 未提供）"
                            className="h-8 text-xs"
                          />
                          <button
                            type="button"
                            aria-label="删除门槛行"
                            onClick={() =>
                              updateDraft((p) => ({
                                ...p,
                                hard_requirements: p.hard_requirements.filter(
                                  (x) => x.id !== item.id,
                                ),
                              }))
                            }
                            className="flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted hover:bg-negative-soft hover:text-negative cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <Input
                          value={item.note}
                          onChange={(e) =>
                            updateDraft((p) => ({
                              ...p,
                              hard_requirements: p.hard_requirements.map((x) =>
                                x.id === item.id
                                  ? { ...x, note: e.target.value }
                                  : x,
                              ),
                            }))
                          }
                          placeholder="备注或待确认事项（可选）"
                          className="mt-2 h-7 border-dashed text-[11px] text-ink-secondary"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Section B: Requirement-Evidence Matrix */}
              <section className="rounded-[16px] border border-primary/40 bg-surface p-5">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-brand" />
                    <h2 className="text-[15px] font-semibold text-ink">
                      要求—证据矩阵
                    </h2>
                    <Badge variant="info" className="text-[11px]">
                      表达缺口将在派生简历时自动转为画布批注
                    </Badge>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        matrix: [
                          ...p.matrix,
                          {
                            id: generateNodeId("mx"),
                            requirement: "",
                            importance: "核心必备",
                            status: "待确认",
                            claim_ids: [],
                            evidence: "未提供",
                            risk_or_next_step: "",
                          },
                        ],
                      }))
                    }
                  >
                    <Plus className="h-3 w-3" />
                    <span>添加要求行</span>
                  </Button>
                </div>

                {visibleMatrixRows.length === 0 ? (
                  <p className="rounded-[10px] border border-dashed border-border-control bg-surface-muted/60 py-8 text-center text-xs text-ink-muted">
                    {draft.matrix.length === 0
                      ? "暂无要求—证据矩阵，点击「AI 智能分析 JD」自动拆解或手工添加。"
                      : `当前筛选（${statusFilter}）下暂无条目，点击上方「全部要求项」查看全部。`}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {visibleMatrixRows.map((row) => {
                      const style = MATRIX_STATUS_STYLE[row.status];
                      return (
                        <div
                          key={row.id}
                          className={cn(
                            "rounded-[12px] border bg-surface-raised/70 p-3.5",
                            style.border,
                          )}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              value={row.requirement}
                              onChange={(e) =>
                                updateDraft((p) => ({
                                  ...p,
                                  matrix: p.matrix.map((x) =>
                                    x.id === row.id
                                      ? { ...x, requirement: e.target.value }
                                      : x,
                                  ),
                                }))
                              }
                              placeholder="JD 核心要求或职责描述..."
                              className="h-8 min-w-[200px] flex-1 text-[13px] font-medium"
                            />
                            <Select
                              value={row.importance}
                              onValueChange={(v) =>
                                updateDraft((p) => ({
                                  ...p,
                                  matrix: p.matrix.map((x) =>
                                    x.id === row.id
                                      ? {
                                          ...x,
                                          importance: v as RequirementImportance,
                                        }
                                      : x,
                                  ),
                                }))
                              }
                            >
                              <SelectTrigger className="h-8 w-28 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {IMPORTANCE_OPTIONS.map((imp) => (
                                  <SelectItem key={imp} value={imp}>
                                    {imp}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Select
                              value={row.status}
                              onValueChange={(v) =>
                                updateDraft((p) => ({
                                  ...p,
                                  matrix: p.matrix.map((x) =>
                                    x.id === row.id
                                      ? {
                                          ...x,
                                          status: v as MatrixMatchStatus,
                                        }
                                      : x,
                                  ),
                                }))
                              }
                            >
                              <SelectTrigger className="h-8 w-28 text-xs">
                                <Badge
                                  variant={style.badge}
                                  className="px-1.5 py-0 text-[11px]"
                                >
                                  {row.status}
                                </Badge>
                              </SelectTrigger>
                              <SelectContent>
                                {MATRIX_STATUS_OPTIONS.map((st) => (
                                  <SelectItem key={st} value={st}>
                                    {st}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <button
                              type="button"
                              aria-label="删除矩阵行"
                              onClick={() =>
                                updateDraft((p) => ({
                                  ...p,
                                  matrix: p.matrix.filter((x) => x.id !== row.id),
                                }))
                              }
                              className="flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted hover:bg-negative-soft hover:text-negative cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <ClaimMultiSelect
                              selectedIds={row.claim_ids}
                              claims={claims}
                              onChange={(nextIds) =>
                                updateDraft((p) => ({
                                  ...p,
                                  matrix: p.matrix.map((x) =>
                                    x.id === row.id
                                      ? { ...x, claim_ids: nextIds }
                                      : x,
                                  ),
                                }))
                              }
                            />
                          </div>

                          <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2">
                            <div className="space-y-1">
                              <span className="text-[11px] font-medium text-ink-muted">
                                用户直接证据
                              </span>
                              <Textarea
                                value={row.evidence}
                                onChange={(e) =>
                                  updateDraft((p) => ({
                                    ...p,
                                    matrix: p.matrix.map((x) =>
                                      x.id === row.id
                                        ? { ...x, evidence: e.target.value }
                                        : x,
                                    ),
                                  }))
                                }
                                placeholder="回指具体项目/账本事实，无证据请写「未提供」"
                                className="min-h-[58px] text-xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <span className="text-[11px] font-medium text-ink-muted">
                                风险提示 / 下一步动作
                              </span>
                              <Textarea
                                value={row.risk_or_next_step}
                                onChange={(e) =>
                                  updateDraft((p) => ({
                                    ...p,
                                    matrix: p.matrix.map((x) =>
                                      x.id === row.id
                                        ? {
                                            ...x,
                                            risk_or_next_step: e.target.value,
                                          }
                                        : x,
                                    ),
                                  }))
                                }
                                placeholder="例如：调整表达 / 补压测证据 / 保持边界不硬写..."
                                className="min-h-[58px] text-xs"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Section C: Derived Resumes linked to this JD Match */}
              <section className="rounded-[16px] border border-border-hairline bg-surface p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FilePlus2 className="h-4 w-4 text-positive" />
                    <h2 className="text-[15px] font-semibold text-ink">
                      由此 JD 派生的定制简历
                    </h2>
                    <Badge variant="outline" className="tabular-nums">
                      {derivedResumes.length} 份
                    </Badge>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={resumes.length === 0}
                    onClick={openDeriveDialog}
                  >
                    <GitBranch className="h-3 w-3" />
                    <span>派生新版本</span>
                  </Button>
                </div>

                {derivedResumes.length === 0 ? (
                  <p className="rounded-[10px] border border-dashed border-border-control bg-surface-muted/60 py-5 text-center text-xs text-ink-muted">
                    尚未从此 JD 派生定制简历。点击「一键派生岗位简历」，自动置顶命中经历并挂载表达缺口批注。
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {derivedResumes.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 rounded-[10px] border border-border-hairline bg-surface-raised/70 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-ink">
                            {r.title}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5">
                            <Badge variant="brand" className="text-[10px]">
                              {AUDIENCE_LABELS[r.audience]}
                            </Badge>
                            {r.paired_resume_id && (
                              <Badge variant="info" className="text-[10px]">
                                双版配对
                              </Badge>
                            )}
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => navigate(`/studio/${r.id}`)}
                        >
                          <span>进入工作室</span>
                          <ArrowRight className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Create JD Match Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>新建 JD 匹配分析</DialogTitle>
            <DialogDescription>
              粘贴目标公司与岗位描述，可立即调用已配置的 Magpie / 大模型自动拆解，或仅保存后手工编辑。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink-secondary">
                  目标公司
                </label>
                <Input
                  value={newCompany}
                  onChange={(e) => setNewCompany(e.target.value)}
                  placeholder="例如：字节跳动 / 某科技公司"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink-secondary">
                  目标岗位
                </label>
                <Input
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  placeholder="例如：AI 应用开发实习生"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink-secondary">
                  抓取日期
                </label>
                <Input
                  value={newCapturedAt}
                  onChange={(e) => setNewCapturedAt(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink-secondary">
                JD 原文（岗位职责与任职要求）
              </label>
              <Textarea
                value={newJdText}
                onChange={(e) => setNewJdText(e.target.value)}
                placeholder="将招聘页面的岗位职责、任职要求、加分项完整粘贴到此处..."
                className="min-h-[160px] text-[13px]"
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
            >
              取消
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={creating || (!newCompany.trim() && !newRole.trim())}
                onClick={() => void handleCreateManualOrAi(false)}
              >
                仅保存手工编辑
              </Button>
              <Button
                type="button"
                disabled={
                  creating ||
                  !newJdText.trim() ||
                  (!newCompany.trim() && !newRole.trim())
                }
                onClick={() => void handleCreateManualOrAi(true)}
              >
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>保存并 AI 分析</span>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Derive Tailored Resume Dialog */}
      <Dialog open={deriveOpen} onOpenChange={setDeriveOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>一键派生岗位定制简历</DialogTitle>
            <DialogDescription>
              完整继承母本个人信息与排版外壳（绝不修改原母本），按本次 JD 命中权重重排经历/项目并自动挂载表达缺口批注。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                选择派生母本简历
              </label>
              <Select value={deriveSourceId} onValueChange={setDeriveSourceId}>
                <SelectTrigger aria-label="选择派生母本简历">
                  <SelectValue placeholder="选择一份已有简历作为母本" />
                </SelectTrigger>
                <SelectContent>
                  {resumes.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.title}（{AUDIENCE_LABELS[r.audience]}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                派生受众版本
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {EDITION_CARDS.map((card) => {
                  const active = deriveEdition === card.value;
                  return (
                    <button
                      key={card.value}
                      type="button"
                      onClick={() => setDeriveEdition(card.value)}
                      className={cn(
                        "rounded-[10px] border p-3 text-left transition-colors cursor-pointer",
                        active
                          ? "border-brand-border bg-brand-soft"
                          : "border-border-hairline bg-surface-raised/70 hover:border-border-control",
                      )}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold text-ink">
                          {card.title}
                        </span>
                        {card.badge && (
                          <Badge variant="brand" className="px-1.5 py-0 text-[10px]">
                            {card.badge}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        {card.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                新简历标题前缀
              </label>
              <Input
                value={derivePrefix}
                onChange={(e) => setDerivePrefix(e.target.value)}
                placeholder="例如：林知远 · 示例星云科技 AI 应用开发"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-[10px] border border-warning-border/70 bg-warning-soft/70 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-semibold text-warning">
                  自动将 {statusCounts["表达缺口"]} 条「表达缺口」挂为画布批注
                </div>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  派生后进入工作室，可直接在右侧批注卡片上点「AI 改写」逐条补齐表达。
                </p>
              </div>
              <Switch
                checked={deriveAttachGaps}
                onCheckedChange={setDeriveAttachGaps}
                aria-label="自动挂载表达缺口批注"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeriveOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={!deriveSourceId || deriving}
              onClick={() => void handleDeriveSubmit()}
            >
              {deriving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitBranch className="h-3.5 w-3.5" />
              )}
              <span>确认派生并进入工作室</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
