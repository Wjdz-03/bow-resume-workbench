import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Panel,
  PanelGroup,
  PanelResizeHandle,
  type ImperativePanelHandle,
} from "react-resizable-panels";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FilePlus2,
  FileText,
  FileUp,
  History,
  LayoutTemplate,
  Loader2,
  PanelLeft,
  PanelRight,
  Redo2,
  ShieldAlert,
  Undo2,
  X,
} from "lucide-react";
import { CanvasPreview } from "@/components/studio/CanvasPreview";
import {
  CommentSidebar,
  type CommentFilterTab,
} from "@/components/studio/CommentSidebar";
import { ExportDialog } from "@/components/studio/ExportDialog";
import { ImportHtmlDialog } from "@/components/studio/ImportHtmlDialog";
import { ResumeEditorPanel } from "@/components/studio/ResumeEditorPanel";
import { SnapshotDrawer } from "@/components/studio/SnapshotDrawer";
import { TemplatePickerModal } from "@/components/studio/TemplatePickerModal";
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
import { api } from "@/lib/api";
import {
  AUDIENCE_LABELS,
  createEmptyResumeContent,
  evaluateQaPageStatus,
} from "@/lib/previewProtocol";
import { useStudioStore } from "@/stores/useStudioStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { cn } from "@/lib/utils";
import type { AudienceType, CommentStatus, ResumeRecord } from "@/types/api";

export function StudioPage() {
  const { resumeId } = useParams<{ resumeId?: string }>();
  const navigate = useNavigate();

  const workspaceMode = useWorkspaceStore((s) => s.mode);
  const initialized = useWorkspaceStore((s) => s.initialized);
  const switchingMode = useWorkspaceStore((s) => s.switchingMode);
  const resumes = useWorkspaceStore((s) => s.resumes);
  const claims = useWorkspaceStore((s) => s.claims);
  const htmlTemplates = useWorkspaceStore((s) => s.templates.html);
  const fetchResumes = useWorkspaceStore((s) => s.fetchResumes);

  const resume = useStudioStore((s) => s.resume);
  const previewHtml = useStudioStore((s) => s.previewHtml);
  const gateReport = useStudioStore((s) => s.gateReport);
  const comments = useStudioStore((s) => s.comments);
  const snapshots = useStudioStore((s) => s.snapshots);
  const qaPages = useStudioStore((s) => s.qaPages);
  const selectedNode = useStudioStore((s) => s.selectedNode);
  const highlightRequest = useStudioStore((s) => s.highlightRequest);
  const saveStatus = useStudioStore((s) => s.saveStatus);
  const saveError = useStudioStore((s) => s.saveError);
  const loading = useStudioStore((s) => s.loading);
  const loadError = useStudioStore((s) => s.loadError);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const zoom = useStudioStore((s) => s.zoom);

  const loadResume = useStudioStore((s) => s.loadResume);
  const updateMeta = useStudioStore((s) => s.updateMeta);
  const updateContent = useStudioStore((s) => s.updateContent);
  const persistCurrentResume = useStudioStore((s) => s.persistCurrentResume);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const switchTemplate = useStudioStore((s) => s.switchTemplate);
  const selectNode = useStudioStore((s) => s.selectNode);
  const requestHighlightNode = useStudioStore((s) => s.requestHighlightNode);
  const updateSelectedNodeText = useStudioStore((s) => s.updateSelectedNodeText);
  const bindSelectedNodeClaim = useStudioStore((s) => s.bindSelectedNodeClaim);
  const setQaPages = useStudioStore((s) => s.setQaPages);
  const setZoom = useStudioStore((s) => s.setZoom);
  const addComment = useStudioStore((s) => s.addComment);
  const updateCommentStatus = useStudioStore((s) => s.updateCommentStatus);
  const deleteComment = useStudioStore((s) => s.deleteComment);
  const syncGateComments = useStudioStore((s) => s.syncGateComments);
  const createSnapshot = useStudioStore((s) => s.createSnapshot);
  const restoreSnapshot = useStudioStore((s) => s.restoreSnapshot);

  const leftPanelRef = useRef<ImperativePanelHandle | null>(null);
  const rightPanelRef = useRef<ImperativePanelHandle | null>(null);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);

  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [commentTab, setCommentTab] = useState<CommentFilterTab>("open");
  const [syncingGates, setSyncingGates] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createRole, setCreateRole] = useState("");
  const [createAudience, setCreateAudience] = useState<AudienceType>("general");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneTitle, setCloneTitle] = useState("");
  const [cloneAudience, setCloneAudience] = useState<AudienceType>("tech");
  const [clonePair, setClonePair] = useState(true);
  const [cloning, setCloning] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);

  const [actionsOpen, setActionsOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Sync URL resumeId with workspace resumes list.
  useEffect(() => {
    if (!initialized || switchingMode) return;
    if (resumeId) {
      const existsInWorkspace = resumes.some((r) => r.id === resumeId);
      if (existsInWorkspace) {
        if (resume?.id !== resumeId) {
          void loadResume(resumeId);
        }
      } else if (resumes.length > 0) {
        navigate(`/studio/${resumes[0].id}`, { replace: true });
      }
      return;
    }
    if (resumes.length > 0) {
      navigate(`/studio/${resumes[0].id}`, { replace: true });
    }
  }, [initialized, switchingMode, workspaceMode, resumeId, resumes, resume?.id, loadResume, navigate]);

  // Global Studio Undo/Redo shortcuts (never hijack text inputs).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (
        (e.key.toLowerCase() === "z" && e.shiftKey) ||
        e.key.toLowerCase() === "y"
      ) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);

  const activeTemplateMeta = useMemo(() => {
    if (!resume) return undefined;
    return htmlTemplates.find((t) => t.id === resume.template_id);
  }, [htmlTemplates, resume]);

  const pairedResumeTitle = useMemo(() => {
    if (!resume?.paired_resume_id) return null;
    return resumes.find((r) => r.id === resume.paired_resume_id)?.title ?? null;
  }, [resume, resumes]);

  const toggleLeftPanel = () => {
    const panel = leftPanelRef.current;
    if (!panel) return;
    if (leftCollapsed) {
      panel.expand();
    } else {
      panel.collapse();
    }
  };

  const toggleRightPanel = () => {
    const panel = rightPanelRef.current;
    if (!panel) return;
    if (rightCollapsed) {
      panel.expand();
    } else {
      panel.collapse();
    }
  };

  const focusGateSidebar = () => {
    setCommentTab("gate");
    if (rightCollapsed) {
      rightPanelRef.current?.expand();
    }
  };

  const handleCreateOpenChange = (open: boolean) => {
    setCreateOpen(open);
    setCreateError(null);
  };

  const handleCloneOpenChange = (open: boolean) => {
    setCloneOpen(open);
    setCloneError(null);
  };

  const handleCreateResume = async () => {
    if (!createTitle.trim()) return;
    setCreating(true);
    setCreateError(null);
    setActionError(null);
    try {
      const created = await api.createResume({
        title: createTitle.trim(),
        target_role: createRole.trim(),
        audience: createAudience,
        template_family: "asu",
        template_id: "asu-default",
        content: createEmptyResumeContent("asu-default", "asu"),
      });
      await fetchResumes();
      setCreateOpen(false);
      setCreateTitle("");
      setCreateRole("");
      navigate(`/studio/${created.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "新建简历失败");
    } finally {
      setCreating(false);
    }
  };

  const openCloneDialog = (presetAudience?: AudienceType) => {
    if (!resume) return;
    const nextAudience =
      presetAudience ?? (resume.audience === "hr" ? "tech" : "hr");
    const suffix =
      nextAudience === "hr" ? "HR 初筛版" : nextAudience === "tech" ? "技术面版" : "副本";
    setCloneAudience(nextAudience);
    setCloneTitle(`${resume.title}（${suffix}）`);
    setClonePair(nextAudience !== "general");
    setCloneError(null);
    setActionsOpen(false);
    setCloneOpen(true);
  };

  const handleCloneResume = async () => {
    if (!resume || !cloneTitle.trim()) return;
    setCloning(true);
    setCloneError(null);
    setActionError(null);
    try {
      const cloned = await api.cloneResume(resume.id, {
        title: cloneTitle.trim(),
        audience: cloneAudience,
        pair_with_source: clonePair,
      });
      await fetchResumes();
      setCloneOpen(false);
      navigate(`/studio/${cloned.id}`);
    } catch (err) {
      setCloneError(err instanceof Error ? err.message : "派生配对简历失败");
    } finally {
      setCloning(false);
    }
  };

  const handleImportedResume = async (created: ResumeRecord) => {
    setActionError(null);
    try {
      await fetchResumes();
      navigate(`/studio/${created.id}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "刷新导入简历列表失败");
    }
  };

  const handleUpdateCommentStatus = async (
    commentId: string,
    status: CommentStatus,
  ) => {
    setActionError(null);
    try {
      await updateCommentStatus(commentId, status);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "更新批注状态失败");
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    setActionError(null);
    try {
      await deleteComment(commentId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "删除批注失败");
    }
  };

  const handleSyncGates = async () => {
    setSyncingGates(true);
    setActionError(null);
    try {
      await syncGateComments();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "同步门禁意见失败");
    } finally {
      setSyncingGates(false);
    }
  };

  const blockerCount = gateReport?.blocker_count ?? 0;

  if (!initialized || switchingMode) {
    return (
      <div className="flex h-full items-center justify-center bg-[#eef2f6] text-xs text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand" />
        <span>{switchingMode ? "正在切换工作区..." : "正在初始化工作区..."}</span>
      </div>
    );
  }

  if (resumes.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-[#eef2f6] p-6">
        <div className="max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-brand-soft text-brand">
            <FileText className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-semibold text-slate-900">
              当前工作区暂无简历
            </h1>
            <p className="text-xs leading-relaxed text-slate-500">
              新建一份空白简历，或从已有 ASu HTML 简历导入，开始进行证据绑定、排版微调与门禁校验。
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <Button
              size="sm"
              onClick={() => {
                setCreateTitle("未命名简历");
                handleCreateOpenChange(true);
              }}
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>新建简历</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(true)}
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>从 ASu HTML 导入</span>
            </Button>
          </div>
          {actionError && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              {actionError}
            </div>
          )}
        </div>

        <Dialog open={createOpen} onOpenChange={handleCreateOpenChange}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>新建简历</DialogTitle>
              <DialogDescription>创建一份基于 ASu 默认模板的新简历文档。</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">简历标题</label>
                <Input
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  placeholder="例如：AI 全栈开发实习简历"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">目标岗位</label>
                <Input
                  value={createRole}
                  onChange={(e) => setCreateRole(e.target.value)}
                  placeholder="例如：后端开发实习生"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700">受众版本</label>
                <Select
                  value={createAudience}
                  onValueChange={(v) => setCreateAudience(v as AudienceType)}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(AUDIENCE_LABELS) as AudienceType[]).map((aud) => (
                      <SelectItem key={aud} value={aud} className="text-xs">
                        {AUDIENCE_LABELS[aud]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {createError && (
                <div
                  role="alert"
                  className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                >
                  {createError}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => handleCreateOpenChange(false)}>
                取消
              </Button>
              <Button
                disabled={!createTitle.trim() || creating}
                onClick={() => void handleCreateResume()}
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>创建</span>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <ImportHtmlDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          onImported={handleImportedResume}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* Studio Top Toolbar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleLeftPanel}
            title={leftCollapsed ? "展开编辑栏" : "收起编辑栏"}
            className={cn(!leftCollapsed && "bg-slate-100 text-slate-900")}
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </Button>

          {/* Resume Switcher */}
          <Select
            value={resume?.id ?? resumeId ?? ""}
            onValueChange={(nextId) => navigate(`/studio/${nextId}`)}
          >
            <SelectTrigger className="h-8 w-[220px] max-w-[30vw] border-slate-200 bg-slate-50/70 text-xs font-medium">
              <SelectValue placeholder="选择简历" />
            </SelectTrigger>
            <SelectContent>
              {resumes.map((item) => (
                <SelectItem key={item.id} value={item.id} className="text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="max-w-[160px] truncate">{item.title}</span>
                    <Badge
                      variant={
                        item.audience === "hr"
                          ? "brand"
                          : item.audience === "tech"
                            ? "secondary"
                            : "outline"
                      }
                      className="px-1 py-0 text-[9px]"
                    >
                      {AUDIENCE_LABELS[item.audience]}
                    </Badge>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Quick resume actions */}
          <Popover open={actionsOpen} onOpenChange={setActionsOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="xs" className="h-8 gap-1">
                <FilePlus2 className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">管理</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56 space-y-1 p-1.5" align="start">
              <button
                type="button"
                onClick={() => {
                  setActionsOpen(false);
                  setCreateTitle("新简历草稿");
                  setCreateOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-brand" />
                <span>新建空白简历</span>
              </button>
              <button
                type="button"
                disabled={!resume}
                onClick={() => openCloneDialog("hr")}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 text-slate-500" />
                <span>派生配对 HR 初筛版 (-hr)</span>
              </button>
              <button
                type="button"
                disabled={!resume}
                onClick={() => openCloneDialog("tech")}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 text-slate-500" />
                <span>派生配对技术面版 (-tech)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionsOpen(false);
                  setImportOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <FileUp className="h-3.5 w-3.5 text-slate-500" />
                <span>从 ASu HTML 导入</span>
              </button>
            </PopoverContent>
          </Popover>

          <div className="mx-0.5 h-4 w-px bg-slate-200" />

          {/* Template Picker */}
          <Button
            variant="outline"
            size="xs"
            className="h-8 gap-1.5"
            disabled={!resume}
            onClick={() => setTemplatePickerOpen(true)}
          >
            <LayoutTemplate className="h-3.5 w-3.5 text-brand" />
            <span className="max-w-[110px] truncate">
              {activeTemplateMeta?.name ?? resume?.template_id ?? "模板"}
            </span>
          </Button>

          {/* A4 Page Balance QA Meter */}
          {qaPages.length > 0 && (
            <div
              className="hidden items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 lg:flex"
              aria-label="A4 页面平衡度"
            >
              {qaPages.map((metric, idx) => {
                const isSingle = qaPages.length === 1;
                const isLast = idx === qaPages.length - 1;
                const status = evaluateQaPageStatus(metric, isSingle, isLast);
                return (
                  <span
                    key={metric.page}
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums",
                      status === "ok" && "bg-emerald-50 text-emerald-700",
                      status === "warning" && "bg-amber-50 text-amber-800",
                      status === "error" && "bg-rose-50 text-rose-700",
                    )}
                    title={
                      metric.overflowPx > 0
                        ? `第 ${metric.page} 页超出 Printable 区域 ${metric.overflowPx}px`
                        : `第 ${metric.page} 页填充度 ${metric.fill}%`
                    }
                  >
                    <span>
                      P{metric.page}: {metric.fill}%
                    </span>
                    {metric.overflowPx > 0 ? (
                      <span>+{metric.overflowPx}px 溢出</span>
                    ) : status === "ok" ? (
                      <Check className="h-2.5 w-2.5" />
                    ) : null}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Undo / Redo */}
          <div className="flex items-center">
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={undoStack.length === 0}
              onClick={undo}
              title="撤销 (Ctrl+Z)"
              aria-label="撤销"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={redoStack.length === 0}
              onClick={redo}
              title="重做 (Ctrl+Shift+Z)"
              aria-label="重做"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Save Status Pill */}
          <button
            type="button"
            onClick={() => {
              if (saveStatus === "error") void persistCurrentResume();
            }}
            className={cn(
              "hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium md:inline-flex",
              saveStatus === "saving" &&
                "border-brand-border bg-brand-soft text-brand",
              saveStatus === "saved" &&
                "border-slate-200 bg-slate-50 text-slate-600",
              saveStatus === "idle" &&
                "border-slate-200 bg-slate-50 text-slate-400",
              saveStatus === "error" &&
                "border-rose-200 bg-rose-50 text-rose-700 cursor-pointer",
            )}
            title={saveError ?? "自动保存状态"}
          >
            {saveStatus === "saving" && (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>保存中...</span>
              </>
            )}
            {saveStatus === "saved" && (
              <>
                <Check className="h-3 w-3 text-emerald-600" />
                <span>已保存</span>
              </>
            )}
            {saveStatus === "idle" && <span>已就绪</span>}
            {saveStatus === "error" && (
              <>
                <AlertCircle className="h-3 w-3" />
                <span>保存失败·重试</span>
              </>
            )}
          </button>

          {/* Snapshots */}
          <Button
            variant="outline"
            size="xs"
            className="h-8"
            disabled={!resume}
            onClick={() => setSnapshotsOpen(true)}
          >
            <History className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">快照</span>
          </Button>

          {/* Gate Badge */}
          {gateReport && (
            <button
              type="button"
              onClick={focusGateSidebar}
              className="cursor-pointer"
              title="查看门禁校验结果"
            >
              {blockerCount > 0 ? (
                <Badge variant="danger" className="h-7 px-2 text-[11px]">
                  <ShieldAlert className="h-3 w-3" />
                  <span className="tabular-nums">{blockerCount} 项阻断</span>
                </Badge>
              ) : (
                <Badge variant="success" className="h-7 px-2 text-[11px]">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>门禁通过</span>
                </Badge>
              )}
            </button>
          )}

          {/* Export Primary Action */}
          <Button
            size="sm"
            className="h-8"
            disabled={!resume}
            onClick={() => setExportOpen(true)}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出</span>
          </Button>

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleRightPanel}
            title={rightCollapsed ? "展开批注栏" : "收起批注栏"}
            className={cn(!rightCollapsed && "bg-slate-100 text-slate-900")}
          >
            <PanelRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {(loadError || actionError) && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{actionError ?? loadError}</span>
          </div>
          {actionError && (
            <button
              type="button"
              aria-label="关闭操作错误提示"
              onClick={() => setActionError(null)}
              className="rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* 3-Pane Resizable Workbench */}
      {resume ? (
        <div className="min-h-0 flex-1">
          <PanelGroup
            direction="horizontal"
            autoSaveId="resume-studio-layout-v1"
          >
            <Panel
              ref={leftPanelRef}
              defaultSize={30}
              minSize={20}
              maxSize={46}
              collapsible
              collapsedSize={0}
              onCollapse={() => setLeftCollapsed(true)}
              onExpand={() => setLeftCollapsed(false)}
              className="min-w-0"
            >
              <ResumeEditorPanel
                resume={resume}
                claims={claims}
                activeTemplateMeta={activeTemplateMeta}
                pairedResumeTitle={pairedResumeTitle}
                onUpdateMeta={updateMeta}
                onUpdateContent={updateContent}
              />
            </Panel>

            <PanelResizeHandle className="relative w-1 bg-slate-200 transition-colors hover:bg-brand/60 data-[resize-handle-active]:bg-brand" />

            <Panel defaultSize={48} minSize={30} className="min-w-0">
              <CanvasPreview
                previewHtml={previewHtml}
                content={resume.content}
                claims={claims}
                zoom={zoom}
                onZoomChange={setZoom}
                selectedNode={selectedNode}
                onSelectNode={selectNode}
                onQaMetrics={setQaPages}
                highlightRequest={highlightRequest}
                onSaveNodeText={updateSelectedNodeText}
                onBindNodeClaim={bindSelectedNodeClaim}
                onAddComment={addComment}
                loading={loading}
              />
            </Panel>

            <PanelResizeHandle className="relative w-1 bg-slate-200 transition-colors hover:bg-brand/60 data-[resize-handle-active]:bg-brand" />

            <Panel
              ref={rightPanelRef}
              defaultSize={22}
              minSize={16}
              maxSize={38}
              collapsible
              collapsedSize={0}
              onCollapse={() => setRightCollapsed(true)}
              onExpand={() => setRightCollapsed(false)}
              className="min-w-0"
            >
              <CommentSidebar
                comments={comments}
                activeTab={commentTab}
                onTabChange={setCommentTab}
                onHighlightNode={requestHighlightNode}
                onUpdateStatus={handleUpdateCommentStatus}
                onDelete={handleDeleteComment}
                onSyncGates={handleSyncGates}
                syncing={syncingGates}
              />
            </Panel>
          </PanelGroup>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center bg-[#eef2f6] text-xs text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand" />
          <span>正在加载简历工作台...</span>
        </div>
      )}

      {/* Modals & Drawers */}
      {resume && (
        <>
          <TemplatePickerModal
            open={templatePickerOpen}
            onOpenChange={setTemplatePickerOpen}
            templates={htmlTemplates}
            activeTemplateId={resume.template_id}
            onSelect={(tplId) => void switchTemplate(tplId)}
          />

          <ExportDialog
            open={exportOpen}
            onOpenChange={setExportOpen}
            resume={resume}
            gateReport={gateReport}
            onLocateNode={(nodeId) => requestHighlightNode(nodeId)}
            onExported={() => {
              const targetId = resume.id;
              void api
                .getSnapshots(targetId)
                .then((snaps) => {
                  if (useStudioStore.getState().resume?.id === targetId) {
                    useStudioStore.setState({ snapshots: snaps });
                  }
                })
                .catch((err) => {
                  setActionError(
                    err instanceof Error ? err.message : "刷新导出快照列表失败",
                  );
                });
            }}
          />

          <SnapshotDrawer
            open={snapshotsOpen}
            onOpenChange={setSnapshotsOpen}
            snapshots={snapshots}
            onCreateSnapshot={createSnapshot}
            onRestoreSnapshot={restoreSnapshot}
          />
        </>
      )}

      <ImportHtmlDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={handleImportedResume}
      />

      {/* Create Resume Dialog */}
      <Dialog open={createOpen} onOpenChange={handleCreateOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>新建简历</DialogTitle>
            <DialogDescription>创建一份基于 ASu 默认模板的新简历文档。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">简历标题</label>
              <Input
                value={createTitle}
                onChange={(e) => setCreateTitle(e.target.value)}
                placeholder="例如：AI 全栈开发实习简历"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">目标岗位</label>
              <Input
                value={createRole}
                onChange={(e) => setCreateRole(e.target.value)}
                placeholder="例如：后端开发实习生"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">受众版本</label>
              <Select
                value={createAudience}
                onValueChange={(v) => setCreateAudience(v as AudienceType)}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(AUDIENCE_LABELS) as AudienceType[]).map((aud) => (
                    <SelectItem key={aud} value={aud} className="text-xs">
                      {AUDIENCE_LABELS[aud]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {createError && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {createError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleCreateOpenChange(false)}>
              取消
            </Button>
            <Button
              disabled={!createTitle.trim() || creating}
              onClick={() => void handleCreateResume()}
            >
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>创建</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Clone / Pair Dual-Edition Dialog */}
      <Dialog open={cloneOpen} onOpenChange={handleCloneOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>克隆 / 派生配对双版</DialogTitle>
            <DialogDescription>
              基于当前简历派生 HR 初筛版（-hr）或技术面版（-tech），并自动开启配对一致性校验。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">新简历标题</label>
              <Input
                value={cloneTitle}
                onChange={(e) => setCloneTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700">受众定位</label>
              <Select
                value={cloneAudience}
                onValueChange={(v) => setCloneAudience(v as AudienceType)}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(AUDIENCE_LABELS) as AudienceType[]).map((aud) => (
                    <SelectItem key={aud} value={aud} className="text-xs">
                      {AUDIENCE_LABELS[aud]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={clonePair}
                onChange={(e) => setClonePair(e.target.checked)}
                className="accent-[#2458B8]"
              />
              <span>与当前简历建立配对关系（双向时间/岗位一致性告警）</span>
            </label>
            {cloneError && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {cloneError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleCloneOpenChange(false)}>
              取消
            </Button>
            <Button
              disabled={!cloneTitle.trim() || cloning}
              onClick={() => void handleCloneResume()}
            >
              {cloning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>确认派生</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
