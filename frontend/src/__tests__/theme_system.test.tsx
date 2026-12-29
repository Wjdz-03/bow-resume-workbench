import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_THEME_ID,
  LEGACY_THEME_ALIASES,
  THEME_REGISTRY,
  THEME_STORAGE_KEY,
  buildThemeInitScript,
  getThemeDefinition,
  resolveThemeId,
} from "@/themes/manifest";
import {
  applyThemeToDocument,
  initThemeFromStorage,
  readStoredThemeId,
} from "@/themes/registry";
import { useThemeStore } from "@/stores/useThemeStore";

describe("Theme manifest & registry", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.colorScheme;
    document.documentElement.style.colorScheme = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("registers midnight-ribbon, warm-paper, and ribbon-light with unique IDs and 4 swatches", () => {
    const ids = THEME_REGISTRY.map((item) => item.id);
    expect(ids).toEqual(["midnight-ribbon", "warm-paper", "ribbon-light"]);
    expect(new Set(ids).size).toBe(THEME_REGISTRY.length);
    for (const item of THEME_REGISTRY) {
      expect(item.name.trim().length).toBeGreaterThan(0);
      expect(item.shortName.trim().length).toBeGreaterThan(0);
      expect(item.description.trim().length).toBeGreaterThan(0);
      expect(item.swatches).toHaveLength(4);
      expect(["dark", "light"]).toContain(item.colorScheme);
    }
    expect(getThemeDefinition("warm-paper").colorScheme).toBe("light");
    expect(getThemeDefinition("warm-paper").swatches[0]).toBe("#f4efde");
  });

  it("resolves valid IDs, migrates legacy dark/light aliases, and falls back to default", () => {
    expect(LEGACY_THEME_ALIASES.dark).toBe("midnight-ribbon");
    expect(LEGACY_THEME_ALIASES.light).toBe("ribbon-light");
    expect(resolveThemeId("dark")).toBe("midnight-ribbon");
    expect(resolveThemeId("light")).toBe("ribbon-light");
    expect(resolveThemeId("warm-paper")).toBe("warm-paper");
    expect(resolveThemeId("midnight-ribbon")).toBe("midnight-ribbon");
    expect(resolveThemeId("unknown-theme")).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId("")).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId(null)).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId(undefined)).toBe(DEFAULT_THEME_ID);
  });

  it("migrates legacy localStorage value on initThemeFromStorage and writes DOM attributes", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");

    const resolved = initThemeFromStorage();

    expect(resolved).toBe("ribbon-light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("ribbon-light");
    expect(document.documentElement.dataset.theme).toBe("ribbon-light");
    expect(document.documentElement.dataset.colorScheme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("syncs useThemeStore.setTheme to DOM and localStorage", () => {
    useThemeStore.getState().setTheme("warm-paper");

    expect(useThemeStore.getState().themeId).toBe("warm-paper");
    expect(document.documentElement.dataset.theme).toBe("warm-paper");
    expect(document.documentElement.dataset.colorScheme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("warm-paper");

    useThemeStore.getState().setTheme("midnight-ribbon");
    expect(document.documentElement.dataset.theme).toBe("midnight-ribbon");
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("handles localStorage SecurityError gracefully without throwing", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "QuotaExceededError");
    });

    expect(() => readStoredThemeId()).not.toThrow();
    expect(readStoredThemeId()).toBe(DEFAULT_THEME_ID);
    expect(() => applyThemeToDocument("warm-paper")).not.toThrow();
    expect(() => useThemeStore.getState().setTheme("warm-paper")).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("warm-paper");
  });

  it("generates an inline anti-FOUC script that resolves warm-paper, legacy aliases, invalid values, and throwing storage", () => {
    const script = buildThemeInitScript();
    const runScript = () => new Function(script)();

    window.localStorage.setItem(THEME_STORAGE_KEY, "warm-paper");
    runScript();
    expect(document.documentElement.dataset.theme).toBe("warm-paper");
    expect(document.documentElement.dataset.colorScheme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");

    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    runScript();
    expect(document.documentElement.dataset.theme).toBe("midnight-ribbon");
    expect(document.documentElement.style.colorScheme).toBe("dark");

    window.localStorage.setItem(THEME_STORAGE_KEY, "corrupted-value");
    runScript();
    expect(document.documentElement.dataset.theme).toBe(DEFAULT_THEME_ID);
    expect(document.documentElement.style.colorScheme).toBe("dark");

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(() => runScript()).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe(DEFAULT_THEME_ID);
  });
});
