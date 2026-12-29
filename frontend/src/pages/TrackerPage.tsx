import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  FileArchive,
  HelpCircle,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type {
  ApplicationCreateRequest,
  ApplicationRecord,
  ApplicationStatus,
  FrozenSnapshotPreviewResponse,
  JobMatchRecord,
  OfferCompareResponse,
  OfferDetails,
  OfferDimensionEntry,
  OfferDimensionKey,
} from "@/types/api";

const STATUS_ORDER: ApplicationStatus[] = [
  "已投递",
  "筛选中",
  "测评中",
  "面试",
  "Offer",
  "拒绝/已结束",
  "待确认",
];

const STATUS_BADGE: Record<ApplicationStatus, BadgeProps["variant"]> = {
  已投递: "secondary",
  筛选中: "info",
  测评中: "info",
  面试: "brand",
  Offer: "success",
  "拒绝/已结束": "muted",
  待确认: "warning",
};

const DIMENSION_META: Array<{
  key: OfferDimensionKey;
  label: string;
  hint: string;
}> = [
  { key: "compensation", label: "薪资结构", hint: "月薪/年终/签字费/公积金/现金占比" },
  { key: "growth", label: "成长空间", hint: "技术栈/核心度/带教/晋升或转正条件" },
  { key: "team", label: "业务与团队", hint: "核心盘/Leader/协作与作息强度" },
  { key: "stability", label: "稳定性与风险", hint: "经营/融资/抗周期与组织变动" },
  { key: "personal_cost", label: "个人成本", hint: "城市/通勤/房租/落户与家庭因素" },
];

const DEFAULT_WEIGHTS: Record<OfferDimensionKey, number> = {
  compensation: 25,
  growth: 25,
  team: 20,
  stability: 15,
  personal_cost: 15,
};

function emptyOfferDetails(): OfferDetails {
  return {
    city: "",
    deadline: "",
    compensation_summary: "",
    probation_note: "",
    benefits_note: "",
    uncertainties: [],
    negotiation_points: [],
    decision_conclusion: "",
    dimensions: {
      compensation: { fact: "", score: null, evidence: "", pending_question: "" },
      growth: { fact: "", score: null, evidence: "", pending_question: "" },
      team: { fact: "", score: null, evidence: "", pending_question: "" },
      stability: { fact: "", score: null, evidence: "", pending_question: "" },
      personal_cost: { fact: "", score: null, evidence: "", pending_question: "" },
    },
  };
}

interface AppFormState {
  id: string | null;
  company: string;
  role: string;
  applied_date: string;
  status: ApplicationStatus;
  resume_id: string;
  match_id: string;
  evidence_note: string;
  next_step: string;
  offer_details: OfferDetails;
  uncertainties_text: string;
  negotiation_text: string;
  refreeze_snapshot: boolean;
}

function recordToForm(rec: ApplicationRecord | null, defaultResumeId: string): AppFormState {
  if (!rec) {
    return {
      id: null,
      company: "",
      role: "",
      applied_date: new Date().toISOString().slice(0, 10),
      status: "已投递",
      resume_id: defaultResumeId || "__none__",
      match_id: "__none__",
      evidence_note: "",
      next_step: "",
      offer_details: emptyOfferDetails(),
      uncertainties_text: "",
      negotiation_text: "",
      refreeze_snapshot: false,
    };
  }
  const baseDims = emptyOfferDetails().dimensions;
  const mergedDims: Partial<Record<OfferDimensionKey, OfferDimensionEntry>> = {
    ...baseDims,
    ...(rec.offer_details?.dimensions ?? {}),
  };
  return {
    id: rec.id,
    company: rec.company,
    role: rec.role,
    applied_date: rec.applied_date || "",
    status: rec.status,
    resume_id: rec.resume_id || "__none__",
    match_id: rec.match_id || "__none__",
    evidence_note: rec.evidence_note || "",
    next_step: rec.next_step || "",
    offer_details: {
      ...emptyOfferDetails(),
      ...rec.offer_details,
      dimensions: mergedDims,
    },
    uncertainties_text: (rec.offer_details?.uncertainties ?? []).join("\n"),
    negotiation_text: (rec.offer_details?.negotiation_points ?? []).join("\n"),
    refreeze_snapshot: false,
  };
}

export function TrackerPage() {
  const workspaceMode = useWorkspaceStore((s) => s.mode);
  const initialized = useWorkspaceStore((s) => s.initialized);
  const switchingMode = useWorkspaceStore((s) => s.switchingMode);
  const resumes = useWorkspaceStore((s) => s.resumes);

  const [activeTab, setActiveTab] = useState<"tracker" | "compare">("tracker");
  const [items, setItems] = useState<ApplicationRecord[]>([]);
  const [funnelCounts, setFunnelCounts] = useState<Record<string, number>>({});
  const [totalCount, setTotalCount] = useState(0);
  const [matches, setMatches] = useState<JobMatchRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Create / Edit drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<AppFormState>(() =>
    recordToForm(null, resumes[0]?.id ?? ""),
  );

  // Frozen Snapshot Preview Dialog
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] =
    useState<FrozenSnapshotPreviewResponse | null>(null);
  const [previewContext, setPreviewContext] = useState<{
    resumeId: string;
    snapshotId: string;
    company: string;
    role: string;
  } | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Multi-Offer Comparison State
  const [selectedOfferIds, setSelectedOfferIds] = useState<string[]>([]);
  const [weights, setWeights] =
    useState<Record<OfferDimensionKey, number>>(DEFAULT_WEIGHTS);
  const [comparing, setComparing] = useState(false);
  const [compareResult, setCompareResult] =
    useState<OfferCompareResponse | null>(null);
  const [savingDecisionId, setSavingDecisionId] = useState<string | null>(null);

  const resumesById = useMemo(
    () => Object.fromEntries(resumes.map((r) => [r.id, r])),
    [resumes],
  );
  const matchesById = useMemo(
    () => Object.fromEntries(matches.map((m) => [m.id, m])),
    [matches],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [appRes, matchList] = await Promise.all([
        api.getApplications(),
        api.getMatches().catch(() => [] as JobMatchRecord[]),
      ]);
      setItems(appRes.items);
      setFunnelCounts(appRes.funnel_counts);
      setTotalCount(appRes.total);
      setMatches(matchList);

      const offerIds = appRes.items
        .filter((i) => i.status === "Offer")
        .map((i) => i.id);
      setSelectedOfferIds((prev) => {
        const validPrev = prev.filter((id) =>
          appRes.items.some((item) => item.id === id),
        );
        if (validPrev.length >= 2) return validPrev;
        if (offerIds.length >= 2) return offerIds;
        return appRes.items.slice(0, 2).map((i) => i.id);
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载投递记录失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialized || switchingMode) return;
    void loadData();
  }, [initialized, switchingMode, workspaceMode, loadData]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const needle = searchQuery.trim().toLowerCase();
        const hay = [
          item.company,
          item.role,
          item.evidence_note,
          item.next_step,
          item.offer_details.city,
          item.offer_details.compensation_summary,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [items, statusFilter, searchQuery]);

  const offerCount = funnelCounts["Offer"] ?? 0;

  const runCompare = useCallback(
    async (ids: string[], w: Record<OfferDimensionKey, number>) => {
      if (ids.length < 2) {
        setCompareResult(null);
        return;
      }
      setComparing(true);
      setErrorMsg(null);
      try {
        const res = await api.compareOffers({
          application_ids: ids,
          weights: w,
        });
        setCompareResult(res);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "运行 Offer 对比失败");
      } finally {
        setComparing(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (activeTab === "compare" && selectedOfferIds.length >= 2) {
      void runCompare(selectedOfferIds, weights);
    }
  }, [activeTab]); // run automatically on entering compare tab

  const handleOpenNew = () => {
    setForm(recordToForm(null, resumes[0]?.id ?? ""));
    setDrawerOpen(true);
  };

  const handleOpenEdit = (rec: ApplicationRecord) => {
    setForm(recordToForm(rec, resumes[0]?.id ?? ""));
    setDrawerOpen(true);
  };

  const handleSaveForm = async () => {
    if (!form.company.trim() || !form.role.trim()) {
      setErrorMsg("请填写公司名称与投递岗位。");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    const cleanedOfferDetails: OfferDetails = {
      ...form.offer_details,
      uncertainties: form.uncertainties_text
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
      negotiation_points: form.negotiation_text
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
    const resumeId = form.resume_id === "__none__" ? null : form.resume_id;
    const matchId = form.match_id === "__none__" ? null : form.match_id;

    try {
      if (form.id) {
        await api.updateApplication(form.id, {
          company: form.company.trim(),
          role: form.role.trim(),
          applied_date: form.applied_date || null,
          status: form.status,
          resume_id: resumeId,
          match_id: matchId,
          evidence_note: form.evidence_note.trim(),
          next_step: form.next_step.trim(),
          offer_details: cleanedOfferDetails,
          refreeze_snapshot: form.refreeze_snapshot,
        });
        setNoticeMsg(`已更新「${form.company.trim()} · ${form.role.trim()}」投递记录。`);
      } else {
        const req: ApplicationCreateRequest = {
          company: form.company.trim(),
          role: form.role.trim(),
          applied_date: form.applied_date || null,
          status: form.status,
          resume_id: resumeId,
          match_id: matchId,
          evidence_note: form.evidence_note.trim(),
          next_step: form.next_step.trim(),
          offer_details: cleanedOfferDetails,
        };
        await api.createApplication(req);
        setNoticeMsg(
          resumeId
            ? `已新增投递记录，并同步冻结当前简历不可变快照。`
            : `已新增「${form.company.trim()}」投递记录。`,
        );
      }
      setDrawerOpen(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "保存投递记录失败");
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (
    rec: ApplicationRecord,
    nextStatus: ApplicationStatus,
  ) => {
    try {
      await api.updateApplication(rec.id, { status: nextStatus });
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "更新状态失败");
    }
  };

  const handleDelete = async (rec: ApplicationRecord) => {
    try {
      await api.deleteApplication(rec.id);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "删除失败");
    }
  };

  const handlePreviewSnapshot = async (rec: ApplicationRecord) => {
    if (!rec.resume_id || !rec.snapshot_id) return;
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewData(null);
    setPreviewContext({
      resumeId: rec.resume_id,
      snapshotId: rec.snapshot_id,
      company: rec.company,
      role: rec.role,
    });
    try {
      const data = await api.previewFrozenSnapshot(rec.resume_id, rec.snapshot_id);
      setPreviewData(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载冻结简历快照失败");
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExportSnapshotPdf = async () => {
    if (!previewContext) return;
    setExportingPdf(true);
    setErrorMsg(null);
    try {
      const res = await api.exportFrozenSnapshotPdf(
        previewContext.resumeId,
        previewContext.snapshotId,
      );
      setPreviewData((prev) =>
        prev
          ? { ...prev, has_pdf: true, download_url: res.download_url }
          : prev,
      );
      window.open(res.download_url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "按需生成历史快照 PDF 失败");
    } finally {
      setExportingPdf(false);
    }
  };

  const handleRecordDecisionToApp = async (chosenId: string) => {
    if (!compareResult) return;
    const target = items.find((i) => i.id === chosenId);
    if (!target) return;
    setSavingDecisionId(chosenId);
    try {
      const conclusion = `${compareResult.ranking_summary}（已于 ${new Date().toISOString().slice(0, 10)} 对比留档）`;
      await api.updateApplication(chosenId, {
        offer_details: {
          ...target.offer_details,
          decision_conclusion: conclusion,
        },
        next_step: `已标记意向优先：${target.next_step || "核实待确认项后正式答复 HR"}`,
      });
      setNoticeMsg(`已将对比结论写回「${target.company}」投递记录。`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "写回决策结论失败");
    } finally {
      setSavingDecisionId(null);
    }
  };

  const weightTotal = Object.values(weights).reduce((acc, v) => acc + v, 0);

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 px-5 py-6 lg:px-7">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BowRibbonIcon className="h-6 w-6" />
            <h1 className="text-[24px] font-bold tracking-tight text-ink">
              投递与 Offer 决策看板
            </h1>
            <Badge variant="brand">快照冻结 · 证据对比</Badge>
          </div>
          <p className="text-[13px] text-ink-muted">
            投递即自动冻结不可变简历快照，随时溯源当初发出的版本；多 Offer 按用户权重对比，缺失项绝不按 0 分混算
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[9px] border border-border-hairline bg-surface-muted p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab("tracker")}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-[7px] px-3 text-xs font-semibold transition-colors cursor-pointer",
                activeTab === "tracker"
                  ? "bg-surface-active text-ink"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              <BriefcaseBusiness className="h-3.5 w-3.5" />
              <span>投递进度 ({totalCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("compare")}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-[7px] px-3 text-xs font-semibold transition-colors cursor-pointer",
                activeTab === "compare"
                  ? "bg-surface-active text-ink"
                  : "text-ink-muted hover:text-ink",
              )}
            >
              <Scale className="h-3.5 w-3.5" />
              <span>Offer 决策对比 ({offerCount})</span>
            </button>
          </div>

          <Button size="sm" onClick={handleOpenNew}>
            <Plus className="h-3.5 w-3.5" />
            <span>新增投递 / Offer</span>
          </Button>
        </div>
      </div>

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
            className="underline cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      {noticeMsg && (
        <div className="flex items-center justify-between gap-3 rounded-[11px] border border-positive-border bg-positive-soft px-4 py-2.5 text-xs text-positive">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{noticeMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeMsg(null)}
            className="underline cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      {/* === TAB 1: APPLICATION FUNNEL TRACKER === */}
      {activeTab === "tracker" ? (
        <div className="space-y-4">
          {/* Funnel Strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={cn(
                "rounded-[12px] border p-3 text-left transition-colors cursor-pointer",
                statusFilter === "all"
                  ? "border-brand-border bg-brand-soft"
                  : "border-border-hairline bg-surface hover:border-border-control",
              )}
            >
              <div className="text-[11px] font-medium text-ink-muted">全部投递</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-ink">
                {totalCount}
              </div>
            </button>
            {STATUS_ORDER.map((st) => {
              const cnt = funnelCounts[st] ?? 0;
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={cn(
                    "rounded-[12px] border p-3 text-left transition-colors cursor-pointer",
                    active
                      ? "border-brand-border bg-brand-soft"
                      : "border-border-hairline bg-surface hover:border-border-control",
                  )}
                >
                  <div className="truncate text-[11px] font-medium text-ink-muted">
                    {st}
                  </div>
                  <div
                    className={cn(
                      "mt-1 text-2xl font-bold tabular-nums",
                      st === "Offer"
                        ? "text-positive"
                        : st === "面试"
                          ? "text-brand"
                          : "text-ink",
                    )}
                  >
                    {cnt}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Search & Refresh Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border-hairline bg-surface px-4 py-2.5">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索公司、岗位、城市、薪资或进展备注..."
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="flex items-center gap-2">
              {offerCount >= 2 && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setActiveTab("compare")}
                >
                  <Scale className="h-3.5 w-3.5 text-brand" />
                  <span>对比 {offerCount} 个 Offer</span>
                </Button>
              )}
              <Button
                variant="outline"
                size="xs"
                disabled={loading}
                onClick={() => void loadData()}
              >
                <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
                <span>刷新</span>
              </Button>
            </div>
          </div>

          {/* Applications List */}
          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-[14px] border border-border-hairline bg-surface py-16 text-xs text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在加载投递进度...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-border-control bg-surface py-14 text-center">
              <BriefcaseBusiness className="mb-2 h-6 w-6 text-ink-muted" />
              <p className="text-sm font-semibold text-ink">当前筛选下暂无投递记录</p>
              <p className="mt-1 text-xs text-ink-muted">
                点击右上角「新增投递 / Offer」，关联简历后将自动冻结当前简历快照。
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((item) => {
                const linkedResume = item.resume_id
                  ? resumesById[item.resume_id]
                  : null;
                const linkedMatch = item.match_id
                  ? matchesById[item.match_id]
                  : null;
                const offer = item.offer_details;
                return (
                  <article
                    key={item.id}
                    className="rounded-[14px] border border-border-hairline bg-surface p-4 transition-colors hover:border-border-control"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Building2 className="h-4 w-4 shrink-0 text-brand" />
                          <h3 className="text-[15px] font-semibold text-ink">
                            {item.company}
                          </h3>
                          <span className="text-[13px] font-medium text-ink-secondary">
                            {item.role}
                          </span>
                          <Badge variant={STATUS_BADGE[item.status]}>
                            {item.status}
                          </Badge>
                          {offer.city && (
                            <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                              <MapPin className="h-3 w-3" />
                              {offer.city}
                            </span>
                          )}
                          {offer.deadline && (
                            <span className="inline-flex items-center gap-1 text-xs text-warning">
                              <CalendarClock className="h-3 w-3" />
                              截止 {offer.deadline}
                            </span>
                          )}
                        </div>

                        {offer.compensation_summary && (
                          <div className="inline-flex items-center gap-1.5 rounded-[7px] border border-positive-border/70 bg-positive-soft/60 px-2.5 py-1 text-xs font-medium text-positive">
                            <span>薪资结构：{offer.compensation_summary}</span>
                          </div>
                        )}

                        <div className="grid grid-cols-1 gap-2 pt-1 text-xs md:grid-cols-2">
                          <div className="text-ink-secondary">
                            <span className="font-semibold text-ink-muted">
                              状态依据：
                            </span>
                            {item.evidence_note || "（未填证据来源）"}
                          </div>
                          <div className="text-ink-secondary">
                            <span className="font-semibold text-ink-muted">
                              下一步：
                            </span>
                            {item.next_step || "（未设下一步）"}
                          </div>
                        </div>

                        {offer.decision_conclusion && (
                          <p className="rounded-[8px] border border-info-border/70 bg-info-soft/50 px-2.5 py-1.5 text-xs text-info">
                            决策留档：{offer.decision_conclusion}
                          </p>
                        )}
                      </div>

                      {/* Right Controls */}
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Select
                          value={item.status}
                          onValueChange={(v) =>
                            void handleQuickStatusChange(
                              item,
                              v as ApplicationStatus,
                            )
                          }
                        >
                          <SelectTrigger
                            aria-label={`修改 ${item.company} 状态`}
                            className="h-8 w-[112px] text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {STATUS_ORDER.map((st) => (
                              <SelectItem key={st} value={st} className="text-xs">
                                {st}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => handleOpenEdit(item)}
                        >
                          <Pencil className="h-3 w-3" />
                          <span>编辑</span>
                        </Button>
                        <button
                          type="button"
                          aria-label={`删除 ${item.company}`}
                          onClick={() => void handleDelete(item)}
                          className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-border-hairline text-ink-muted hover:border-negative-border hover:bg-negative-soft hover:text-negative cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Footer: Frozen Snapshot & Links */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-rule pt-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-3 text-ink-muted">
                        <span className="tabular-nums">
                          投递日期：{item.applied_date || "—"}
                        </span>
                        {linkedResume && (
                          <span>关联简历：{linkedResume.title}</span>
                        )}
                        {linkedMatch && (
                          <Link
                            to={`/matches/${encodeURIComponent(linkedMatch.id)}`}
                            className="inline-flex items-center gap-0.5 text-info hover:underline"
                          >
                            <span>JD 匹配矩阵</span>
                            <ArrowUpRight className="h-3 w-3" />
                          </Link>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {item.resume_id && item.snapshot_id ? (
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => void handlePreviewSnapshot(item)}
                          >
                            <FileArchive className="h-3.5 w-3.5 text-brand" />
                            <span>查看冻结快照</span>
                          </Button>
                        ) : (
                          <span className="text-[11px] text-ink-faint">
                            未绑定简历快照
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* === TAB 2: MULTI-OFFER WEIGHTED DECISION COMPARISON === */
        <div className="space-y-4">
          {/* Selector + Weight Controls */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
            <section className="rounded-[14px] border border-border-hairline bg-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-ink">
                  选择对比 Offer（≥ 2 个）
                </h2>
                <Badge variant="secondary" className="tabular-nums">
                  已选 {selectedOfferIds.length}
                </Badge>
              </div>
              <div className="space-y-2">
                {items.map((item) => {
                  const checked = selectedOfferIds.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className={cn(
                        "flex cursor-pointer items-start gap-2.5 rounded-[10px] border p-2.5 text-xs transition-colors",
                        checked
                          ? "border-brand-border bg-brand-soft"
                          : "border-border-hairline bg-surface-raised/70 hover:border-border-control",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelectedOfferIds((prev) =>
                            prev.includes(item.id)
                              ? prev.filter((x) => x !== item.id)
                              : [...prev, item.id],
                          );
                        }}
                        className="mt-0.5 accent-brand"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-ink">
                            {item.company}
                          </span>
                          <Badge
                            variant={STATUS_BADGE[item.status]}
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {item.status}
                          </Badge>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-ink-muted">
                          {item.role}
                          {item.offer_details.city
                            ? ` · ${item.offer_details.city}`
                            : ""}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>

            <section className="rounded-[14px] border border-border-hairline bg-surface p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-semibold text-ink">
                    自定义五维度权重（你的个人取舍）
                  </h2>
                  <p className="text-[11px] text-ink-muted">
                    权重总和无需强行凑 100，计算时将按比例透明归一化；未填写评分的维度不会按 0 分混算
                  </p>
                </div>
                <Badge
                  variant={Math.abs(weightTotal - 100) < 0.01 ? "success" : "warning"}
                  className="tabular-nums"
                >
                  当前权重和：{weightTotal}
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                {DIMENSION_META.map((dim) => (
                  <div
                    key={dim.key}
                    className="flex flex-col justify-between rounded-[10px] border border-border-hairline bg-surface-raised p-2.5"
                  >
                    <div>
                      <label
                        htmlFor={`weight-${dim.key}`}
                        className="block text-xs font-semibold text-ink"
                      >
                        {dim.label}
                      </label>
                      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-ink-muted">
                        {dim.hint}
                      </p>
                    </div>
                    <Input
                      id={`weight-${dim.key}`}
                      type="number"
                      min={0}
                      max={100}
                      value={weights[dim.key]}
                      onChange={(e) =>
                        setWeights((prev) => ({
                          ...prev,
                          [dim.key]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="mt-2.5 h-8 font-mono text-xs tabular-nums"
                    />
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border-rule pt-3">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setWeights(DEFAULT_WEIGHTS)}
                >
                  恢复默认权重
                </Button>
                <Button
                  size="sm"
                  disabled={comparing || selectedOfferIds.length < 2}
                  onClick={() => void runCompare(selectedOfferIds, weights)}
                >
                  {comparing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>运行加权对比决策</span>
                </Button>
              </div>
            </section>
          </div>

          {/* Comparison Output */}
          {selectedOfferIds.length < 2 ? (
            <div className="rounded-[14px] border border-dashed border-border-control bg-surface py-12 text-center text-xs text-ink-muted">
              请至少勾选 2 个 Offer 记录后开始加权对比。
            </div>
          ) : comparing ? (
            <div className="flex items-center justify-center gap-2 rounded-[14px] border border-border-hairline bg-surface py-12 text-xs text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在计算多 Offer 维度覆盖与权衡矩阵...</span>
            </div>
          ) : compareResult ? (
            <div className="space-y-4">
              {/* Verdict Banner */}
              <div
                className={cn(
                  "rounded-[14px] border p-4",
                  compareResult.ranking_status === "ranked"
                    ? "border-positive-border bg-positive-soft/50"
                    : "border-warning-border bg-warning-soft/50",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Scale className="h-4 w-4 text-brand" />
                    <span className="text-sm font-semibold text-ink">
                      加权对比结论（不做替你拍板的绝对推荐）
                    </span>
                  </div>
                  <Badge variant="info">{compareResult.weight_note}</Badge>
                </div>
                <p className="mt-2 text-[13px] font-medium leading-relaxed text-ink">
                  {compareResult.ranking_summary}
                </p>
                <p className="mt-1 text-[11px] text-ink-muted">
                  {compareResult.scale_note}
                </p>
              </div>

              {/* Dimension Matrix Table */}
              <div className="overflow-x-auto rounded-[14px] border border-border-hairline bg-surface p-4">
                <h3 className="mb-3 text-[14px] font-semibold text-ink">
                  五维度事实、评分与依据对照表
                </h3>
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-hairline text-ink-muted">
                      <th className="w-[150px] py-2.5 pr-3 font-semibold">
                        评估维度（权重）
                      </th>
                      {compareResult.offers.map((off) => (
                        <th key={off.application_id} className="px-3 py-2.5">
                          <div className="text-[13px] font-semibold text-ink">
                            {off.company} · {off.role}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-normal text-ink-muted">
                            <span className="font-mono font-bold text-brand tabular-nums">
                              加权分：
                              {off.weighted_score !== null
                                ? off.weighted_score.toFixed(2)
                                : "待评分"}
                            </span>
                            <Badge variant="secondary" className="text-[10px]">
                              权重覆盖 {off.covered_weight_pct.toFixed(0)}%
                            </Badge>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-rule">
                    {DIMENSION_META.map((dim) => (
                      <tr key={dim.key} className="align-top">
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-ink">
                            {dim.label}
                          </div>
                          <div className="font-mono text-[11px] text-ink-muted tabular-nums">
                            权重 {compareResult.normalized_weights[dim.key]?.toFixed(0)}%
                          </div>
                        </td>
                        {compareResult.offers.map((off) => {
                          const cell = off.breakdown.find(
                            (b) => b.dimension === dim.key,
                          );
                          return (
                            <td key={off.application_id} className="px-3 py-3">
                              {cell?.score !== null && cell?.score !== undefined ? (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1.5">
                                    <Badge
                                      variant={
                                        cell.score >= 4
                                          ? "success"
                                          : cell.score <= 2
                                            ? "danger"
                                            : "secondary"
                                      }
                                      className="tabular-nums"
                                    >
                                      {cell.score} / 5 分
                                    </Badge>
                                    {cell.warning && (
                                      <span className="text-[10px] text-warning">
                                        需补依据
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-ink-secondary">
                                    {cell.fact || "—"}
                                  </p>
                                  {cell.evidence && (
                                    <p className="text-[11px] text-ink-muted">
                                      依据：{cell.evidence}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <Badge variant="warning">待确认（不计入分母）</Badge>
                                  {cell?.pending_question && (
                                    <p className="text-[11px] text-ink-muted">
                                      待核实：{cell.pending_question}
                                    </p>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Tradeoffs ("选 A 放弃什么") */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {compareResult.tradeoffs.map((tr) => (
                  <div
                    key={tr.chosen_id}
                    className="flex flex-col justify-between rounded-[14px] border border-border-hairline bg-surface p-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-[14px] font-semibold text-ink">
                          如果选择：{tr.chosen_label}
                        </h4>
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={savingDecisionId === tr.chosen_id}
                          onClick={() => void handleRecordDecisionToApp(tr.chosen_id)}
                        >
                          <span>写回进度表留档</span>
                        </Button>
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-positive">
                          你保留的核心优势
                        </div>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-ink-secondary">
                          {tr.kept_advantages.map((k, i) => (
                            <li key={i}>{k}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-warning">
                          你将放弃的备选优势（放弃清单）
                        </div>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-ink-secondary">
                          {tr.given_up.map((g, i) => (
                            <li key={i}>{g}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pending Confirmations + Uncertainties + Negotiation Points */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="rounded-[14px] border border-warning-border bg-surface p-4">
                  <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-warning">
                    <HelpCircle className="h-4 w-4" />
                    <span>待确认清单（影响排序）</span>
                  </h4>
                  {compareResult.pending_confirmations.length === 0 ? (
                    <p className="mt-2 text-xs text-positive">
                      所选 Offer 的 5 个维度均已核实评分。
                    </p>
                  ) : (
                    <div className="mt-2.5 space-y-2">
                      {compareResult.pending_confirmations.map((p, i) => (
                        <div
                          key={`${p.application_id}-${p.dimension}-${i}`}
                          className="rounded-[9px] border border-warning-border/70 bg-warning-soft/50 p-2.5 text-xs"
                        >
                          <div className="font-semibold text-ink">
                            {p.company} · {p.dimension_label}（权重 {p.weight_pct.toFixed(0)}%）
                          </div>
                          <p className="mt-0.5 text-ink-secondary">{p.question}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-[14px] border border-border-hairline bg-surface p-4">
                  <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                    <AlertTriangle className="h-4 w-4 text-warning" />
                    <span>不确定因素（定性分析，不估算概率）</span>
                  </h4>
                  <div className="mt-2.5 space-y-2 text-xs">
                    {compareResult.offers.map((off) => (
                      <div key={off.application_id}>
                        <div className="font-semibold text-ink-secondary">
                          {off.company}
                        </div>
                        {off.uncertainties.length === 0 ? (
                          <p className="text-ink-faint">暂未记录不确定因素</p>
                        ) : (
                          <ul className="mt-0.5 list-disc pl-4 text-ink-muted">
                            {off.uncertainties.map((u, idx) => (
                              <li key={idx}>{u}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-[14px] border border-border-hairline bg-surface p-4">
                  <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                    <Sparkles className="h-4 w-4 text-brand" />
                    <span>谈判要点与截止时间</span>
                  </h4>
                  <div className="mt-2.5 space-y-2 text-xs">
                    {compareResult.offers.map((off) => (
                      <div key={off.application_id}>
                        <div className="flex items-center justify-between gap-2 font-semibold text-ink-secondary">
                          <span>{off.company}</span>
                          {off.deadline && (
                            <span className="font-mono text-[11px] text-warning">
                              DDL {off.deadline}
                            </span>
                          )}
                        </div>
                        {off.negotiation_points.length === 0 ? (
                          <p className="text-ink-faint">暂未记录谈判要点</p>
                        ) : (
                          <ul className="mt-0.5 list-disc pl-4 text-ink-muted">
                            {off.negotiation_points.map((n, idx) => (
                              <li key={idx}>{n}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* === FROZEN SNAPSHOT PREVIEW MODAL === */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="flex max-h-[90vh] max-w-4xl flex-col overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border-hairline px-5 py-4">
            <DialogTitle className="flex items-center gap-2 text-[15px]">
              <Eye className="h-4 w-4 text-brand" />
              <span>
                {previewData?.snapshot.label ||
                  `投递冻结快照 · ${previewContext?.company ?? ""}`}
              </span>
            </DialogTitle>
            <DialogDescription>
              此快照在投递时刻不可变冻结，不受后续主简历修改影响。
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-auto bg-desk p-5">
            {previewLoading ? (
              <div className="flex h-[520px] items-center justify-center gap-2 text-xs text-ink-muted">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在渲染历史冻结快照...</span>
              </div>
            ) : previewData ? (
              <iframe
                title="投递冻结简历快照预览"
                srcDoc={previewData.html}
                sandbox="allow-same-origin"
                className="elevation-paper mx-auto block h-[640px] w-full max-w-[820px] rounded-[4px] bg-white"
              />
            ) : null}
          </div>

          <DialogFooter className="shrink-0 border-t border-border-hairline bg-surface px-5 py-3">
            {previewData?.has_pdf && previewData.download_url ? (
              <Button size="sm" asChild>
                <a
                  href={previewData.download_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>下载缓存 A4 PDF</span>
                </a>
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={exportingPdf || !previewData}
                onClick={() => void handleExportSnapshotPdf()}
              >
                {exportingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>{exportingPdf ? "正在生成 PDF..." : "按需生成并下载 A4 PDF"}</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPreviewOpen(false)}
            >
              关闭预览
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* === CREATE / EDIT APPLICATION & OFFER SHEET === */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="right" className="w-full max-w-[600px] p-0">
          <SheetHeader>
            <SheetTitle>
              {form.id ? "编辑投递与 Offer 记录" : "新增投递 / Offer 记录"}
            </SheetTitle>
            <SheetDescription>
              关联简历后会自动冻结不可变快照；填写 5 维度事实与评分即可进入多 Offer 加权对比。
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-secondary">
                  公司名称 *
                </label>
                <Input
                  value={form.company}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, company: e.target.value }))
                  }
                  placeholder="例如：星云科技"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-secondary">
                  投递岗位 *
                </label>
                <Input
                  value={form.role}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, role: e.target.value }))
                  }
                  placeholder="例如：AI 应用开发实习生"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-secondary">
                  当前状态
                </label>
                <Select
                  value={form.status}
                  onValueChange={(v) =>
                    setForm((p) => ({ ...p, status: v as ApplicationStatus }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_ORDER.map((st) => (
                      <SelectItem key={st} value={st}>
                        {st}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-secondary">
                  投递日期
                </label>
                <Input
                  type="date"
                  value={form.applied_date}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, applied_date: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-secondary">
                  投递简历（自动冻结快照）
                </label>
                <Select
                  value={form.resume_id}
                  onValueChange={(v) =>
                    setForm((p) => ({ ...p, resume_id: v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="不关联简历" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">暂不关联简历</SelectItem>
                    {resumes.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-ink-secondary">
                  关联 JD 匹配（可选）
                </label>
                <Select
                  value={form.match_id}
                  onValueChange={(v) => setForm((p) => ({ ...p, match_id: v }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="不关联 JD" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">不关联 JD</SelectItem>
                    {matches.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.company || "未命名"} · {m.role || "目标岗位"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-secondary">
                状态依据（邮件 / 招聘网站截图 / HR 沟通）
              </label>
              <Input
                value={form.evidence_note}
                onChange={(e) =>
                  setForm((p) => ({ ...p, evidence_note: e.target.value }))
                }
                placeholder="只记录有据可查的状态变化依据..."
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-secondary">
                下一步行动
              </label>
              <Input
                value={form.next_step}
                onChange={(e) =>
                  setForm((p) => ({ ...p, next_step: e.target.value }))
                }
                placeholder="例如：准备周五一面 / 确认试用期薪资口径"
              />
            </div>

            {/* Offer Details & 5-Dimension Scoring */}
            <div className="space-y-3 rounded-[12px] border border-border-hairline bg-surface-raised/60 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">
                  Offer 详情与五维度证据评分（进入 Offer 对比时使用）
                </span>
                <Badge variant="info" className="text-[10px]">
                  留空即「待确认」
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Input
                  value={form.offer_details.city}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      offer_details: { ...p.offer_details, city: e.target.value },
                    }))
                  }
                  placeholder="工作城市（如：杭州 · 滨江）"
                  className="h-8 text-xs"
                />
                <Input
                  value={form.offer_details.deadline}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      offer_details: {
                        ...p.offer_details,
                        deadline: e.target.value,
                      },
                    }))
                  }
                  placeholder="最晚答复日期（如：2027-01-08）"
                  className="h-8 text-xs"
                />
              </div>

              <Input
                value={form.offer_details.compensation_summary}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    offer_details: {
                      ...p.offer_details,
                      compensation_summary: e.target.value,
                    },
                  }))
                }
                placeholder="薪资结构原文（月薪 × 月数 / 签字费 / 公积金比例，不折算期权）"
                className="h-8 text-xs"
              />

              <div className="space-y-2">
                {DIMENSION_META.map((dim) => {
                  const entry = form.offer_details.dimensions[dim.key] ?? {
                    fact: "",
                    score: null,
                    evidence: "",
                    pending_question: "",
                  };
                  const updateDim = (patch: Partial<OfferDimensionEntry>) => {
                    setForm((p) => ({
                      ...p,
                      offer_details: {
                        ...p.offer_details,
                        dimensions: {
                          ...p.offer_details.dimensions,
                          [dim.key]: { ...entry, ...patch },
                        },
                      },
                    }));
                  };
                  return (
                    <div
                      key={dim.key}
                      className="space-y-1.5 rounded-[9px] border border-border-hairline bg-surface p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink">{dim.label}</span>
                        <Select
                          value={entry.score === null ? "pending" : String(entry.score)}
                          onValueChange={(v) =>
                            updateDim({
                              score: v === "pending" ? null : Number(v),
                            })
                          }
                        >
                          <SelectTrigger className="h-7 w-[140px] text-[11px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending">待确认（不打分）</SelectItem>
                            <SelectItem value="5">5 分 · 明显优于</SelectItem>
                            <SelectItem value="4">4 分 · 高于预期</SelectItem>
                            <SelectItem value="3">3 分 · 符合预期</SelectItem>
                            <SelectItem value="2">2 分 · 低于预期</SelectItem>
                            <SelectItem value="1">1 分 · 触碰底线</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <Input
                        value={entry.fact}
                        onChange={(e) => updateDim({ fact: e.target.value })}
                        placeholder={`已确认事实（${dim.hint}）`}
                        className="h-7 text-[11px]"
                      />
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <Input
                          value={entry.evidence}
                          onChange={(e) => updateDim({ evidence: e.target.value })}
                          placeholder="评分依据（Offer 原文 / HR 回复）"
                          className="h-7 text-[11px]"
                        />
                        <Input
                          value={entry.pending_question}
                          onChange={(e) =>
                            updateDim({ pending_question: e.target.value })
                          }
                          placeholder="若待确认：需向谁核实什么"
                          className="h-7 text-[11px]"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-ink-muted">
                    不确定因素（每行一条）
                  </label>
                  <Textarea
                    value={form.uncertainties_text}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, uncertainties_text: e.target.value }))
                    }
                    placeholder="如：转正名额需入职后评审"
                    className="min-h-[64px] text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-ink-muted">
                    谈判要点（每行一条）
                  </label>
                  <Textarea
                    value={form.negotiation_text}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, negotiation_text: e.target.value }))
                    }
                    placeholder="如：可沟通签字费或入职时间"
                    className="min-h-[64px] text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          <SheetFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDrawerOpen(false)}
            >
              取消
            </Button>
            <Button
              size="sm"
              disabled={saving}
              onClick={() => void handleSaveForm()}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>{form.id ? "保存修改" : "创建并冻结快照"}</span>
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
