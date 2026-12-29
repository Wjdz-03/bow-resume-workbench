import fs from "node:fs";
import path from "node:path";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/layout/AppShell";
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

function relativeLuminance(hex: string): number {
  const clean = hex.replace(/^#/, "");
  const rgb = [0, 2, 4].map((offset) => parseInt(clean.slice(offset, offset + 2), 16) / 255);
  const linear = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(hexA: string, hexB: string): number {
  const [l1, l2] = [relativeLuminance(hexA), relativeLuminance(hexB)].sort((a, b) => b - a);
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

describe("Modular theme CSS packages & warm-paper WCAG AA contrast", () => {
  const srcDir = path.resolve(__dirname, "..");
  const themesDir = path.join(srcDir, "themes");
  const indexCssPath = path.join(srcDir, "index.css");

  it("provides a matching CSS file, :root[data-theme] block, required tokens, and index.css import for every registered theme", () => {
    const indexCss = fs.readFileSync(indexCssPath, "utf8");
    const requiredTokens = [
      "--bow-ground",
      "--bow-topbar",
      "--bow-surface",
      "--bow-input-bg",
      "--bow-desk",
      "--bow-desk-border",
      "--bow-ink",
      "--bow-ink-muted",
      "--bow-brand",
      "--bow-destructive",
      "--bow-destructive-hover",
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

  it("ensures all warm-paper foreground/background color pairs pass WCAG AA (>= 4.5:1)", () => {
    const warmCss = fs.readFileSync(path.join(themesDir, "warm-paper.css"), "utf8");
    const vars = parseCssCustomProperties(warmCss);

    const pairs: Array<[string, string, string]> = [
      ["ink on ground", vars["--bow-ink"], vars["--bow-ground"]],
      ["ink on surface", vars["--bow-ink"], vars["--bow-surface"]],
      ["ink on input-bg", vars["--bow-ink"], vars["--bow-input-bg"]],
      ["ink-secondary on surface", vars["--bow-ink-secondary"], vars["--bow-surface"]],
      ["ink-muted on surface", vars["--bow-ink-muted"], vars["--bow-surface"]],
      ["ink-faint on surface", vars["--bow-ink-faint"], vars["--bow-surface"]],
      ["ink-faint on input-bg", vars["--bow-ink-faint"], vars["--bow-input-bg"]],
      ["ink-faint on surface-muted", vars["--bow-ink-faint"], vars["--bow-surface-muted"]],
      ["brand on surface-active", vars["--bow-brand"], vars["--bow-surface-active"]],
      ["ink-muted on surface-active", vars["--bow-ink-muted"], vars["--bow-surface-active"]],
      ["ink-faint on surface-active", vars["--bow-ink-faint"], vars["--bow-surface-active"]],
      ["white on brand CTA", "#ffffff", vars["--bow-brand"]],
      ["white on destructive CTA", "#ffffff", vars["--bow-destructive"]],
      ["brand on brand-soft", vars["--bow-brand"], vars["--bow-brand-soft"]],
      ["brand on surface", vars["--bow-brand"], vars["--bow-surface"]],
      ["positive on positive-soft", vars["--bow-positive"], vars["--bow-positive-soft"]],
      ["warning on warning-soft", vars["--bow-warning"], vars["--bow-warning-soft"]],
      ["negative on negative-soft", vars["--bow-negative"], vars["--bow-negative-soft"]],
      ["info on info-soft", vars["--bow-info"], vars["--bow-info-soft"]],
      ["tooltip-ink on tooltip-bg", vars["--bow-tooltip-ink"], vars["--bow-tooltip-bg"]],
    ];

    for (const [label, fg, bg] of pairs) {
      expect(fg, `${label} fg`).toMatch(/^#[0-9a-f]{6}$/i);
      expect(bg, `${label} bg`).toMatch(/^#[0-9a-f]{6}$/i);
      const ratio = contrastRatio(fg, bg);
      expect(ratio, `${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("scopes midnight-ribbon dark hex surface overrides under :root[data-theme] so ribbon-light and future themes never inherit dark patches", () => {
    const midnightCss = fs.readFileSync(path.join(themesDir, "midnight-ribbon.css"), "utf8");
    const ribbonLightCss = fs.readFileSync(path.join(themesDir, "ribbon-light.css"), "utf8");
    const buttonTsx = fs.readFileSync(path.join(srcDir, "components/ui/button.tsx"), "utf8");

    // Strip all `:root[data-theme="midnight-ribbon"] ... { ... }` blocks and confirm no dark hex gradients remain unscoped
    const withoutScopedDark = midnightCss.replace(
      /:root\[data-theme="midnight-ribbon"\][^{]*\{[^}]*\}/g,
      "",
    );
    for (const darkHex of ["#232952", "#143937", "#3b321d", "#402131", "#202749", "#231f47"]) {
      expect(withoutScopedDark, `unscoped ${darkHex} leaks to future themes`).not.toContain(darkHex);
    }

    expect(ribbonLightCss).toContain('.bow-kpi-card-indigo .bow-kpi-icon');
    expect(ribbonLightCss).toContain('.bow-resolve-btn');
    expect(buttonTsx).toContain("var(--bow-destructive,var(--bow-negative))");
  });
});

describe("ThemeSwitcher & AppShell integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useThemeStore.getState().setTheme("midnight-ribbon");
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
      expect(screen.getByText(theme.name)).toBeInTheDocument();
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

    const badge = screen.getByText("护眼");
    expect(badge.className).toContain("py-0.5");
    expect(badge.className).toContain("leading-none");
    expect(badge.className).not.toContain("py-0.2");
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
});

describe("De-hardcoding hygiene & SettingsPage appearance selector", () => {
  const srcDir = path.resolve(__dirname, "..");

  it("contains zero leftover dark hardcoded hex patches across pages and studio components", () => {
    const targetFiles = [
      "pages/LedgerPage.tsx",
      "pages/SettingsPage.tsx",
      "pages/MatchesPage.tsx",
      "pages/StudioPage.tsx",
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
    useThemeStore.getState().setTheme("midnight-ribbon");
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
});
