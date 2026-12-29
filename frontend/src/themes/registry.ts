import {
  DEFAULT_THEME_ID,
  LEGACY_THEME_ALIASES,
  THEME_STORAGE_KEY,
  getThemeDefinition,
  resolveThemeId,
  type ThemeId,
} from "@/themes/manifest";

export function readStoredThemeId(): ThemeId {
  if (typeof window === "undefined") return DEFAULT_THEME_ID;
  try {
    return resolveThemeId(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function persistThemeId(themeId: ThemeId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
  } catch {
    // Ignore storage write errors (e.g. private mode / quota exceeded)
  }
}

export function applyThemeToDocument(themeId: ThemeId): void {
  if (typeof document === "undefined") return;
  const resolved = resolveThemeId(themeId);
  const def = getThemeDefinition(resolved);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.colorScheme = def.colorScheme;
  root.style.colorScheme = def.colorScheme;
}

export function initThemeFromStorage(): ThemeId {
  let raw: string | null = null;
  if (typeof window !== "undefined") {
    try {
      raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    } catch {
      raw = null;
    }
  }
  const resolved = resolveThemeId(raw);
  applyThemeToDocument(resolved);
  if (raw && Object.prototype.hasOwnProperty.call(LEGACY_THEME_ALIASES, raw.trim())) {
    persistThemeId(resolved);
  }
  return resolved;
}
