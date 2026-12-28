import { create } from "zustand";
import { api } from "@/lib/api";
import type {
  AppSettings,
  ClaimFilterParams,
  ClaimRecord,
  ClaimWriteInput,
  HealthResponse,
  ResumeRecord,
  SettingsUpdateRequest,
  TemplatesResponse,
  WorkspaceMode,
} from "@/types/api";

const resetHooks = new Set<() => void>();
let workspaceEpoch = 0;

/**
 * Register a callback executed synchronously at the start of switchMode()
 * (and resetDemo()) so downstream stores such as useStudioStore can abort
 * in-flight saves and clear stale workspace state before requests cross modes.
 */
export function registerWorkspaceResetHook(cb: () => void): () => void {
  resetHooks.add(cb);
  return () => {
    resetHooks.delete(cb);
  };
}

function runWorkspaceResetHooks(): void {
  for (const hook of Array.from(resetHooks)) {
    hook();
  }
}

export interface WorkspaceState {
  mode: WorkspaceMode;
  health: HealthResponse | null;
  settings: AppSettings | null;
  templates: TemplatesResponse;
  claims: ClaimRecord[];
  resumes: ResumeRecord[];
  initialized: boolean;
  loading: boolean;
  switchingMode: boolean;
  error: string | null;

  init: () => Promise<void>;
  switchMode: (mode: WorkspaceMode) => Promise<void>;
  resetDemo: () => Promise<void>;
  fetchClaims: (filters?: ClaimFilterParams) => Promise<ClaimRecord[]>;
  upsertClaim: (claim: ClaimWriteInput, isNew?: boolean) => Promise<ClaimRecord>;
  deleteClaim: (id: string) => Promise<void>;
  fetchResumes: () => Promise<ResumeRecord[]>;
  updateSettings: (patch: SettingsUpdateRequest) => Promise<AppSettings>;
  clearError: () => void;
}

const emptyTemplates: TemplatesResponse = { html: [], latex: [] };

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  mode: "real",
  health: null,
  settings: null,
  templates: emptyTemplates,
  claims: [],
  resumes: [],
  initialized: false,
  loading: false,
  switchingMode: false,
  error: null,

  clearError: () => set({ error: null }),

  init: async () => {
    const epoch = workspaceEpoch;
    set({ loading: true, error: null });
    try {
      const [health, settings, templates, claims, resumes] = await Promise.all([
        api.getHealth(),
        api.getSettings(),
        api.getTemplates(),
        api.getClaims(),
        api.getResumes(),
      ]);
      if (epoch !== workspaceEpoch) return;
      set({
        mode: health.mode,
        health,
        settings,
        templates,
        claims,
        resumes,
        initialized: true,
        loading: false,
      });
    } catch (err) {
      if (epoch !== workspaceEpoch) return;
      const message = err instanceof Error ? err.message : "工作区初始化失败";
      set({ error: message, loading: false, initialized: true });
    }
  },

  switchMode: async (nextMode: WorkspaceMode) => {
    // Bump epoch and run reset hooks BEFORE calling the backend so downstream
    // stores abort in-flight saves and stale responses cannot land across modes.
    workspaceEpoch += 1;
    const epoch = workspaceEpoch;
    runWorkspaceResetHooks();

    set({
      switchingMode: true,
      loading: true,
      error: null,
      claims: [],
      resumes: [],
    });

    try {
      await api.switchMode(nextMode);
      if (epoch !== workspaceEpoch) return;
      const [health, settings, claims, resumes] = await Promise.all([
        api.getHealth(),
        api.getSettings(),
        api.getClaims(),
        api.getResumes(),
      ]);
      if (epoch !== workspaceEpoch) return;
      set({
        mode: health.mode,
        health,
        settings,
        claims,
        resumes,
        loading: false,
        switchingMode: false,
      });
    } catch (err) {
      if (epoch !== workspaceEpoch) return;
      const message = err instanceof Error ? err.message : "切换工作区模式失败";
      set({ error: message, loading: false, switchingMode: false });
      throw err;
    }
  },

  resetDemo: async () => {
    workspaceEpoch += 1;
    const epoch = workspaceEpoch;
    if (get().mode === "demo") {
      runWorkspaceResetHooks();
    }
    set({ loading: true, error: null });
    try {
      await api.resetDemo();
      if (epoch !== workspaceEpoch) return;
      if (get().mode === "demo") {
        const [health, settings, claims, resumes] = await Promise.all([
          api.getHealth(),
          api.getSettings(),
          api.getClaims(),
          api.getResumes(),
        ]);
        if (epoch !== workspaceEpoch) return;
        set({
          mode: health.mode,
          health,
          settings,
          claims,
          resumes,
          loading: false,
        });
      } else {
        set({ loading: false });
      }
    } catch (err) {
      if (epoch !== workspaceEpoch) return;
      const message = err instanceof Error ? err.message : "重置演示数据失败";
      set({ error: message, loading: false });
      throw err;
    }
  },

  fetchClaims: async (filters?: ClaimFilterParams) => {
    const epoch = workspaceEpoch;
    try {
      const claims = await api.getClaims(filters);
      if (epoch === workspaceEpoch && !filters?.category && !filters?.status && !filters?.q) {
        set({ claims });
      }
      return claims;
    } catch (err) {
      if (epoch === workspaceEpoch) {
        const message = err instanceof Error ? err.message : "加载事实账本失败";
        set({ error: message });
      }
      throw err;
    }
  },

  upsertClaim: async (claim: ClaimWriteInput, isNew = false) => {
    const epoch = workspaceEpoch;
    const saved =
      !isNew && claim.id
        ? await api.updateClaim(claim.id, claim)
        : await api.createClaim(claim);
    if (epoch === workspaceEpoch) {
      set((state) => {
        const exists = state.claims.some((item) => item.id === saved.id);
        const nextClaims = exists
          ? state.claims.map((item) => (item.id === saved.id ? saved : item))
          : [...state.claims, saved].sort((a, b) => a.id.localeCompare(b.id));
        return { claims: nextClaims };
      });
    }
    return saved;
  },

  deleteClaim: async (id: string) => {
    const epoch = workspaceEpoch;
    await api.deleteClaim(id);
    if (epoch === workspaceEpoch) {
      set((state) => ({
        claims: state.claims.filter((item) => item.id !== id),
      }));
    }
  },

  fetchResumes: async () => {
    const epoch = workspaceEpoch;
    const resumes = await api.getResumes();
    if (epoch === workspaceEpoch) {
      set({ resumes });
    }
    return resumes;
  },

  updateSettings: async (patch: SettingsUpdateRequest) => {
    const epoch = workspaceEpoch;
    const settings = await api.updateSettings(patch);
    if (epoch === workspaceEpoch) {
      set({ settings, mode: settings.active_mode });
    }
    return settings;
  },
}));
