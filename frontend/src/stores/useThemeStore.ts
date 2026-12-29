import { create } from "zustand";
import { resolveThemeId, type ThemeId } from "@/themes/manifest";
import {
  applyThemeToDocument,
  initThemeFromStorage,
  persistThemeId,
  readStoredThemeId,
} from "@/themes/registry";

interface ThemeState {
  themeId: ThemeId;
  setTheme: (id: ThemeId) => void;
  syncFromStorage: () => void;
}

export const useThemeStore = create<ThemeState>((set) => ({
  themeId: initThemeFromStorage(),
  setTheme: (id) => {
    const resolved = resolveThemeId(id);
    applyThemeToDocument(resolved);
    persistThemeId(resolved);
    set({ themeId: resolved });
  },
  syncFromStorage: () => {
    const resolved = readStoredThemeId();
    applyThemeToDocument(resolved);
    set({ themeId: resolved });
  },
}));
