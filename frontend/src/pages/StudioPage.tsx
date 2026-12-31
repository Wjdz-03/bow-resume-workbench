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
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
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
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { ResumeImportDialog } from "@/components/import/ResumeImportDialog";
import {
  AiPolishDialog,
  type AiPolishTarget,
} from "@/components/studio/AiPolishDialog";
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
  setNodeText,
} from "@/lib/previewProtocol";
import { useStudioStore } from "@/stores/useStudioStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { cn } from "@/lib/utils";
import type {
  AiPolishCandidate,
  AudienceType,
  CommentStatus,
  JobMatchRecord,
  ResumeCommentRecord,
  ResumeImportCommitResponse,
  ResumeRecord,
} from "@/types/api";

type CompactPaneTab = "editor" | "canvas" | "comments";

export function StudioPage() {
  const { resumeId } = useParams<{ resumeId?: string }>();
  const navigate = useNavigate();

  const workspaceMode = useWorkspaceStore((s) => s.mode);
  const initialized = useWorkspaceStore((s) => s.initialized);
  const switchingMode = useWorkspaceStore((s) => s.switchingMode);
  const resumes = useWorkspaceStore((s) => s.resumes);
  const claims = useWorkspaceStore((s) => s.claims);
  const htmlTemplates = useWorkspaceStore((s) => s.templates.html);
  const fetchClaims = useWorkspaceStore((s) => s.fetchClaims);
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

  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false,
  );
  const [compactTab, setCompactTab] = useState<CompactPaneTab>("canvas");

  const [resumeSwitcherOpen, setResumeSwitcherOpen] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [aiImportOpen, setAiImportOpen] = useState(false);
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
  const [polishTarget, setPolishTarget] = useState<AiPolishTarget | null>(null);
  const [linkedMatch, setLinkedMatch] = useState<JobMatchRecord | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setIsCompactViewport(window.innerWidth < 1024);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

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
  }, [
    initialized,
    switchingMode,
    workspaceMode,
    resumeId,
    resumes,
    resume?.id,
    loadResume,
    navigate,
  ]);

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

  // Load linked JobMatchRecord when editing a JD-derived resume (for Recommended Claims Pool).
  useEffect(() => {
    const mid = resume?.match_id;
    if (!mid) {
      setLinkedMatch(null);
      return;
    }
    const controller = new AbortController();
    void api
      .getMatch(mid, controller.signal)
      .then((m) => setLinkedMatch(m))
      .catch(() => {
        if (!controller.signal.aborted) setLinkedMatch(null);
      });
    return () => controller.abort();
  }, [resume?.match_id, workspaceMode]);

  const openCommentsCount = useMemo(
    () => comments.filter((c) => c.status === "open").length,
    [comments],
  );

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
    if (isCompactViewport) {
      setCompactTab("comments");
    } else if (rightCollapsed) {
      rightPanelRef.current?.expand();
    }
  };

  const handleHighlightFromSidebar = (nodeId: string) => {
    if (isCompactViewport) {
      setCompactTab("canvas");
    }
    requestHighlightNode(nodeId);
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
      nextAudience === "hr"
        ? "HR 初筛版"
        : nextAudience === "tech"
          ? "技术面版"
          : "副本";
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
      setActionError(
        err instanceof Error ? err.message : "刷新导入简历列表失败",
      );
    }
  };

  const handleAiImportCompleted = async (result: ResumeImportCommitResponse) => {
    setActionError(null);
    try {
      await fetchClaims();
      if (result.resume) {
        await fetchResumes();
        navigate(`/studio/${result.resume.id}`);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "刷新 AI 导入结果失败",
      );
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

  const handleOpenPolishFromComment = (comment: ResumeCommentRecord) => {
    handleHighlightFromSidebar(comment.node_id);
    setPolishTarget({ nodeId: comment.node_id, comment });
  };

  const handleAdoptAiPolish = async ({
    nodeId,
    hasLabel,
    candidate,
    commentId,
  }: {
    nodeId: string;
    hasLabel: boolean;
    candidate: AiPolishCandidate;
    commentId?: string | null;
  }) => {
    if (!resume) return;
    setActionError(null);
    // Freeze pre-AI snapshot first so user can always roll back cleanly.
    await persistCurrentResume();
    await createSnapshot("AI 改写前备份");
    updateContent(
      (prev) =>
        setNodeText(prev, nodeId, {
          label: hasLabel ? candidate.label : undefined,
          text: candidate.text,
        }),
      { recordUndo: true, immediate: false },
    );
    if (commentId) {
      const updated = await api.updateComment(resume.id, commentId, {
        status: "resolved",
        suggested_text: candidate.text,
      });
      useStudioStore.setState((state) => ({
        comments: state.comments.map((c) => (c.id === commentId ? updated : c)),
      }));
    }
    await persistCurrentResume();
    requestHighlightNode(nodeId);
  };

  const blockerCount = gateReport?.blocker_count ?? 0;
  const warningCount = gateReport?.warning_count ?? 0;

  if (!initialized || switchingMode) {
    return (
      <div className="flex h-full items-center justify-center text-[13px] text-ink-muted">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand" />
        <span>{switchingMode ? "正在切换工作区..." : "正在初始化工作区..."}</span>
      </div>
    );
  }

  if (resumes.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md space-y-4 rounded-[16px] border border-border-hairline bg-surface p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] border border-brand-border bg-brand-soft text-accent-text">
            <FileText className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-ink">
              当前工作区暂无简历
            </h1>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              新建一份空白简历，或从已有 ASu HTML 简历导入，开始进行证据绑定、排版微调与门禁校验。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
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
              onClick={() => setImportOpen(true)}
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>从 ASu HTML 导入</span>
            </Button>
          </div>
          {actionError && (
            <div
              role="alert"
              className="rounded-[8px] border border-negative-border bg-negative-soft px-3 py-2 text-xs text-negative"
            >
              {actionError}
            </div>
          )}
        </div>

        <Dialog open={createOpen} onOpenChange={handleCreateOpenChange}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>新建简历</DialogTitle>
              <DialogDescription>
                创建一份基于 ASu 默认模板的新简历文档。
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  简历标题
                </label>
                <Input
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  placeholder="例如：AI 全栈开发实习简历"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  目标岗位
                </label>
                <Input
                  value={createRole}
                  onChange={(e) => setCreateRole(e.target.value)}
                  placeholder="例如：后端开发实习生"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-ink-secondary">
                  受众版本
                </label>
                <Select
                  value={createAudience}
                  onValueChange={(v) => setCreateAudience(v as AudienceType)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(AUDIENCE_LABELS) as AudienceType[]).map(
                      (aud) => (
                        <SelectItem key={aud} value={aud}>
                          {AUDIENCE_LABELS[aud]}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </div>
              {createError && (
                <div
                  role="alert"
                  className="rounded-[8px] border border-negative-border bg-negative-soft px-3 py-2 text-xs text-negative"
                >
                  {createError}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => handleCreateOpenChange(false)}
              >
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

        <ResumeImportDialog
          open={aiImportOpen}
          onOpenChange={setAiImportOpen}
          defaultMode="ledger_and_resume"
          onCompleted={handleAiImportCompleted}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Slim macOS Document Subbar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border-hairline bg-surface/95 px-3 lg:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {!isCompactViewport && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={toggleLeftPanel}
              title={leftCollapsed ? "展开编辑栏" : "收起编辑栏"}
              aria-label={leftCollapsed ? "展开编辑栏" : "收起编辑栏"}
              className={cn(!leftCollapsed && "border-brand-border/60 text-ink")}
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </Button>
          )}

          {/* Resume Title H1 + Switcher Popover + Audience Pill */}
          <Popover
            open={resumeSwitcherOpen}
            onOpenChange={setResumeSwitcherOpen}
          >
            <PopoverTrigger asChild>
              <div
                role="button"
                tabIndex={0}
                aria-label="切换简历"
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setResumeSwitcherOpen((prev) => !prev);
                  }
                }}
                className="flex min-w-0 max-w-[300px] items-center gap-2 rounded-[8px] px-2 py-1 transition-colors hover:bg-surface-raised cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
              >
                <h1 className="truncate text-[15px] font-semibold leading-tight tracking-tight text-ink">
                  {resume?.title ?? "简历工作室"}
                </h1>
                {resume && (
                  <Badge
                    variant={
                      resume.audience === "hr"
                        ? "danger"
                        : resume.audience === "tech"
                          ? "success"
                          : "info"
                    }
                    className="hidden sm:inline-flex"
                  >
                    {AUDIENCE_LABELS[resume.audience]}
                  </Badge>
                )}
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              </div>
            </PopoverTrigger>
            <PopoverContent className="w-76 p-1.5" align="start">
              <div className="px-2 py-1 text-xs font-medium text-ink-muted">
                切换简历文档（{resumes.length}）
              </div>
              <div className="mt-1 max-h-64 space-y-0.5 overflow-y-auto">
                {resumes.map((item) => {
                  const isCurrent = item.id === (resume?.id ?? resumeId);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setResumeSwitcherOpen(false);
                        navigate(`/studio/${item.id}`);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-2 text-left text-[13px] transition-colors cursor-pointer",
                        isCurrent
                          ? "bg-surface-active font-semibold text-ink"
                          : "text-ink-secondary hover:bg-surface-raised hover:text-ink",
                      )}
                    >
                      <span className="truncate">{item.title}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge
                          variant={
                            item.audience === "hr"
                              ? "danger"
                              : item.audience === "tech"
                                ? "success"
                                : "info"
                          }
                          className="px-2 py-0 text-[11px]"
                        >
                          {AUDIENCE_LABELS[item.audience]}
                        </Badge>
                        {isCurrent && <Check className="h-3.5 w-3.5 text-brand" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>

          {/* Manage Resume Popover */}
          <Popover open={actionsOpen} onOpenChange={setActionsOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="xs" className="hidden sm:inline-flex">
                <span>管理</span>
                <ChevronDown className="h-3 w-3 text-ink-muted" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-60 space-y-0.5 p-1.5" align="start">
              <button
                type="button"
                onClick={() => {
                  setActionsOpen(false);
                  setCreateTitle("新简历草稿");
                  setCreateOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-[13px] text-ink transition-colors hover:bg-surface-active cursor-pointer"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-brand" />
                <span>新建空白简历</span>
              </button>
              <button
                type="button"
                disabled={!resume}
                onClick={() => openCloneDialog("hr")}
                className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-[13px] text-ink transition-colors hover:bg-surface-active disabled:opacity-50 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 text-negative" />
                <span>派生配对 HR 初筛版 (-hr)</span>
              </button>
              <button
                type="button"
                disabled={!resume}
                onClick={() => openCloneDialog("tech")}
                className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-[13px] text-ink transition-colors hover:bg-surface-active disabled:opacity-50 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 text-positive" />
                <span>派生配对技术面版 (-tech)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionsOpen(false);
                  setAiImportOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-[13px] text-ink transition-colors hover:bg-surface-active cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-accent-text" />
                <span>AI 导入简历</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionsOpen(false);
                  setImportOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-[13px] text-ink transition-colors hover:bg-surface-active cursor-pointer"
              >
                <FileUp className="h-3.5 w-3.5 text-info" />
                <span>从 ASu HTML 导入</span>
              </button>
            </PopoverContent>
          </Popover>

          {/* 19-Template Picker Button matching ui/1.jpeg */}
          <Button
            variant="outline"
            size="xs"
            className="hidden gap-1.5 md:inline-flex"
            disabled={!resume}
            onClick={() => setTemplatePickerOpen(true)}
            title="选择简历版式（共 19 款 HTML）"
          >
            <LayoutTemplate className="h-3.5 w-3.5 text-brand" />
            <span className="max-w-[140px] truncate">
              {activeTemplateMeta?.name ?? "19款 HTML 版式选择器"}
            </span>
          </Button>
        </div>

        {/* Right Controls matching ui/1.jpeg */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Save status indicator */}
          <button
            type="button"
            onClick={() => {
              if (saveStatus === "error") void persistCurrentResume();
            }}
            className={cn(
              "hidden items-center gap-1.5 text-xs font-medium xl:inline-flex",
              saveStatus === "saving" && "text-brand",
              saveStatus === "saved" && "text-positive",
              saveStatus === "idle" && "text-ink-muted",
              saveStatus === "error" &&
                "text-negative cursor-pointer hover:underline",
            )}
            title={saveError ?? "自动保存状态"}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                saveStatus === "saving" && "bg-brand",
                saveStatus === "saved" && "bg-positive",
                saveStatus === "idle" && "bg-positive/75",
                saveStatus === "error" && "bg-negative",
              )}
            />
            <span>
              {saveStatus === "saving"
                ? "正在保存..."
                : saveStatus === "saved"
                  ? "已自动保存"
                  : saveStatus === "error"
                    ? "保存失败·重试"
                    : "已就绪"}
            </span>
          </button>

          {/* Undo / Redo */}
          <div className="hidden items-center gap-0.5 rounded-[8px] border border-border-hairline bg-surface-muted p-0.5 lg:flex">
            <Button
              variant="ghost"
              size="icon-sm"
              className="h-6 w-6"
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
              className="h-6 w-6"
              disabled={redoStack.length === 0}
              onClick={redo}
              title="重做 (Ctrl+Shift+Z)"
              aria-label="重做"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Snapshots */}
          <Button
            variant="outline"
            size="xs"
            className="hidden md:inline-flex"
            disabled={!resume}
            onClick={() => setSnapshotsOpen(true)}
          >
            <History className="h-3.5 w-3.5 text-info" />
            <span>历史快照</span>
          </Button>

          {/* Gate Status Pill (Blockers | Warnings) matching ui/1.jpeg */}
          {gateReport && (
            <button
              type="button"
              onClick={focusGateSidebar}
              className="hidden sm:inline-flex cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
              title="查看门禁校验结果"
            >
              {blockerCount > 0 || warningCount > 0 ? (
                <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-negative-border bg-negative-soft px-3 text-xs font-medium tabular-nums">
                  {blockerCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-negative">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {blockerCount} 项阻断
                    </span>
                  )}
                  {blockerCount > 0 && warningCount > 0 && (
                    <span className="text-border-strong">|</span>
                  )}
                  {warningCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-warning">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {warningCount} 项告警
                    </span>
                  )}
                </span>
              ) : (
                <Badge variant="success" className="h-7 px-3 text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>门禁通过</span>
                </Badge>
              )}
            </button>
          )}

          {/* Single Prominent Export CTA */}
          <Button
            size="sm"
            className="h-8 px-3.5 font-medium"
            disabled={!resume}
            onClick={() => setExportOpen(true)}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出</span>
          </Button>

          {!isCompactViewport && (
            <Button
              variant="outline"
              size="icon-sm"
              onClick={toggleRightPanel}
              title={rightCollapsed ? "展开批注栏" : "收起批注栏"}
              aria-label={rightCollapsed ? "展开批注栏" : "收起批注栏"}
              className={cn(!rightCollapsed && "border-brand-border/60 text-ink")}
            >
              <PanelRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {(loadError || actionError) && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-negative-border bg-negative-soft px-4 py-2 text-xs text-negative"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{actionError ?? loadError}</span>
          </div>
          {actionError && (
            <button
              type="button"
              aria-label="关闭操作错误提示"
              onClick={() => setActionError(null)}
              className="rounded p-0.5 text-negative transition-colors hover:bg-surface-active cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Compact Viewport (<1024px) Single-Pane Switcher */}
      {resume && isCompactViewport && (
        <div className="flex shrink-0 items-center gap-4 border-b border-border-hairline bg-surface px-4">
          {(
            [
              { id: "editor", label: "内容编辑" },
              { id: "canvas", label: "A4 画布" },
              {
                id: "comments",
                label:
                  openCommentsCount > 0
                    ? `批注与门禁 (${openCommentsCount})`
                    : "批注与门禁",
              },
            ] as const
          ).map((tab) => {
            const active = compactTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCompactTab(tab.id)}
                className={cn(
                  "relative -mb-px border-b-2 px-1 py-2.5 text-[13px] font-medium transition-colors cursor-pointer",
                  active
                    ? "border-brand font-semibold text-brand"
                    : "border-transparent text-ink-muted hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Main 3-Pane Studio Workspace matching ui/1.jpeg */}
      {resume ? (
        isCompactViewport ? (
          <div className="min-h-0 flex-1 overflow-hidden p-2.5">
            {compactTab === "editor" && (
              <ResumeEditorPanel
                resume={resume}
                claims={claims}
                activeTemplateMeta={activeTemplateMeta}
                pairedResumeTitle={pairedResumeTitle}
                linkedMatch={linkedMatch}
                onNavigateToMatch={(mid) => navigate(`/matches/${mid}`)}
                onUpdateMeta={updateMeta}
                onUpdateContent={updateContent}
              />
            )}
            {compactTab === "canvas" && (
              <CanvasPreview
                previewHtml={previewHtml}
                content={resume.content}
                claims={claims}
                gateReport={gateReport}
                comments={comments}
                zoom={zoom}
                onZoomChange={setZoom}
                selectedNode={selectedNode}
                onSelectNode={selectNode}
                qaPages={qaPages}
                onQaMetrics={setQaPages}
                highlightRequest={highlightRequest}
                onSaveNodeText={updateSelectedNodeText}
                onBindNodeClaim={bindSelectedNodeClaim}
                onAddComment={addComment}
                onAiPolishNode={(node) =>
                  setPolishTarget({ nodeId: node.nodeId, comment: null })
                }
                loading={loading}
              />
            )}
            {compactTab === "comments" && (
              <CommentSidebar
                comments={comments}
                activeTab={commentTab}
                onTabChange={setCommentTab}
                onHighlightNode={handleHighlightFromSidebar}
                onUpdateStatus={handleUpdateCommentStatus}
                onDelete={handleDeleteComment}
                onAiPolish={handleOpenPolishFromComment}
                onSyncGates={handleSyncGates}
                syncing={syncingGates}
              />
            )}
          </div>
        ) : (
          <div className="min-h-0 flex-1 p-3">
            <PanelGroup
              direction="horizontal"
              autoSaveId="bow-resume-studio-layout-v3"
            >
              <Panel
                ref={leftPanelRef}
                defaultSize={25}
                minSize={20}
                maxSize={40}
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
                  linkedMatch={linkedMatch}
                  onNavigateToMatch={(mid) => navigate(`/matches/${mid}`)}
                  onUpdateMeta={updateMeta}
                  onUpdateContent={updateContent}
                />
              </Panel>

              <PanelResizeHandle className="relative mx-1 w-1 rounded-full bg-transparent transition-colors hover:bg-brand/60 data-[resize-handle-active]:bg-brand" />

              <Panel defaultSize={53} minSize={34} className="min-w-0">
                <CanvasPreview
                  previewHtml={previewHtml}
                  content={resume.content}
                  claims={claims}
                  gateReport={gateReport}
                  comments={comments}
                  zoom={zoom}
                  onZoomChange={setZoom}
                  selectedNode={selectedNode}
                  onSelectNode={selectNode}
                  qaPages={qaPages}
                  onQaMetrics={setQaPages}
                  highlightRequest={highlightRequest}
                  onSaveNodeText={updateSelectedNodeText}
                  onBindNodeClaim={bindSelectedNodeClaim}
                  onAddComment={addComment}
                  onAiPolishNode={(node) =>
                    setPolishTarget({ nodeId: node.nodeId, comment: null })
                  }
                  loading={loading}
                />
              </Panel>

              <PanelResizeHandle className="relative mx-1 w-1 rounded-full bg-transparent transition-colors hover:bg-brand/60 data-[resize-handle-active]:bg-brand" />

              <Panel
                ref={rightPanelRef}
                defaultSize={22}
                minSize={18}
                maxSize={34}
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
                  onHighlightNode={handleHighlightFromSidebar}
                  onUpdateStatus={handleUpdateCommentStatus}
                  onDelete={handleDeleteComment}
                  onAiPolish={handleOpenPolishFromComment}
                  onSyncGates={handleSyncGates}
                  syncing={syncingGates}
                />
              </Panel>
            </PanelGroup>
          </div>
        )
      ) : !loading && loadError ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-sm space-y-3 rounded-[14px] border border-border-hairline bg-surface p-6 text-center">
            <AlertCircle className="mx-auto h-6 w-6 text-negative" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-ink">加载简历失败</p>
              <p className="text-xs leading-relaxed text-ink-muted">
                {loadError}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const targetId = resumeId ?? resumes[0]?.id;
                if (targetId) void loadResume(targetId);
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重新加载</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-[13px] text-ink-muted">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand" />
          <span>正在加载 Resume_Workbench...</span>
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
            onLocateNode={(nodeId) => handleHighlightFromSidebar(nodeId)}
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

          <AiPolishDialog
            open={polishTarget !== null}
            onOpenChange={(next) => {
              if (!next) setPolishTarget(null);
            }}
            resume={resume}
            claims={claims}
            target={polishTarget}
            onAdopt={handleAdoptAiPolish}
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
            <DialogDescription>
              创建一份基于 ASu 默认模板的新简历文档。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                简历标题
              </label>
              <Input
                value={createTitle}
                onChange={(e) => setCreateTitle(e.target.value)}
                placeholder="例如：AI 全栈开发实习简历"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                目标岗位
              </label>
              <Input
                value={createRole}
                onChange={(e) => setCreateRole(e.target.value)}
                placeholder="例如：后端开发实习生"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                受众版本
              </label>
              <Select
                value={createAudience}
                onValueChange={(v) => setCreateAudience(v as AudienceType)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(AUDIENCE_LABELS) as AudienceType[]).map(
                    (aud) => (
                      <SelectItem key={aud} value={aud}>
                        {AUDIENCE_LABELS[aud]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </div>
            {createError && (
              <div
                role="alert"
                className="rounded-[8px] border border-negative-border bg-negative-soft px-3 py-2 text-xs text-negative"
              >
                {createError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => handleCreateOpenChange(false)}
            >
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
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                新简历标题
              </label>
              <Input
                value={cloneTitle}
                onChange={(e) => setCloneTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                受众定位
              </label>
              <Select
                value={cloneAudience}
                onValueChange={(v) => setCloneAudience(v as AudienceType)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(AUDIENCE_LABELS) as AudienceType[]).map(
                    (aud) => (
                      <SelectItem key={aud} value={aud}>
                        {AUDIENCE_LABELS[aud]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-[8px] border border-border-hairline bg-surface-muted px-3 py-2.5 text-xs text-ink-secondary">
              <input
                type="checkbox"
                checked={clonePair}
                onChange={(e) => setClonePair(e.target.checked)}
                className="accent-brand"
              />
              <span>与当前简历建立配对关系（双向时间/岗位一致性告警）</span>
            </label>
            {cloneError && (
              <div
                role="alert"
                className="rounded-[8px] border border-negative-border bg-negative-soft px-3 py-2 text-xs text-negative"
              >
                {cloneError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => handleCloneOpenChange(false)}
            >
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

      <ResumeImportDialog
        open={aiImportOpen}
        onOpenChange={setAiImportOpen}
        defaultMode="ledger_and_resume"
        onCompleted={handleAiImportCompleted}
      />
    </div>
  );
}
