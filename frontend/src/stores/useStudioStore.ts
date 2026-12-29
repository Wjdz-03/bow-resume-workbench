import { create } from "zustand";
import { api } from "@/lib/api";
import {
  setNodeText,
  type QaPageMetric,
  type SelectedNodeInfo,
} from "@/lib/previewProtocol";
import {
  registerWorkspaceResetHook,
  useWorkspaceStore,
} from "@/stores/useWorkspaceStore";
import type {
  AudienceType,
  CanonicalResumeContent,
  CommentCreateRequest,
  CommentStatus,
  GateReport,
  ResumeCommentRecord,
  ResumeRecord,
  SnapshotSummary,
} from "@/types/api";

const MAX_HISTORY = 30;
const AUTOSAVE_DEBOUNCE_MS = 400;

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let activeSaveAbort: AbortController | null = null;
let activeLoadAbort: AbortController | null = null;
let activePreviewAbort: AbortController | null = null;
let loadSeq = 0;
let previewSeq = 0;
let localRevision = 0;

function cloneContent(content: CanonicalResumeContent): CanonicalResumeContent {
  if (typeof structuredClone === "function") {
    return structuredClone(content);
  }
  return JSON.parse(JSON.stringify(content)) as CanonicalResumeContent;
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException
      ? err.name === "AbortError"
      : err instanceof Error && err.name === "AbortError"
  );
}

export interface StudioHighlightRequest {
  nodeId: string;
  nonce: number;
}

export type StudioZoomMode = "auto" | 0.75 | 0.9 | 1.0;

export interface StudioState {
  resume: ResumeRecord | null;
  previewHtml: string;
  gateReport: GateReport | null;
  comments: ResumeCommentRecord[];
  snapshots: SnapshotSummary[];
  qaPages: QaPageMetric[];
  selectedNode: SelectedNodeInfo | null;
  highlightRequest: StudioHighlightRequest | null;
  saveStatus: "idle" | "saving" | "saved" | "error";
  saveError: string | null;
  lastSavedAt: string | null;
  loading: boolean;
  loadError: string | null;
  undoStack: CanonicalResumeContent[];
  redoStack: CanonicalResumeContent[];
  zoom: StudioZoomMode;
  saveSeq: number;

  loadResume: (resumeId: string) => Promise<void>;
  loadResumeIntoState: (resume: ResumeRecord) => void;
  updateMeta: (patch: {
    title?: string;
    target_role?: string;
    audience?: AudienceType;
    paired_resume_id?: string | null;
  }) => void;
  updateContent: (
    updater: (prev: CanonicalResumeContent) => CanonicalResumeContent,
    options?: { recordUndo?: boolean; immediate?: boolean },
  ) => void;
  persistCurrentResume: () => Promise<void>;
  refreshPreview: () => Promise<void>;
  undo: () => void;
  redo: () => void;
  switchTemplate: (templateId: string) => Promise<void>;
  selectNode: (node: SelectedNodeInfo | null) => void;
  requestHighlightNode: (nodeId: string) => void;
  updateSelectedNodeText: (label: string | undefined, text: string) => void;
  bindSelectedNodeClaim: (claimId: string | null) => void;
  setQaPages: (pages: QaPageMetric[]) => void;
  setZoom: (zoom: StudioZoomMode) => void;
  addComment: (req: CommentCreateRequest) => Promise<ResumeCommentRecord | null>;
  updateCommentStatus: (
    commentId: string,
    status: CommentStatus,
  ) => Promise<void>;
  deleteComment: (commentId: string) => Promise<void>;
  syncGateComments: () => Promise<void>;
  createSnapshot: (label: string) => Promise<SnapshotSummary | null>;
  restoreSnapshot: (snapshotId: string) => Promise<ResumeRecord | null>;
  cancelPendingSaves: () => void;
  resetStudio: () => void;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  resume: null,
  previewHtml: "",
  gateReport: null,
  comments: [],
  snapshots: [],
  qaPages: [],
  selectedNode: null,
  highlightRequest: null,
  saveStatus: "idle",
  saveError: null,
  lastSavedAt: null,
  loading: false,
  loadError: null,
  undoStack: [],
  redoStack: [],
  zoom: "auto",
  saveSeq: 0,

  cancelPendingSaves: () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (activeSaveAbort) {
      activeSaveAbort.abort();
      activeSaveAbort = null;
    }
    if (activeLoadAbort) {
      activeLoadAbort.abort();
      activeLoadAbort = null;
    }
    if (activePreviewAbort) {
      activePreviewAbort.abort();
      activePreviewAbort = null;
    }
    loadSeq += 1;
    previewSeq += 1;
    set((state) => ({ saveSeq: state.saveSeq + 1 }));
  },

  resetStudio: () => {
    get().cancelPendingSaves();
    localRevision = 0;
    set({
      resume: null,
      previewHtml: "",
      gateReport: null,
      comments: [],
      snapshots: [],
      qaPages: [],
      selectedNode: null,
      highlightRequest: null,
      saveStatus: "idle",
      saveError: null,
      lastSavedAt: null,
      loading: false,
      loadError: null,
      undoStack: [],
      redoStack: [],
    });
  },

  loadResumeIntoState: (resume: ResumeRecord) => {
    get().cancelPendingSaves();
    localRevision = 0;
    set({
      resume,
      previewHtml: "",
      gateReport: null,
      comments: [],
      snapshots: [],
      qaPages: [],
      selectedNode: null,
      highlightRequest: null,
      saveStatus: "idle",
      saveError: null,
      lastSavedAt: resume.updated_at ?? null,
      loading: false,
      loadError: null,
      undoStack: [],
      redoStack: [],
    });
  },

  loadResume: async (resumeId: string) => {
    get().cancelPendingSaves();
    const myLoadSeq = loadSeq;
    const controller = new AbortController();
    activeLoadAbort = controller;
    localRevision = 0;

    const isDifferentResume = get().resume?.id !== resumeId;
    set({
      ...(isDifferentResume
        ? {
            resume: null,
            previewHtml: "",
            comments: [],
            snapshots: [],
            gateReport: null,
            qaPages: [],
            selectedNode: null,
            lastSavedAt: null,
          }
        : {}),
      loading: true,
      loadError: null,
      selectedNode: null,
      highlightRequest: null,
      qaPages: [],
      undoStack: [],
      redoStack: [],
      saveStatus: "idle",
      saveError: null,
    });

    try {
      const [resume, comments, snapshots, preview] = await Promise.all([
        api.getResume(resumeId, controller.signal),
        api.getComments(resumeId, undefined, controller.signal),
        api.getSnapshots(resumeId),
        api.previewResume(resumeId, {}, controller.signal),
      ]);
      if (controller.signal.aborted || myLoadSeq !== loadSeq) return;
      set({
        resume,
        comments,
        snapshots,
        previewHtml: preview.html,
        gateReport: preview.gate_report,
        lastSavedAt: resume.updated_at ?? null,
        loading: false,
        loadError: null,
      });
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || myLoadSeq !== loadSeq) {
        return;
      }
      const message = err instanceof Error ? err.message : "加载简历失败";
      set({ loading: false, loadError: message });
    } finally {
      if (activeLoadAbort === controller) {
        activeLoadAbort = null;
      }
    }
  },

  updateMeta: (patch) => {
    const current = get().resume;
    if (!current) return;
    localRevision += 1;
    set({
      resume: {
        ...current,
        ...patch,
      },
      saveStatus: "saving",
      saveError: null,
    });
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void get().persistCurrentResume();
    }, AUTOSAVE_DEBOUNCE_MS);
  },

  updateContent: (updater, options) => {
    const current = get().resume;
    if (!current) return;
    const recordUndo = options?.recordUndo ?? true;
    const prevSnapshot = recordUndo ? cloneContent(current.content) : null;
    const nextContent = updater(current.content);
    if (nextContent === current.content) return;

    localRevision += 1;
    const nextResume: ResumeRecord = {
      ...current,
      target_role: nextContent.profile.target_role || current.target_role,
      content: nextContent,
    };

    set((state) => ({
      resume: nextResume,
      undoStack: prevSnapshot
        ? [...state.undoStack, prevSnapshot].slice(-MAX_HISTORY)
        : state.undoStack,
      redoStack: prevSnapshot ? [] : state.redoStack,
      saveStatus: "saving",
      saveError: null,
    }));

    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }

    if (options?.immediate) {
      void get().persistCurrentResume();
    } else {
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void get().persistCurrentResume();
      }, AUTOSAVE_DEBOUNCE_MS);
    }
  },

  persistCurrentResume: async () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    const current = get().resume;
    if (!current) return;

    if (activeSaveAbort) {
      activeSaveAbort.abort();
    }
    const controller = new AbortController();
    activeSaveAbort = controller;

    const mySeq = get().saveSeq + 1;
    const startRev = localRevision;
    const resumeId = current.id;

    set({ saveSeq: mySeq, saveStatus: "saving", saveError: null });

    try {
      const saved = await api.updateResume(
        resumeId,
        {
          title: current.title,
          target_role: current.target_role,
          audience: current.audience,
          paired_resume_id: current.paired_resume_id,
          template_family: current.template_family,
          template_id: current.template_id,
          content: current.content,
        },
        controller.signal,
      );
      if (controller.signal.aborted || mySeq !== get().saveSeq) return;

      const savedAt = saved.updated_at ?? new Date().toISOString();
      set((state) => ({
        lastSavedAt: savedAt,
        resume:
          state.resume && state.resume.id === saved.id && localRevision === startRev
            ? { ...state.resume, updated_at: saved.updated_at }
            : state.resume,
      }));

      // Keep workspace list metadata synchronized without overwriting edits.
      useWorkspaceStore.setState((ws) => ({
        resumes: ws.resumes.map((item) =>
          item.id === saved.id
            ? {
                ...item,
                title: saved.title,
                target_role: saved.target_role,
                audience: saved.audience,
                template_id: saved.template_id,
                template_family: saved.template_family,
                updated_at: saved.updated_at,
              }
            : item,
        ),
      }));

      const preview = await api.previewResume(resumeId, {}, controller.signal);
      if (controller.signal.aborted || mySeq !== get().saveSeq) return;

      previewSeq += 1;
      if (activePreviewAbort) {
        activePreviewAbort.abort();
        activePreviewAbort = null;
      }
      set({
        previewHtml: preview.html,
        gateReport: preview.gate_report,
        saveStatus: localRevision === startRev ? "saved" : "saving",
        saveError: null,
      });
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || mySeq !== get().saveSeq) {
        return;
      }
      const message = err instanceof Error ? err.message : "自动保存失败";
      set({ saveStatus: "error", saveError: message });
    } finally {
      if (activeSaveAbort === controller) {
        activeSaveAbort = null;
      }
    }
  },

  refreshPreview: async () => {
    const current = get().resume;
    if (!current) return;
    if (activePreviewAbort) {
      activePreviewAbort.abort();
    }
    const controller = new AbortController();
    activePreviewAbort = controller;
    previewSeq += 1;
    const myPreviewSeq = previewSeq;
    const resumeId = current.id;

    try {
      const preview = await api.previewResume(resumeId, {}, controller.signal);
      if (controller.signal.aborted || myPreviewSeq !== previewSeq) return;
      if (get().resume?.id !== resumeId) return;
      set({
        previewHtml: preview.html,
        gateReport: preview.gate_report,
      });
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted) return;
      // Preview refresh failures should not discard saved state.
    } finally {
      if (activePreviewAbort === controller) {
        activePreviewAbort = null;
      }
    }
  },

  undo: () => {
    const { resume, undoStack, redoStack } = get();
    if (!resume || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const currentSnapshot = cloneContent(resume.content);
    localRevision += 1;
    set({
      resume: {
        ...resume,
        target_role: previous.profile.target_role || resume.target_role,
        template_id: previous.template.template_id,
        template_family: previous.template.family,
        content: previous,
      },
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, currentSnapshot].slice(-MAX_HISTORY),
      saveStatus: "saving",
    });
    void get().persistCurrentResume();
  },

  redo: () => {
    const { resume, undoStack, redoStack } = get();
    if (!resume || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const currentSnapshot = cloneContent(resume.content);
    localRevision += 1;
    set({
      resume: {
        ...resume,
        target_role: next.profile.target_role || resume.target_role,
        template_id: next.template.template_id,
        template_family: next.template.family,
        content: next,
      },
      undoStack: [...undoStack, currentSnapshot].slice(-MAX_HISTORY),
      redoStack: redoStack.slice(0, -1),
      saveStatus: "saving",
    });
    void get().persistCurrentResume();
  },

  switchTemplate: async (templateId: string) => {
    const current = get().resume;
    if (!current) return;
    const meta = useWorkspaceStore
      .getState()
      .templates.html.find((item) => item.id === templateId);
    if (!meta) return;

    const prevSnapshot = cloneContent(current.content);
    localRevision += 1;
    const nextLayout =
      meta.default_pages === "two-page" ? "two-page" : "one-page";
    set((state) => ({
      resume: {
        ...current,
        template_id: meta.id,
        template_family: meta.family,
        content: {
          ...current.content,
          template: {
            ...current.content.template,
            template_id: meta.id,
            family: meta.family,
            layout: meta.family === "asu" ? current.content.template.layout : nextLayout,
          },
        },
      },
      undoStack: [...state.undoStack, prevSnapshot].slice(-MAX_HISTORY),
      redoStack: [],
      selectedNode: null,
      saveStatus: "saving",
      saveError: null,
    }));
    await get().persistCurrentResume();
  },

  selectNode: (node) => set({ selectedNode: node }),

  requestHighlightNode: (nodeId) =>
    set((state) => ({
      highlightRequest: {
        nodeId,
        nonce: (state.highlightRequest?.nonce ?? 0) + 1,
      },
    })),

  updateSelectedNodeText: (label, text) => {
    const selected = get().selectedNode;
    if (!selected) return;
    get().updateContent((prev) =>
      setNodeText(prev, selected.nodeId, { label, text }),
    );
    set((state) => ({
      selectedNode: state.selectedNode
        ? {
            ...state.selectedNode,
            text: `${label ?? ""}${text}`,
          }
        : null,
    }));
  },

  bindSelectedNodeClaim: (claimId) => {
    const selected = get().selectedNode;
    if (!selected) return;
    get().updateContent(
      (prev) => setNodeText(prev, selected.nodeId, { claimId }),
      { immediate: true },
    );
    set((state) => ({
      selectedNode: state.selectedNode
        ? { ...state.selectedNode, claimId }
        : null,
    }));
  },

  setQaPages: (pages) => set({ qaPages: pages }),

  setZoom: (zoom) => set({ zoom }),

  addComment: async (req) => {
    const current = get().resume;
    if (!current) return null;
    const myLoadSeq = loadSeq;
    const created = await api.createComment(current.id, req);
    if (myLoadSeq !== loadSeq || get().resume?.id !== current.id) return null;
    set((state) => ({ comments: [created, ...state.comments] }));
    void get().refreshPreview();
    return created;
  },

  updateCommentStatus: async (commentId, status) => {
    const current = get().resume;
    if (!current) return;
    const myLoadSeq = loadSeq;
    const updated = await api.updateComment(current.id, commentId, { status });
    if (myLoadSeq !== loadSeq || get().resume?.id !== current.id) return;
    set((state) => ({
      comments: state.comments.map((item) =>
        item.id === commentId ? updated : item,
      ),
    }));
    void get().refreshPreview();
  },

  deleteComment: async (commentId) => {
    const current = get().resume;
    if (!current) return;
    const myLoadSeq = loadSeq;
    await api.deleteComment(current.id, commentId);
    if (myLoadSeq !== loadSeq || get().resume?.id !== current.id) return;
    set((state) => ({
      comments: state.comments.filter((item) => item.id !== commentId),
    }));
    void get().refreshPreview();
  },

  syncGateComments: async () => {
    const current = get().resume;
    if (!current) return;
    const myLoadSeq = loadSeq;
    const synced = await api.syncGateComments(current.id);
    if (myLoadSeq !== loadSeq || get().resume?.id !== current.id) return;
    set({ comments: synced });
    void get().refreshPreview();
  },

  createSnapshot: async (label) => {
    const current = get().resume;
    if (!current) return null;
    const myLoadSeq = loadSeq;
    const snap = await api.createSnapshot(current.id, label);
    if (myLoadSeq !== loadSeq || get().resume?.id !== current.id) return null;
    set((state) => ({ snapshots: [snap, ...state.snapshots] }));
    return snap;
  },

  restoreSnapshot: async (snapshotId) => {
    const current = get().resume;
    if (!current) return null;
    get().cancelPendingSaves();
    const myLoadSeq = loadSeq;
    const restored = await api.restoreSnapshot(current.id, snapshotId);
    if (myLoadSeq !== loadSeq || get().resume?.id !== current.id) return null;
    const restoreSeq = loadSeq;
    localRevision = 0;
    set({
      resume: restored,
      lastSavedAt: restored.updated_at ?? null,
      saveStatus: "saved",
      undoStack: [],
      redoStack: [],
      selectedNode: null,
    });
    const [snapshots, comments] = await Promise.all([
      api.getSnapshots(restored.id),
      api.getComments(restored.id),
    ]);
    if (restoreSeq !== loadSeq || get().resume?.id !== restored.id) {
      return null;
    }
    set({ snapshots, comments });
    void get().refreshPreview();
    return restored;
  },
}));

registerWorkspaceResetHook(() => {
  useStudioStore.getState().resetStudio();
});
