import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Layers,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { ResumeImportDialog } from "@/components/import/ResumeImportDialog";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  registerWorkspaceResetHook,
  useWorkspaceStore,
} from "@/stores/useWorkspaceStore";
import type {
  ClaimRecord,
  ClaimReference,
  ClaimSource,
  ClaimWriteInput,
  ResponsibilityLevel,
  ResumeImportCommitResponse,
  VerificationStatus,
} from "@/types/api";

type StatusFilter = "all" | VerificationStatus;

const STATUS_OPTIONS: StatusFilter[] = [
  "all",
  "已确认",
  "待确认",
  "已过期",
  "不采用",
];

const RESPONSIBILITY_OPTIONS: ResponsibilityLevel[] = [
  "项目负责人",
  "主导方案或交付",
  "负责模块",
  "参与",
];

const ALLOWED_USE_CHOICES = ["简历", "面试", "自我介绍", "不对外展示"];

const STATUS_BADGE_VARIANT: Record<VerificationStatus, BadgeProps["variant"]> = {
  已确认: "success",
  待确认: "warning",
  已过期: "muted",
  不采用: "danger",
};

interface ClaimDraft {
  id: string;
  category: string;
  tagsText: string;
  sourceFact: string;
  candidateWording: string;
  sources: ClaimSource[];
  responsibilityLevel: ResponsibilityLevel;
  verificationStatus: VerificationStatus;
  allowedUses: string[];
  decisionsText: string;
  difficultiesText: string;
  verificationText: string;
  result: string;
  boundary: string;
  riskNotesText: string;
  lastVerified: string;
}

function emptyDraft(): ClaimDraft {
  return {
    id: "",
    category: "项目",
    tagsText: "",
    sourceFact: "",
    candidateWording: "",
    sources: [],
    responsibilityLevel: "负责模块",
    verificationStatus: "待确认",
    allowedUses: ["简历", "面试"],
    decisionsText: "",
    difficultiesText: "",
    verificationText: "",
    result: "",
    boundary: "",
    riskNotesText: "",
    lastVerified: new Date().toISOString().slice(0, 10),
  };
}

function claimToDraft(claim: ClaimRecord): ClaimDraft {
  return {
    id: claim.id,
    category: claim.category,
    tagsText: claim.tags.join(", "),
    sourceFact: claim.source_fact,
    candidateWording: claim.candidate_wording,
    sources: claim.sources.map((s) => ({ ...s })),
    responsibilityLevel: claim.responsibility_level,
    verificationStatus: claim.verification_status,
    allowedUses: [...claim.allowed_uses],
    decisionsText: claim.interview_details.decisions.join("\n"),
    difficultiesText: claim.interview_details.difficulties.join("\n"),
    verificationText: claim.interview_details.verification.join("\n"),
    result: claim.interview_details.result ?? "",
    boundary: claim.boundary,
    riskNotesText: claim.risk_notes.join("\n"),
    lastVerified: claim.last_verified ?? "",
  };
}

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function splitTags(text: string): string[] {
  return text
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function draftToPayload(draft: ClaimDraft): ClaimWriteInput {
  return {
    ...(draft.id.trim() ? { id: draft.id.trim() } : {}),
    category: draft.category.trim() || "未分类",
    tags: splitTags(draft.tagsText),
    source_fact: draft.sourceFact.trim(),
    candidate_wording: draft.candidateWording.trim(),
    sources: draft.sources
      .map((s) => ({
        type: s.type.trim() || "other",
        location: s.location.trim(),
        public: Boolean(s.public),
        note: s.note?.trim() ?? "",
      }))
      .filter((s) => s.location.length > 0),
    responsibility_level: draft.responsibilityLevel,
    verification_status: draft.verificationStatus,
    allowed_uses: draft.allowedUses,
    interview_details: {
      decisions: splitLines(draft.decisionsText),
      difficulties: splitLines(draft.difficultiesText),
      verification: splitLines(draft.verificationText),
      result: draft.result.trim() || null,
    },
    boundary: draft.boundary.trim(),
    risk_notes: splitLines(draft.riskNotesText),
    last_verified: draft.lastVerified.trim() || null,
  };
}

function formatShortDate(raw?: string | null): string {
  if (!raw) return "—";
  return raw.slice(0, 10);
}

export function LedgerPage() {
  const claims = useWorkspaceStore((s) => s.claims);
  const resumesCount = useWorkspaceStore((s) => s.resumes.length);
  const loading = useWorkspaceStore((s) => s.loading);
  const fetchClaims = useWorkspaceStore((s) => s.fetchClaims);
  const fetchResumes = useWorkspaceStore((s) => s.fetchResumes);
  const upsertClaim = useWorkspaceStore((s) => s.upsertClaim);
  const deleteClaim = useWorkspaceStore((s) => s.deleteClaim);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isNewClaim, setIsNewClaim] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClaimDraft>(emptyDraft);
  const [savingClaim, setSavingClaim] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [references, setReferences] = useState<ClaimReference[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(false);

  // Validate / Notice state
  const [banner, setBanner] = useState<{
    kind: "success" | "error";
    title: string;
    details?: string[];
    actionLink?: { to: string; label: string };
  } | null>(null);
  const [validating, setValidating] = useState(false);

  // Import dialog state
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [importing, setImporting] = useState(false);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const claim of claims) {
      if (claim.category) set.add(claim.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [claims]);

  const counts = useMemo(() => {
    const map = {
      total: claims.length,
      confirmed: 0,
      pending: 0,
      inactive: 0,
    };
    for (const claim of claims) {
      if (claim.verification_status === "已确认") map.confirmed += 1;
      else if (claim.verification_status === "待确认") map.pending += 1;
      else map.inactive += 1;
    }
    return map;
  }, [claims]);

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return claims.filter((claim) => {
      if (statusFilter !== "all" && claim.verification_status !== statusFilter) {
        return false;
      }
      if (categoryFilter !== "all" && claim.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        claim.id,
        claim.category,
        claim.tags.join(" "),
        claim.source_fact,
        claim.candidate_wording,
        claim.boundary,
        claim.responsibility_level,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [claims, statusFilter, categoryFilter, searchQuery]);

  useEffect(() => {
    return registerWorkspaceResetHook(() => {
      setDrawerOpen(false);
      setEditingId(null);
      setReferences([]);
      setConfirmDelete(false);
      setBanner(null);
      setImportOpen(false);
    });
  }, []);

  useEffect(() => {
    if (!drawerOpen || isNewClaim || !editingId) {
      setReferences([]);
      return;
    }
    let cancelled = false;
    setLoadingRefs(true);
    api
      .getClaimReferences(editingId)
      .then((res) => {
        if (!cancelled) setReferences(res.references);
      })
      .catch(() => {
        if (!cancelled) setReferences([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingRefs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [drawerOpen, isNewClaim, editingId]);

  const openCreateDrawer = () => {
    setIsNewClaim(true);
    setEditingId(null);
    setDraft(emptyDraft());
    setDrawerError(null);
    setConfirmDelete(false);
    setReferences([]);
    setDrawerOpen(true);
  };

  const openEditDrawer = (claim: ClaimRecord) => {
    setIsNewClaim(false);
    setEditingId(claim.id);
    setDraft(claimToDraft(claim));
    setDrawerError(null);
    setConfirmDelete(false);
    setDrawerOpen(true);
  };

  const handleSaveClaim = async () => {
    if (!draft.sourceFact.trim() || !draft.candidateWording.trim()) {
      setDrawerError("原始事实与候选表述均不能为空。");
      return;
    }
    setSavingClaim(true);
    setDrawerError(null);
    try {
      const payload = draftToPayload(draft);
      const saved = await upsertClaim(payload, isNewClaim);
      setIsNewClaim(false);
      setEditingId(saved.id);
      setDraft(claimToDraft(saved));
      setDrawerOpen(false);
      setBanner({
        kind: "success",
        title: `已保存事实 ${saved.id}`,
      });
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSavingClaim(false);
    }
  };

  const handleDeleteClaim = async () => {
    if (!editingId) return;
    setSavingClaim(true);
    setDrawerError(null);
    try {
      await deleteClaim(editingId);
      setDrawerOpen(false);
      setConfirmDelete(false);
      setBanner({
        kind: "success",
        title: `已删除事实 ${editingId}`,
      });
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setSavingClaim(false);
    }
  };

  const handleValidateLedger = async () => {
    setValidating(true);
    try {
      const result = await api.validateClaims();
      if (result.valid) {
        setBanner({
          kind: "success",
          title: "账本结构校验通过，未发现格式或必填字段错误。",
        });
      } else {
        setBanner({
          kind: "error",
          title: `发现 ${result.errors.length} 项账本校验问题`,
          details: result.errors,
        });
      }
    } catch (err) {
      setBanner({
        kind: "error",
        title: err instanceof Error ? err.message : "账本校验请求失败",
      });
    } finally {
      setValidating(false);
    }
  };

  const handleExportLedger = async () => {
    try {
      const doc = await api.exportLedger();
      const blob = new Blob([JSON.stringify(doc, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "claim-ledger.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setBanner({
        kind: "success",
        title: `已导出 ${doc.claims.length} 条事实至 claim-ledger.json`,
      });
    } catch (err) {
      setBanner({
        kind: "error",
        title: err instanceof Error ? err.message : "导出 JSON 失败",
      });
    }
  };

  const handleImportSubmit = async () => {
    setImportErrors([]);
    let parsed: unknown;
    try {
      parsed = JSON.parse(importText);
    } catch {
      setImportErrors(["JSON 解析失败，请检查语法格式。"]);
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      setImportErrors(["导入内容必须是 JSON 对象（包含 claims 数组）。"]);
      return;
    }

    setImporting(true);
    try {
      const res = await api.importLedger({
        payload: parsed as Record<string, unknown>,
        mode: importMode,
      });
      await fetchClaims();
      setImportOpen(false);
      setImportText("");
      setBanner({
        kind: "success",
        title: `已成功导入 ${res.imported_count} 条事实（模式：${importMode === "merge" ? "合并" : "替换"}）`,
      });
    } catch (err) {
      if (
        err instanceof ApiError &&
        typeof err.payload === "object" &&
        err.payload !== null
      ) {
        const errors = (err.payload as { errors?: unknown }).errors;
        if (Array.isArray(errors)) {
          setImportErrors(errors.map(String));
          return;
        }
      }
      setImportErrors([err instanceof Error ? err.message : "导入失败"]);
    } finally {
      setImporting(false);
    }
  };

  const handleFilePick = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    setImportText(text);
    setImportErrors([]);
  };

  const toggleAllowedUse = (useLabel: string) => {
    setDraft((prev) => {
      const exists = prev.allowedUses.includes(useLabel);
      return {
        ...prev,
        allowedUses: exists
          ? prev.allowedUses.filter((item) => item !== useLabel)
          : [...prev.allowedUses, useLabel],
      };
    });
  };

  const updateSource = (index: number, patch: Partial<ClaimSource>) => {
    setDraft((prev) => ({
      ...prev,
      sources: prev.sources.map((src, i) =>
        i === index ? { ...src, ...patch } : src,
      ),
    }));
  };

  const addSource = () => {
    setDraft((prev) => ({
      ...prev,
      sources: [
        ...prev.sources,
        { type: "repository", location: "", public: false, note: "" },
      ],
    }));
  };

  const removeSource = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      sources: prev.sources.filter((_, i) => i !== index),
    }));
  };

  const handleAiImportCompleted = async (result: ResumeImportCommitResponse) => {
    await fetchClaims();
    if (result.resume) {
      await fetchResumes();
    }
    const summaryParts = [
      `新建 ${result.created_claims_count} 条`,
      result.updated_claims_count > 0 ? `覆盖 ${result.updated_claims_count} 条` : "",
      result.skipped_claims_count > 0 ? `复用跳过 ${result.skipped_claims_count} 条` : "",
    ].filter(Boolean);
    setBanner({
      kind: "success",
      title: result.resume
        ? `AI 导入完成：${summaryParts.join("，")}，并已生成关联主简历「${result.resume.title}」（自动绑定 ${result.bound_nodes_count} 处节点）。`
        : `AI 导入完成：已拆解写入事实账本（${summaryParts.join("，")}）。`,
      actionLink: result.resume
        ? { to: `/studio/${result.resume.id}`, label: "前往简历工作室查看 →" }
        : undefined,
    });
  };

  /* 4 calm Apple HIG summary tiles */
  const kpiCards = [
    {
      label: "全部条目",
      value: counts.total,
      sub: `关联 ${resumesCount} 份简历版本`,
      targetFilter: "all" as StatusFilter,
      active: statusFilter === "all",
      icon: Layers,
      iconCls: "bg-brand-soft text-accent-text",
      valueCls: "text-ink",
    },
    {
      label: "已确认",
      value: counts.confirmed,
      sub: "证据链已核验通过",
      targetFilter: "已确认" as StatusFilter,
      active: statusFilter === "已确认",
      icon: Check,
      iconCls: "bg-positive-soft text-positive",
      valueCls: "text-positive",
    },
    {
      label: "待确认",
      value: counts.pending,
      sub: "需补全证据或面试细节",
      targetFilter: "待确认" as StatusFilter,
      active: statusFilter === "待确认",
      icon: Clock,
      iconCls: "bg-warning-soft text-warning",
      valueCls: "text-warning",
    },
    {
      label: "已过期 / 不采用",
      value: counts.inactive,
      sub: "历史归档或暂停展示",
      targetFilter: "已过期" as StatusFilter,
      active: statusFilter === "已过期" || statusFilter === "不采用",
      icon: Ban,
      iconCls: "bg-negative-soft text-negative",
      valueCls: "text-negative",
    },
  ];

  return (
    <div className="mx-auto max-w-[1260px] space-y-5 px-5 py-6 lg:px-7">
      {/* Clean Page Header (1 prominent CTA + restrained secondary actions) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">
            事实账本
          </h1>
          <p className="text-[13px] text-ink-muted">
            简历唯一事实源管理 · 记录原始证据、责任边界与面试追问细节
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="tinted"
            size="sm"
            onClick={() => setAiImportOpen(true)}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI 导入简历</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={validating}
            onClick={() => void handleValidateLedger()}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-accent-text" />
            <span>{validating ? "校验中..." : "校验账本"}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setImportErrors([]);
              setImportOpen(true);
            }}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>导入 JSON</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleExportLedger()}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出 JSON</span>
          </Button>
          <Button size="sm" onClick={openCreateDrawer}>
            <Plus className="h-3.5 w-3.5" />
            <span>新增事实</span>
          </Button>
        </div>
      </div>

      {/* Operation Banner */}
      {banner && (
        <div
          role="status"
          className={cn(
            "rounded-[12px] border px-4 py-3 text-[13px]",
            banner.kind === "success"
              ? "border-positive-border bg-positive-soft text-positive"
              : "border-negative-border bg-negative-soft text-negative",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              {banner.kind === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <div className="font-medium">{banner.title}</div>
                {banner.actionLink && (
                  <div className="mt-1">
                    <Link
                      to={banner.actionLink.to}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-accent-text underline-offset-2 hover:underline"
                    >
                      {banner.actionLink.label}
                    </Link>
                  </div>
                )}
                {banner.details && banner.details.length > 0 && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs leading-relaxed">
                    {banner.details.map((line, idx) => (
                      <li key={idx}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="shrink-0 text-xs font-medium underline-offset-2 hover:underline cursor-pointer"
            >
              收起
            </button>
          </div>
        </div>
      )}

      {/* 4 Calm Apple Summary Tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              aria-pressed={card.active}
              onClick={() => setStatusFilter(card.targetFilter)}
              className={cn(
                "bow-grouped-card flex cursor-pointer flex-col justify-between p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/45",
                card.active
                  ? "border-brand-border bg-brand-soft/45"
                  : "hover:border-border-control",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink-muted">
                  {card.label}
                </span>
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]",
                    card.iconCls,
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <div
                className={cn(
                  "mt-2 text-[28px] font-semibold leading-none tracking-tight tabular-nums",
                  card.valueCls,
                )}
              >
                {card.value}
              </div>
              <div className="mt-2 text-xs text-ink-muted">{card.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Filter & Search Bar */}
      <div className="bow-grouped-card flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
        <SegmentedControl
          ariaLabel="按核验状态筛选"
          value={statusFilter}
          onValueChange={setStatusFilter}
          options={STATUS_OPTIONS.map((status) => ({
            value: status,
            label: status === "all" ? "全部状态" : status,
          }))}
        />

        <div className="flex flex-1 flex-wrap items-center justify-end gap-2.5">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-8 w-36 text-[13px]" aria-label="按分类筛选">
              <SelectValue placeholder="全部分类" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部分类</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat} value={cat}>
                  {cat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative w-full min-w-[220px] max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索编号、候选表述、证据关键词..."
              className="h-8 pl-8.5 text-[13px]"
            />
          </div>
        </div>
      </div>

      {/* Apple Grouped Claims Table */}
      <div className="bow-grouped-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border-hairline bg-surface-raised/60 text-xs font-medium text-ink-muted">
                <th className="w-44 px-4 py-3 font-medium">编号 / 分类</th>
                <th className="px-4 py-3 font-medium">候选表述与原始事实</th>
                <th className="w-32 px-4 py-3 font-medium">责任层级</th>
                <th className="w-28 px-4 py-3 font-medium">核验状态</th>
                <th className="w-44 px-4 py-3 font-medium">标签</th>
                <th className="w-32 px-4 py-3 text-right font-medium">最近核验</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-rule">
              {loading && claims.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-14 text-center text-[13px] text-ink-muted"
                  >
                    正在加载事实账本...
                  </td>
                </tr>
              ) : filteredClaims.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-14 text-center text-[13px] text-ink-muted"
                  >
                    {claims.length === 0
                      ? "当前工作区暂无事实条目，点击右上角「新增事实」开始录入。"
                      : "没有符合当前筛选条件的事实条目。"}
                  </td>
                </tr>
              ) : (
                filteredClaims.map((claim) => (
                  <tr
                    key={claim.id}
                    tabIndex={0}
                    onClick={() => openEditDrawer(claim)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openEditDrawer(claim);
                      }
                    }}
                    className={cn(
                      "group cursor-pointer transition-colors hover:bg-brand-soft/60 focus-visible:bg-brand-soft focus-visible:outline-none",
                      editingId === claim.id && drawerOpen && "bg-brand-soft/75",
                    )}
                  >
                    <td className="px-4 py-3.5 align-top">
                      <div className="whitespace-nowrap font-mono text-[13px] font-semibold text-ink">
                        {claim.id}
                      </div>
                      <div className="mt-1.5">
                        <span className="inline-flex items-center rounded-full border border-brand-border bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-accent-text">
                          {claim.category || "未分类"}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <div className="line-clamp-2 text-[14px] font-medium leading-snug text-ink">
                        {claim.candidate_wording}
                      </div>
                      <div className="mt-1 line-clamp-1 text-xs text-ink-muted">
                        原始：{claim.source_fact}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <span className="text-[13px] text-ink-secondary">
                        {claim.responsibility_level}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <Badge variant={STATUS_BADGE_VARIANT[claim.verification_status]}>
                        {claim.verification_status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {claim.tags.length === 0 ? (
                          <span className="text-xs text-ink-faint">—</span>
                        ) : (
                          claim.tags.slice(0, 3).map((tag) => (
                            <Badge
                              key={tag}
                              variant="info"
                              className="rounded-[5px] px-2 py-0.5 text-[11px]"
                            >
                              {tag}
                            </Badge>
                          ))
                        )}
                        {claim.tags.length > 3 && (
                          <span className="self-center text-xs tabular-nums text-ink-muted">
                            +{claim.tags.length - 3}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right align-top">
                      <span className="whitespace-nowrap tabular-nums text-[13px] text-ink-secondary">
                        {formatShortDate(claim.last_verified)}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Quiet table summary footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline bg-surface-muted/50 px-4 py-2.5 text-xs text-ink-muted">
          <span className="tabular-nums">
            当前显示 {filteredClaims.length} / {claims.length} 条事实记录
          </span>
          <span>点击任意一行可从右侧展开编辑原始证据、责任边界与面试追问细节</span>
        </div>
      </div>

      {/* Slide-over Claim Editor Drawer */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent className="w-full max-w-[600px]">
          <SheetHeader>
            <div className="flex items-center gap-2">
              <SheetTitle>
                {isNewClaim ? "新增事实条目" : `事实详情与核验 · ${draft.id}`}
              </SheetTitle>
              {!isNewClaim && (
                <Badge variant={STATUS_BADGE_VARIANT[draft.verificationStatus]}>
                  {draft.verificationStatus}
                </Badge>
              )}
            </div>
            <SheetDescription>
              保持原始事实、候选表述、责任边界与面试追问细节互相可核验。
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {drawerError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-[8px] border border-negative-border bg-negative-soft px-3 py-2 text-[13px] text-negative"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{drawerError}</span>
              </div>
            )}

            {/* Metadata grid */}
            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  编号（ID）
                </label>
                <Input
                  value={draft.id}
                  readOnly={!isNewClaim}
                  onChange={(e) => setDraft((p) => ({ ...p, id: e.target.value }))}
                  placeholder="留空自动生成"
                  className={cn(
                    "font-mono text-[13px]",
                    !isNewClaim && "opacity-75",
                  )}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  分类
                </label>
                <Input
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, category: e.target.value }))
                  }
                  placeholder="如：项目 / 实习 / 竞赛"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  核验状态
                </label>
                <Select
                  value={draft.verificationStatus}
                  onValueChange={(value) =>
                    setDraft((p) => ({
                      ...p,
                      verificationStatus: value as VerificationStatus,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(
                      ["已确认", "待确认", "已过期", "不采用"] as VerificationStatus[]
                    ).map((status) => (
                      <SelectItem key={status} value={status}>
                        {status}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  责任层级
                </label>
                <Select
                  value={draft.responsibilityLevel}
                  onValueChange={(value) =>
                    setDraft((p) => ({
                      ...p,
                      responsibilityLevel: value as ResponsibilityLevel,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RESPONSIBILITY_OPTIONS.map((level) => (
                      <SelectItem key={level} value={level}>
                        {level}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  最近核验日期
                </label>
                <Input
                  type="date"
                  value={draft.lastVerified}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, lastVerified: e.target.value }))
                  }
                  className="tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  标签（逗号分隔）
                </label>
                <Input
                  value={draft.tagsText}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, tagsText: e.target.value }))
                  }
                  placeholder="RAG, FastAPI, 缓存"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-ink-secondary">
                允许用途
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALLOWED_USE_CHOICES.map((choice) => {
                  const active = draft.allowedUses.includes(choice);
                  return (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => toggleAllowedUse(choice)}
                      className={cn(
                        "rounded-[7px] border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                        active
                          ? "border-brand-border bg-brand-soft text-accent-text"
                          : "border-border-control bg-surface-muted text-ink-secondary hover:bg-surface-raised",
                      )}
                    >
                      {choice}
                    </button>
                  );
                })}
              </div>
            </div>

            <Separator />

            {/* Core wording */}
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  原始事实（source_fact）
                </label>
                <Textarea
                  value={draft.sourceFact}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, sourceFact: e.target.value }))
                  }
                  placeholder="完整记录当时的背景、动作、真实数字和证据来源。"
                  className="min-h-[84px]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  候选表述（candidate_wording）
                </label>
                <Textarea
                  value={draft.candidateWording}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      candidateWording: e.target.value,
                    }))
                  }
                  placeholder="可安全写入简历的精炼表述，不夸大个人职责或指标。"
                  className="min-h-[76px]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  责任边界（boundary）
                </label>
                <Textarea
                  value={draft.boundary}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, boundary: e.target.value }))
                  }
                  placeholder="明确哪些部分由本人完成、哪些部分不属于本人职责。"
                  className="min-h-[64px]"
                />
              </div>
            </div>

            <Separator />

            {/* Interview details */}
            <div className="space-y-3">
              <div className="text-[13px] font-semibold text-ink">
                面试追问细节（每行一条）
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-muted">
                  关键决策（decisions）
                </label>
                <Textarea
                  value={draft.decisionsText}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, decisionsText: e.target.value }))
                  }
                  className="min-h-[64px]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-muted">
                  难点与卡点（difficulties）
                </label>
                <Textarea
                  value={draft.difficultiesText}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      difficultiesText: e.target.value,
                    }))
                  }
                  className="min-h-[64px]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-muted">
                  验证方式（verification）
                </label>
                <Textarea
                  value={draft.verificationText}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      verificationText: e.target.value,
                    }))
                  }
                  className="min-h-[64px]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-muted">
                  阶段结果（result）
                </label>
                <Input
                  value={draft.result}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, result: e.target.value }))
                  }
                />
              </div>
            </div>

            <Separator />

            {/* Sources */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-[13px] font-semibold text-ink">
                  证据来源（sources）
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={addSource}
                >
                  <Plus className="h-3 w-3" />
                  <span>添加来源</span>
                </Button>
              </div>
              {draft.sources.length === 0 ? (
                <div className="rounded-[8px] border border-dashed border-border-control bg-surface-muted px-3 py-3 text-xs text-ink-muted">
                  暂未添加来源记录。
                </div>
              ) : (
                <div className="space-y-2">
                  {draft.sources.map((source, idx) => (
                    <div
                      key={idx}
                      className="space-y-2 rounded-[8px] border border-border-hairline bg-surface-raised p-3"
                    >
                      <div className="grid grid-cols-[110px_1fr_auto] items-center gap-2">
                        <Input
                          value={source.type}
                          onChange={(e) =>
                            updateSource(idx, { type: e.target.value })
                          }
                          placeholder="repository"
                          className="h-8 text-xs"
                        />
                        <Input
                          value={source.location}
                          onChange={(e) =>
                            updateSource(idx, { location: e.target.value })
                          }
                          placeholder="路径或 URL"
                          className="h-8 font-mono text-xs"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label="移除来源"
                          onClick={() => removeSource(idx)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-ink-muted" />
                        </Button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <Input
                          value={source.note ?? ""}
                          onChange={(e) =>
                            updateSource(idx, { note: e.target.value })
                          }
                          placeholder="说明备注（可选）"
                          className="h-8 text-xs"
                        />
                        <label className="flex shrink-0 items-center gap-1.5 text-xs text-ink-secondary cursor-pointer">
                          <input
                            type="checkbox"
                            checked={source.public}
                            onChange={(e) =>
                              updateSource(idx, { public: e.target.checked })
                            }
                            className="rounded border-border-control accent-brand"
                          />
                          <span>公开</span>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                风险备注（risk_notes，每行一条）
              </label>
              <Textarea
                value={draft.riskNotesText}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, riskNotesText: e.target.value }))
                }
                className="min-h-[60px]"
              />
            </div>

            {/* References section */}
            {!isNewClaim && editingId && (
              <>
                <Separator />
                <div className="space-y-2">
                  <div className="text-[13px] font-semibold text-ink">
                    简历引用跳转
                  </div>
                  {loadingRefs ? (
                    <div className="text-xs text-ink-muted">正在查询引用...</div>
                  ) : references.length === 0 ? (
                    <div className="text-xs text-ink-muted">
                      当前未被任何简历引用。
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {references.map((ref, idx) => (
                        <Link
                          key={`${ref.resume_id}-${ref.node_id}-${idx}`}
                          to={`/studio/${ref.resume_id}`}
                          className="flex items-start justify-between gap-3 rounded-[8px] border border-border-hairline bg-surface-raised px-3 py-2.5 text-xs transition-colors hover:border-brand-border hover:bg-brand-soft/60"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-ink">
                              {ref.resume_title}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-xs text-ink-muted">
                              {ref.node_id}
                            </div>
                          </div>
                          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <SheetFooter>
            <div>
              {!isNewClaim &&
                editingId &&
                (confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={savingClaim}
                      onClick={() => void handleDeleteClaim()}
                    >
                      确认删除
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmDelete(false)}
                    >
                      取消
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-negative hover:bg-negative-soft hover:text-negative"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>删除</span>
                  </Button>
                ))}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDrawerOpen(false)}
              >
                关闭
              </Button>
              <Button
                size="sm"
                disabled={savingClaim}
                onClick={() => void handleSaveClaim()}
              >
                {savingClaim ? "保存中..." : "保存事实"}
              </Button>
            </div>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Import Ledger Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>导入事实账本 JSON</DialogTitle>
            <DialogDescription>
              上传或粘贴符合 schema_version=1 规范的账本 JSON，后端会自动执行严格校验。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 rounded-[8px] border border-border-hairline bg-surface-muted p-0.5">
                <button
                  type="button"
                  onClick={() => setImportMode("merge")}
                  className={cn(
                    "rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                    importMode === "merge"
                      ? "bg-surface-active text-ink"
                      : "text-ink-muted hover:text-ink",
                  )}
                >
                  合并（保留现有）
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode("replace")}
                  className={cn(
                    "rounded-[6px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                    importMode === "replace"
                      ? "bg-negative-soft text-negative"
                      : "text-ink-muted hover:text-ink",
                  )}
                >
                  全量替换
                </button>
              </div>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    void handleFilePick(file);
                    e.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => fileInputRef.current?.click()}
                >
                  选择本地文件
                </Button>
              </div>
            </div>

            <Textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='{"schema_version": 1, "profile": {...}, "claims": [...]}'
              className="min-h-[200px] font-mono text-xs"
            />

            {importErrors.length > 0 && (
              <div className="max-h-36 overflow-y-auto rounded-[8px] border border-negative-border bg-negative-soft p-3 text-xs text-negative">
                <div className="font-medium">导入校验未通过：</div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {importErrors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(false)}
            >
              取消
            </Button>
            <Button
              size="sm"
              disabled={importing || !importText.trim()}
              onClick={() => void handleImportSubmit()}
            >
              {importing ? "导入中..." : "执行导入"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ResumeImportDialog
        open={aiImportOpen}
        onOpenChange={setAiImportOpen}
        defaultMode="ledger_only"
        onCompleted={handleAiImportCompleted}
      />
    </div>
  );
}
