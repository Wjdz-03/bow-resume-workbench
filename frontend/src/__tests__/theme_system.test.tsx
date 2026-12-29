import fs from "node:fs";
import path from "node:path";
import { MemoryRouter } from "react-router-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell, SIDEBAR_STORAGE_KEY } from "@/components/layout/AppShell";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsPage } from "@/pages/SettingsPage";
import { api } from "@/lib/api";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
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

  it("registers strictly apple-clarity (default) and warm-paper with unique IDs and 4 swatches", () => {
    const ids = THEME_REGISTRY.map((item) => item.id);
    expect(ids).toEqual(["apple-clarity", "warm-paper"]);
    expect(DEFAULT_THEME_ID).toBe("apple-clarity");
    expect(new Set(ids).size).toBe(THEME_REGISTRY.length);
    for (const item of THEME_REGISTRY) {
      expect(item.name.trim().length).toBeGreaterThan(0);
      expect(item.shortName.trim().length).toBeGreaterThan(0);
      expect(item.description.trim().length).toBeGreaterThan(0);
      expect(item.swatches).toHaveLength(4);
      expect(item.colorScheme).toBe("light");
    }
    expect(getThemeDefinition("apple-clarity").swatches[0]).toBe("#f2f2f7");
    expect(getThemeDefinition("warm-paper").swatches[0]).toBe("#f4efde");
  });

  it("resolves valid IDs, migrates all legacy theme aliases to apple-clarity, and falls back to default", () => {
    expect(LEGACY_THEME_ALIASES["midnight-ribbon"]).toBe("apple-clarity");
    expect(LEGACY_THEME_ALIASES["ribbon-light"]).toBe("apple-clarity");
    expect(LEGACY_THEME_ALIASES.dark).toBe("apple-clarity");
    expect(LEGACY_THEME_ALIASES.light).toBe("apple-clarity");
    expect(resolveThemeId("midnight-ribbon")).toBe("apple-clarity");
    expect(resolveThemeId("ribbon-light")).toBe("apple-clarity");
    expect(resolveThemeId("dark")).toBe("apple-clarity");
    expect(resolveThemeId("light")).toBe("apple-clarity");
    expect(resolveThemeId("warm-paper")).toBe("warm-paper");
    expect(resolveThemeId("apple-clarity")).toBe("apple-clarity");
    expect(resolveThemeId("unknown-theme")).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId("")).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId(null)).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId(undefined)).toBe(DEFAULT_THEME_ID);
  });

  it("migrates legacy localStorage value on initThemeFromStorage and writes DOM attributes", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "midnight-ribbon");

    const resolved = initThemeFromStorage();

    expect(resolved).toBe("apple-clarity");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("apple-clarity");
    expect(document.documentElement.dataset.theme).toBe("apple-clarity");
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

    useThemeStore.getState().setTheme("apple-clarity");
    expect(document.documentElement.dataset.theme).toBe("apple-clarity");
    expect(document.documentElement.style.colorScheme).toBe("light");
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

    for (const legacy of ["midnight-ribbon", "ribbon-light", "dark", "light"]) {
      window.localStorage.setItem(THEME_STORAGE_KEY, legacy);
      runScript();
      expect(document.documentElement.dataset.theme).toBe("apple-clarity");
      expect(document.documentElement.style.colorScheme).toBe("light");
    }

    window.localStorage.setItem(THEME_STORAGE_KEY, "corrupted-value");
    runScript();
    expect(document.documentElement.dataset.theme).toBe(DEFAULT_THEME_ID);
    expect(document.documentElement.style.colorScheme).toBe("light");

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(() => runScript()).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe(DEFAULT_THEME_ID);
  });
});

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(input: string): RgbaColor {
  const s = input.trim().toLowerCase();
  const hex6 = s.match(/^#([0-9a-f]{6})$/);
  if (hex6) {
    const v = parseInt(hex6[1], 16);
    return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255, a: 1 };
  }
  const rgba = s.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/,
  );
  if (rgba) {
    return {
      r: Number(rgba[1]),
      g: Number(rgba[2]),
      b: Number(rgba[3]),
      a: rgba[4] === undefined ? 1 : Number(rgba[4]),
    };
  }
  throw new Error(`Unsupported color token format: ${input}`);
}

function composite(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const a = fg.a;
  return {
    r: a * fg.r + (1 - a) * bg.r,
    g: a * fg.g + (1 - a) * bg.g,
    b: a * fg.b + (1 - a) * bg.b,
    a: 1,
  };
}

function relativeLuminance(color: RgbaColor): number {
  const linearize = (channel: number) => {
    const v = channel / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * linearize(color.r) +
    0.7152 * linearize(color.g) +
    0.0722 * linearize(color.b)
  );
}

function contrastRatio(
  fgStr: string,
  bgStr: string,
  baseOpaqueHex = "#ffffff",
): number {
  const base = parseColor(baseOpaqueHex);
  const bgParsed = parseColor(bgStr);
  const bg = bgParsed.a < 1 ? composite(bgParsed, base) : bgParsed;
  const fgParsed = parseColor(fgStr);
  const fg = fgParsed.a < 1 ? composite(fgParsed, bg) : fgParsed;
  const [l1, l2] = [relativeLuminance(fg), relativeLuminance(bg)].sort(
    (a, b) => b - a,
  );
  return (l1 + 0.05) / (l2 + 0.05);
}

function parseCssCustomProperties(css: string): Record<string, string> {
  const vars: Record<string, string> = {};
  const regex = /(--bow-[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(css)) !== null) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

describe("Modular two-theme CSS packages, Liquid Glass degradation, & WCAG AA contrast", () => {
  const srcDir = path.resolve(__dirname, "..");
  const themesDir = path.join(srcDir, "themes");
  const indexCssPath = path.join(srcDir, "index.css");

  it("removes legacy midnight-ribbon and ribbon-light stylesheets and provides required tokens for apple-clarity and warm-paper", () => {
    const indexCss = fs.readFileSync(indexCssPath, "utf8");
    expect(fs.existsSync(path.join(themesDir, "midnight-ribbon.css"))).toBe(false);
    expect(fs.existsSync(path.join(themesDir, "ribbon-light.css"))).toBe(false);
    expect(indexCss).not.toContain("midnight-ribbon.css");
    expect(indexCss).not.toContain("ribbon-light.css");

    expect(indexCss).toContain(".bow-glass");
    expect(indexCss).toContain(".bow-glass-pill");
    expect(indexCss).toContain(".bow-grouped-card");
    expect(indexCss).toContain("prefers-reduced-transparency: reduce");
    expect(indexCss).toContain("prefers-contrast: more");

    const requiredTokens = [
      "--bow-ground",
      "--bow-topbar",
      "--bow-surface",
      "--bow-surface-raised",
      "--bow-surface-elevated",
      "--bow-input-bg",
      "--bow-desk",
      "--bow-desk-border",
      "--bow-ink",
      "--bow-ink-secondary",
      "--bow-ink-muted",
      "--bow-ink-faint",
      "--bow-brand",
      "--bow-brand-hover",
      "--bow-accent-text",
      "--bow-brand-soft",
      "--bow-brand-border",
      "--bow-destructive",
      "--bow-destructive-hover",
      "--bow-glass-bg",
      "--bow-glass-border",
      "--bow-glass-highlight",
      "--bow-tooltip-bg",
      "--bow-tooltip-ink",
      "--bow-overlay",
    ];

    for (const theme of THEME_REGISTRY) {
      const cssFile = path.join(themesDir, `${theme.id}.css`);
      expect(fs.existsSync(cssFile), `missing ${theme.id}.css`).toBe(true);
      const css = fs.readFileSync(cssFile, "utf8");
      expect(css).toContain(`:root[data-theme="${theme.id}"]`);
      expect(indexCss).toContain(`@import "./themes/${theme.id}.css";`);
      const vars = parseCssCustomProperties(css);
      for (const token of requiredTokens) {
        expect(vars[token], `missing ${token} in ${theme.id}.css`).toBeTruthy();
      }
    }
  });

  it("ensures every foreground/background pair (including rgba alpha compositing) passes WCAG AA (>= 4.5:1) in BOTH apple-clarity and warm-paper", () => {
    const themeSpecs: Array<{ id: string; baseSurface: string }> = [
      { id: "apple-clarity", baseSurface: "#ffffff" },
      { id: "warm-paper", baseSurface: "#fffdf7" },
    ];

    for (const spec of themeSpecs) {
      const css = fs.readFileSync(path.join(themesDir, `${spec.id}.css`), "utf8");
      const vars = parseCssCustomProperties(css);

      const pairs: Array<[string, string, string]> = [
        ["ink on ground", vars["--bow-ink"], vars["--bow-ground"]],
        ["ink on surface", vars["--bow-ink"], vars["--bow-surface"]],
        ["ink on input-bg", vars["--bow-ink"], vars["--bow-input-bg"]],
        ["ink-secondary on surface", vars["--bow-ink-secondary"], vars["--bow-surface"]],
        ["ink-muted on ground", vars["--bow-ink-muted"], vars["--bow-ground"]],
        ["ink-muted on surface", vars["--bow-ink-muted"], vars["--bow-surface"]],
        ["ink-muted on surface-muted over ground", vars["--bow-ink-muted"], vars["--bow-surface-muted"]],
        ["ink-muted on glass-bg over ground", vars["--bow-ink-muted"], vars["--bow-glass-bg"]],
        ["ink-faint on surface", vars["--bow-ink-faint"], vars["--bow-surface"]],
        ["ink-faint on input-bg", vars["--bow-ink-faint"], vars["--bow-input-bg"]],
        ["ink-muted on surface-active", vars["--bow-ink-muted"], vars["--bow-surface-active"]],
        ["white on brand CTA", "#ffffff", vars["--bow-brand"]],
        ["white on destructive CTA", "#ffffff", vars["--bow-destructive"]],
        ["accent-text on surface", vars["--bow-accent-text"], vars["--bow-surface"]],
        ["accent-text on brand-soft", vars["--bow-accent-text"], vars["--bow-brand-soft"]],
        ["positive on positive-soft", vars["--bow-positive"], vars["--bow-positive-soft"]],
        ["warning on warning-soft", vars["--bow-warning"], vars["--bow-warning-soft"]],
        ["negative on negative-soft", vars["--bow-negative"], vars["--bow-negative-soft"]],
        ["info on info-soft", vars["--bow-info"], vars["--bow-info-soft"]],
        ["tooltip-ink on tooltip-bg", vars["--bow-tooltip-ink"], vars["--bow-tooltip-bg"]],
      ];

      for (const [label, fg, bg] of pairs) {
        const opaqueBase = label.includes("over ground")
          ? vars["--bow-ground"]
          : spec.baseSurface;
        const ratio = contrastRatio(fg, bg, opaqueBase);
        expect(
          ratio,
          `[${spec.id}] ${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("ThemeSwitcher & AppShell integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useThemeStore.getState().setTheme("apple-clarity");
    useWorkspaceStore.setState({
      initialized: true,
      mode: "demo",
      switchingMode: false,
      loading: false,
      error: null,
      health: {
        status: "ok",
        mode: "demo",
        asu_assets_ok: true,
        asu_scripts_ok: true,
        node_ok: true,
        browser_path: "C:/edge.exe",
        workspace_dir: "E:/demo",
      },
    });
  });

  it("opens extensible theme popover in AppShell and switches to warm-paper with DOM and localStorage persistence", () => {
    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <TooltipProvider>
          <AppShell />
        </TooltipProvider>
      </MemoryRouter>,
    );

    const trigger = screen.getByRole("button", { name: "切换界面主题" });
    fireEvent.click(trigger);

    for (const theme of THEME_REGISTRY) {
      expect(screen.getAllByText(theme.name).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(theme.description)).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: /护眼简约/ }));

    expect(useThemeStore.getState().themeId).toBe("warm-paper");
    expect(document.documentElement.dataset.theme).toBe("warm-paper");
    expect(document.documentElement.dataset.colorScheme).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("warm-paper");
  });

  it("renders all registered themes in compact list variant and fires onSelectAfter", () => {
    const onSelectAfter = vi.fn();
    render(<ThemeSwitcher variant="list" onSelectAfter={onSelectAfter} />);

    const warmBtn = screen.getByRole("button", { name: /护眼简约/ });
    expect(warmBtn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(warmBtn);

    expect(useThemeStore.getState().themeId).toBe("warm-paper");
    expect(warmBtn).toHaveAttribute("aria-pressed", "true");
    expect(onSelectAfter).toHaveBeenCalledTimes(1);
  });

  it("supports ArrowDown, ArrowUp, Home, and End keyboard navigation inside ThemeSwitcher popover", () => {
    render(<ThemeSwitcher variant="popover" />);

    fireEvent.click(screen.getByRole("button", { name: "切换界面主题" }));
    const group = screen.getByRole("group", { name: "可用主题列表" });
    const buttons = Array.from(group.querySelectorAll("button"));
    expect(buttons).toHaveLength(THEME_REGISTRY.length);

    buttons[0].focus();
    expect(document.activeElement).toBe(buttons[0]);

    fireEvent.keyDown(group, { key: "ArrowDown" });
    expect(document.activeElement).toBe(buttons[1]);

    fireEvent.keyDown(group, { key: "End" });
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);

    fireEvent.keyDown(group, { key: "ArrowDown" });
    expect(document.activeElement).toBe(buttons[0]);

    fireEvent.keyDown(group, { key: "ArrowUp" });
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);

    fireEvent.keyDown(group, { key: "Home" });
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("renders docked 3-group Liquid Glass sidebar on non-Studio routes and persists collapse toggle", () => {
    render(
      <MemoryRouter initialEntries={["/ledger"]}>
        <TooltipProvider>
          <AppShell />
        </TooltipProvider>
      </MemoryRouter>,
    );

    const sidebar = screen.getByLabelText("主导航侧边栏");
    expect(sidebar.className).toContain("bow-glass");
    expect(sidebar.textContent).toContain("Resume_Workbench");
    expect(screen.getByText("准备与构建")).toBeInTheDocument();
    expect(screen.getByText("实战与决策")).toBeInTheDocument();
    expect(screen.getByText("系统")).toBeInTheDocument();

    const header = document.querySelector("header");
    expect(header?.className).toContain("bow-glass");
    expect(header?.textContent).toContain("事实账本");
    expect(header?.textContent).not.toContain("Resume_Workbench");

    const resetBtn = screen.getByRole("button", { name: /重置演示/ });
    expect(resetBtn.className).not.toContain("bg-brand");

    const toggleBtn = screen.getByRole("button", { name: "切换导航侧边栏" });
    fireEvent.click(toggleBtn);
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("true");
    expect(screen.queryByLabelText("主导航侧边栏")).not.toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("false");
    expect(screen.getByLabelText("主导航侧边栏")).toBeInTheDocument();
  });

  it("hides docked sidebar on /studio, opens Radix modal Liquid Glass overlay with focus trap/restore, auto-closes below 1024px, and never overwrites docked preference", () => {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, "false");
    const mediaListeners: Array<(ev: MediaQueryListEvent) => void> = [];
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: (_type: string, cb: (ev: MediaQueryListEvent) => void) => {
        mediaListeners.push(cb);
      },
      removeEventListener: (_type: string, cb: (ev: MediaQueryListEvent) => void) => {
        const idx = mediaListeners.indexOf(cb);
        if (idx >= 0) mediaListeners.splice(idx, 1);
      },
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => true,
    }));

    try {
      render(
        <MemoryRouter initialEntries={["/studio"]}>
          <TooltipProvider>
            <AppShell />
          </TooltipProvider>
        </MemoryRouter>,
      );

      expect(screen.queryByLabelText("主导航侧边栏")).not.toBeInTheDocument();

      const toggleBtn = screen.getByRole("button", { name: "切换导航侧边栏" });
      toggleBtn.focus();
      fireEvent.click(toggleBtn);

      const overlay = screen.getByRole("dialog", { name: "工作台导航" });
      expect(overlay.className).toContain("bow-glass");
      // Radix Sheet sets data-state="open" and moves focus inside modal
      expect(overlay.getAttribute("data-state")).toBe("open");
      expect(overlay.contains(document.activeElement)).toBe(true);

      // Escape dismisses modal and preserves docked preference
      fireEvent.keyDown(overlay, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "工作台导航" })).not.toBeInTheDocument();
      expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("false");

      // Re-open and shrink viewport below 1024px -> must auto-close
      fireEvent.click(toggleBtn);
      expect(screen.getByRole("dialog", { name: "工作台导航" })).toBeInTheDocument();
      act(() => {
        for (const cb of [...mediaListeners]) {
          cb({ matches: false } as MediaQueryListEvent);
        }
      });
      expect(screen.queryByRole("dialog", { name: "工作台导航" })).not.toBeInTheDocument();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });
});

describe("De-hardcoding hygiene & SettingsPage appearance selector", () => {
  const srcDir = path.resolve(__dirname, "..");

  it("contains zero leftover dark hardcoded hex patches across pages and studio components", () => {
    const targetFiles = [
      "pages/LedgerPage.tsx",
      "pages/SettingsPage.tsx",
      "pages/MatchesPage.tsx",
      "pages/StudioPage.tsx",
      "pages/InterviewPage.tsx",
      "pages/TrackerPage.tsx",
      "components/layout/AppShell.tsx",
      "components/studio/CanvasPreview.tsx",
      "components/studio/CommentSidebar.tsx",
      "components/studio/ResumeEditorPanel.tsx",
      "components/studio/ExportDialog.tsx",
      "components/studio/AiPolishDialog.tsx",
      "components/studio/FloatingNodeToolbar.tsx",
    ];
    const forbiddenPatterns = [
      "#232952",
      "#143937",
      "#3b321d",
      "#402131",
      "#202749",
      "#231f47",
      "#2a4f5e",
      "#4c7e8f",
      "#cbd5e1",
      "#e2e8f0",
      "#9fb0cb",
      "#b8c4de",
      "accent-[#ec4899]",
      "text-[#38bdf8]",
      "border-[#38bdf8]",
      "border-[#f59e0b]",
      "border-[#8b5cf6]",
    ];

    const violations: string[] = [];
    for (const rel of targetFiles) {
      const text = fs.readFileSync(path.join(srcDir, rel), "utf8");
      for (const pat of forbiddenPatterns) {
        if (text.includes(pat)) {
          violations.push(`${rel} contains ${pat}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("lets users preview and switch themes inside SettingsPage appearance card", async () => {
    window.localStorage.clear();
    useThemeStore.getState().setTheme("apple-clarity");
    useWorkspaceStore.setState({
      initialized: true,
      mode: "demo",
      switchingMode: false,
      loading: false,
      error: null,
      settings: {
        strict_evidence: true,
        browser_path: "C:/edge.exe",
        default_template_id: "asu-single",
        active_mode: "demo",
      },
      templates: { html: [], latex: [] },
      health: {
        status: "ok",
        mode: "demo",
        asu_assets_ok: true,
        asu_scripts_ok: true,
        node_ok: true,
        browser_path: "C:/edge.exe",
        workspace_dir: "E:/demo",
      },
    });
    vi.spyOn(api, "getAiConfig").mockResolvedValue({
      configured: false,
      base_url: "",
      has_api_key: false,
      api_key_masked: "",
      model: "",
      redact_pii: true,
      env_file: ".env",
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("外观与界面主题")).toBeInTheDocument();
    const warmOption = screen.getByRole("button", { name: /护眼简约/ });
    fireEvent.click(warmOption);

    expect(useThemeStore.getState().themeId).toBe("warm-paper");
    expect(document.documentElement.dataset.theme).toBe("warm-paper");
  });

  it("removes duplicated BowRibbonIcon logos, glass-on-content misuse, and legacy theme/neon strings across all 6 pages", () => {
    const pagesDir = path.join(srcDir, "pages");
    const pageFiles = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".tsx"));
    expect(pageFiles.sort()).toEqual([
      "InterviewPage.tsx",
      "LedgerPage.tsx",
      "MatchesPage.tsx",
      "SettingsPage.tsx",
      "StudioPage.tsx",
      "TrackerPage.tsx",
    ]);

    for (const file of pageFiles) {
      const src = fs.readFileSync(path.join(pagesDir, file), "utf8");
      for (const forbidden of [
        "BowRibbonIcon",
        "midnight-ribbon",
        "ribbon-light",
        "bow-cta-gradient",
        "bow-rose-pill",
        "bow-cyan-btn",
        "bow-indigo-btn",
        "bow-kpi-card-indigo",
        "bow-glass",
        "backdrop-blur",
      ]) {
        expect(src, `${file} must not contain ${forbidden}`).not.toContain(
          forbidden,
        );
      }
    }
  });

  it("enforces >= 11px minimum type floor and zero low-contrast text-brand/hover-alpha combos across all pages and components", () => {
    const collectTsx = (dir: string): string[] => {
      const results: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) results.push(...collectTsx(full));
        else if (entry.name.endsWith(".tsx")) results.push(full);
      }
      return results;
    };

    const allFiles = [
      ...collectTsx(path.join(srcDir, "pages")),
      ...collectTsx(path.join(srcDir, "components")),
    ];

    const violations: string[] = [];
    for (const filePath of allFiles) {
      const rel = path.relative(srcDir, filePath).replace(/\\/g, "/");
      const src = fs.readFileSync(filePath, "utf8");
      if (src.includes("text-[10px]")) violations.push(`${rel}: contains text-[10px] (< 11px floor)`);
      if (src.includes("hover:bg-brand/25")) violations.push(`${rel}: contains hover:bg-brand/25`);
      if (src.includes("hover:bg-negative/30")) violations.push(`${rel}: contains hover:bg-negative/30`);
      if (/bg-brand-soft[^\n"]*text-brand\b/.test(src) || /text-brand[^\n"]*bg-brand-soft/.test(src)) {
        violations.push(`${rel}: pairs text-brand with bg-brand-soft (use text-accent-text)`);
      }
    }
    expect(violations).toEqual([]);
  });
});
