# Bow简历工作台 · 可扩展多主题体系与「护眼简约」主题实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a declarative, extensible multi-theme registry and CSS package architecture for Bow简历工作台, ship the WCAG AA-verified pale-yellow minimalist theme（「护眼简约」`warm-paper`）alongside the existing `midnight-ribbon` and `ribbon-light` themes, upgrade the header toggle to an extensible swatch menu, and eliminate all ~50 hardcoded dark color/gradient patches across the 4 pages and shared UI primitives.

**Architecture:** A pure-data theme manifest (`frontend/src/themes/manifest.ts`) acts as the single source of truth for both the frontend runtime (`registry.ts` + Zustand `useThemeStore`) and a Vite `transformIndexHtml` plugin that injects a zero-FOUC `<head>` init script into `index.html`. Each theme lives in its own CSS file (`frontend/src/themes/*.css`) imported into `index.css` and selected via `:root[data-theme="<id>"]`, while all pages and UI primitives bind exclusively to semantic Tailwind v4 `@theme inline` tokens and theme surface classes.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4 (`@theme inline`), Radix UI (`Popover`, `Sheet`, `Dialog`, `Select`, `Switch`, `Tooltip`), Zustand, Vite 6, Vitest + React Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-29-multi-theme-system-design.md`

## Global Constraints

- Do not add any new npm dependencies; use existing React 19, Tailwind v4, Radix UI, Lucide icons, and Zustand only.
- Do not alter page layout architecture, navigation routes, 3-pane studio ergonomics, or any existing user feature across `/ledger`, `/matches`, `/studio`, and `/settings`.
- Do not modify read-only ASu assets or scripts under `~/.agents/`; the A4 resume preview iframe sheet inside `CanvasPreview` must remain pure white (`#ffffff`).
- Preserve `localStorage` key `bow-workbench-theme` with backward-compatible migration: `"dark"` → `"midnight-ribbon"`, `"light"` → `"ribbon-light"`, missing/unknown → `"midnight-ribbon"`.
- Every `warm-paper` text, button, badge, and placeholder color pair must achieve WCAG AA contrast (≥ 4.5:1), and `midnight-ribbon` dark appearance must have zero visual regression.
- Work on a dedicated branch `feat/multi-theme-system` created from `main`.

## Review Focus

1. **Legacy or corrupted `localStorage` values** (`"dark"`, `"light"`, `"nonexistent"`, `""`) in `bow-workbench-theme` — must deterministically migrate or fall back to `"midnight-ribbon"` without crashing or leaving `data-theme` blank. (Pinned in Task 1)
2. **Restricted `localStorage` throwing `SecurityError`/`QuotaExceededError`** — both the injected `<head>` anti-FOUC script and `useThemeStore` must catch storage errors cleanly and render `"midnight-ribbon"`. (Pinned in Task 1)
3. **Built `dist/index.html` anti-FOUC parity** — `vite build` output must contain the generated synchronous `<script>` inside `<head>` with all registered theme IDs and `colorScheme` values from `manifest.ts`, so reloading in `warm-paper` never flashes dark. (Pinned in Task 1 & Task 4)
4. **Theme CSS completeness and `warm-paper` WCAG AA math** — every entry in `THEME_REGISTRY` must have a matching `themes/<id>.css` file declaring `:root[data-theme="<id>"]`, and every `warm-paper` semantic foreground/background pair must mathematically pass ≥ 4.5:1 contrast. (Pinned in Task 2)
5. **Cross-page visual sync & zero dark-patch regressions** — switching themes via either the topbar `ThemeSwitcher` or `SettingsPage` appearance card must immediately update `html[data-theme]`, `colorScheme`, active nav text legibility (no forced `text-white`), form input fills (`--bow-input-bg`), KPI cards, comment cards, and canvas desk borders without leaving dark hex patches. (Pinned in Task 3 & Task 4)

---

## File Structure Overview

- **Create:**
  - `frontend/src/themes/manifest.ts` — Pure-data theme manifest, `ThemeId` union, `THEME_REGISTRY`, legacy aliases, `resolveThemeId`, `getThemeDefinition`, `buildThemeInitScript`.
  - `frontend/src/themes/registry.ts` — Browser runtime helpers (`readStoredThemeId`, `applyThemeToDocument`, `initThemeFromStorage`).
  - `frontend/src/themes/midnight-ribbon.css` — Theme 1 (`midnight-ribbon`, default dark) tokens & surface classes.
  - `frontend/src/themes/warm-paper.css` — Theme 2 (`warm-paper`, eye-care pale yellow minimalist) tokens & surface classes.
  - `frontend/src/themes/ribbon-light.css` — Theme 3 (`ribbon-light`, legacy light variant) tokens & surface classes.
  - `frontend/src/stores/useThemeStore.ts` — Zustand store syncing `themeId` with DOM and `localStorage`.
  - `frontend/src/components/layout/ThemeSwitcher.tsx` — Extensible swatch Popover switcher (desktop topbar) + compact inline list (mobile drawer).
  - `frontend/src/__tests__/theme_system.test.tsx` — Unit, contrast, CSS parity, anti-FOUC script, and UI integration tests.
- **Modify:**
  - `frontend/vite.config.ts` — Add `transformIndexHtml` plugin injecting `buildThemeInitScript()`.
  - `frontend/src/index.css` — Import the 3 theme CSS files, expose new semantic tokens in `@theme inline`, keep base/scrollbar/reduced-motion rules.
  - `frontend/src/components/layout/AppShell.tsx` — Replace binary Sun/Moon toggle with `ThemeSwitcher`, remove hardcoded nav `text-white` and tooltip `#cbd5e1`.
  - `frontend/src/components/ui/{input,textarea,select,button,dialog,sheet,tooltip,switch}.tsx` — Bind to `--bow-input-bg`, `--bow-overlay`, `--bow-tooltip-*`, `--bow-negative`, `--bow-positive`.
  - `frontend/src/pages/{LedgerPage,SettingsPage,MatchesPage,StudioPage}.tsx` — De-hardcode dark KPI cards, borders, brand callout, accents; add Settings appearance card.
  - `frontend/src/components/studio/{CanvasPreview,CommentSidebar,ResumeEditorPanel,ExportDialog,AiPolishDialog,FloatingNodeToolbar}.tsx` — Replace hardcoded hex/gradients with semantic classes/tokens and `.bow-desk-ornament`.

---

### Task 1: Theme Manifest, Registry, Zustand Store & Vite Anti-FOUC Injection

**Files:**
- Create: `frontend/src/themes/manifest.ts`
- Create: `frontend/src/themes/registry.ts`
- Create: `frontend/src/stores/useThemeStore.ts`
- Modify: `frontend/vite.config.ts:1-29`
- Test: `frontend/src/__tests__/theme_system.test.tsx`

**Interfaces:**
- Consumes: `zustand` (`create`), Vite `Plugin` (`transformIndexHtml`).
- Produces:
  - `frontend/src/themes/manifest.ts`:
    - `export type ThemeId = "midnight-ribbon" | "warm-paper" | "ribbon-light";`
    - `export interface ThemeDefinition { id: ThemeId; name: string; shortName: string; description: string; colorScheme: "dark" | "light"; swatches: [string, string, string, string]; badge?: string; }`
    - `export const THEME_STORAGE_KEY = "bow-workbench-theme";`
    - `export const DEFAULT_THEME_ID: ThemeId = "midnight-ribbon";`
    - `export const LEGACY_THEME_ALIASES: Record<string, ThemeId>;` (`dark` → `midnight-ribbon`, `light` → `ribbon-light`)
    - `export const THEME_REGISTRY: readonly ThemeDefinition[];`
    - `export function resolveThemeId(raw: string | null | undefined): ThemeId;`
    - `export function getThemeDefinition(id: ThemeId): ThemeDefinition;`
    - `export function buildThemeInitScript(): string;`
  - `frontend/src/themes/registry.ts`:
    - `export function readStoredThemeId(): ThemeId;`
    - `export function applyThemeToDocument(themeId: ThemeId): void;`
    - `export function persistThemeId(themeId: ThemeId): void;`
    - `export function initThemeFromStorage(): ThemeId;`
  - `frontend/src/stores/useThemeStore.ts`:
    - `export const useThemeStore: UseBoundStore<StoreApi<{ themeId: ThemeId; setTheme: (id: ThemeId) => void; syncFromStorage: () => void; }>>;`

- [ ] **Step 1: Create feature branch `feat/multi-theme-system` from `main` (if not already on it)**

Run: `git checkout -b feat/multi-theme-system`
Expected: Switched to a new branch `'feat/multi-theme-system'`.

- [ ] **Step 2: Write failing tests in `frontend/src/__tests__/theme_system.test.tsx`**

Include tests covering:
- `THEME_REGISTRY` contains `midnight-ribbon`, `warm-paper`, `ribbon-light` with unique IDs and 4-swatch tuples.
- `resolveThemeId("dark") === "midnight-ribbon"`, `resolveThemeId("light") === "ribbon-light"`, `resolveThemeId("warm-paper") === "warm-paper"`, `resolveThemeId("invalid") === "midnight-ribbon"`, `resolveThemeId(null) === "midnight-ribbon"`.
- `initThemeFromStorage()` migrates legacy `"light"` in `localStorage` to `"ribbon-light"`, sets `document.documentElement.dataset.theme === "ribbon-light"`, `dataset.colorScheme === "light"`, and `style.colorScheme === "light"`.
- `useThemeStore.getState().setTheme("warm-paper")` updates store state, DOM attributes (`data-theme="warm-paper"`, `data-color-scheme="light"`), and `localStorage.getItem("bow-workbench-theme") === "warm-paper"`.
- `readStoredThemeId()` and `setTheme()` do not throw when `Storage.prototype.getItem` / `setItem` throw `DOMException("SecurityError")`.
- Evaluating `buildThemeInitScript()` via `new Function(buildThemeInitScript())()` with `localStorage` containing `"warm-paper"`, `"dark"`, `"unknown"`, and throwing `getItem` produces exact expected `dataset.theme` and `style.colorScheme` without errors.

- [ ] **Step 3: Run the new test file to verify it fails**

Run (in `frontend/`): `npx vitest run src/__tests__/theme_system.test.tsx`
Expected: FAIL because `manifest.ts`, `registry.ts`, and `useThemeStore.ts` do not exist yet.

- [ ] **Step 4: Implement `frontend/src/themes/manifest.ts`**

Define the exact `ThemeId`, `ThemeDefinition`, `THEME_STORAGE_KEY = "bow-workbench-theme"`, `DEFAULT_THEME_ID = "midnight-ribbon"`, `LEGACY_THEME_ALIASES`, and the 3 `THEME_REGISTRY` entries from Spec §5.1 (with `warm-paper` swatches `["#f4efde", "#fbf8ec", "#be3450", "#166534"]`).
Implement `resolveThemeId`, `getThemeDefinition`, and `buildThemeInitScript()` (generates a compact self-invoking synchronous JS snippet embedding serialized `THEME_STORAGE_KEY`, `DEFAULT_THEME_ID`, `LEGACY_THEME_ALIASES`, and `{ [id]: colorScheme }` map wrapped in `try/catch`). Keep this file 100% pure data with zero DOM or browser-global imports so `vite.config.ts` can import it directly.

- [ ] **Step 5: Implement `frontend/src/themes/registry.ts` and `frontend/src/stores/useThemeStore.ts`**

- In `registry.ts`: implement `readStoredThemeId()`, `applyThemeToDocument(themeId)`, `persistThemeId(themeId)`, and `initThemeFromStorage()` (auto-writes migrated ID back when raw value was a legacy alias; guards all `window`/`localStorage`/`document` access with `typeof` and `try/catch`).
- In `useThemeStore.ts`: create Zustand store initialized via `initThemeFromStorage()`, with `setTheme(id)` validating via `resolveThemeId`, applying to document, persisting to `localStorage`, and updating `themeId`; plus `syncFromStorage()` re-reading storage (helpful in tests and cross-tab focus sync).

- [ ] **Step 6: Wire Vite `transformIndexHtml` anti-FOUC plugin in `frontend/vite.config.ts`**

Import `buildThemeInitScript` from `./src/themes/manifest` in `frontend/vite.config.ts` and add an inline plugin `bowThemeInitHtml()` returning `{ tag: "script", attrs: { "data-bow-theme-init": "true" }, children: buildThemeInitScript(), injectTo: "head-prepend" }` from `transformIndexHtml()`.

- [ ] **Step 7: Run tests and typecheck to verify Task 1 passes**

Run (in `frontend/`): `npx vitest run src/__tests__/theme_system.test.tsx; npm run typecheck`
Expected: All tests in `theme_system.test.tsx` PASS, typecheck exits 0.

- [ ] **Step 8: Commit Task 1 (including design spec & plan on feature branch)**

```bash
git add docs/superpowers/specs/2026-12-29-multi-theme-system-design.md docs/superpowers/plans/2026-12-29-multi-theme-system.md frontend/src/themes/manifest.ts frontend/src/themes/registry.ts frontend/src/stores/useThemeStore.ts frontend/vite.config.ts frontend/src/__tests__/theme_system.test.tsx
git commit -m "feat(theme): add declarative theme manifest, store, and Vite anti-FOUC injection"
```

---

### Task 2: Modular Theme CSS Packages (`midnight-ribbon`, `warm-paper`, `ribbon-light`) & Semantic Surface Classes

**Files:**
- Create: `frontend/src/themes/midnight-ribbon.css`
- Create: `frontend/src/themes/warm-paper.css`
- Create: `frontend/src/themes/ribbon-light.css`
- Modify: `frontend/src/index.css:1-273`
- Test: `frontend/src/__tests__/theme_system.test.tsx`

**Interfaces:**
- Consumes: `THEME_REGISTRY` from `frontend/src/themes/manifest.ts` (each `id` maps 1:1 to `frontend/src/themes/${id}.css` and `:root[data-theme="${id}"]`).
- Produces:
  - Tailwind `@theme inline` tokens in `index.css`: all existing `--color-*` tokens PLUS `--color-input-bg: var(--bow-input-bg)`, `--color-desk-border: var(--bow-desk-border)`, `--color-desk-empty-border: var(--bow-desk-empty-border)`, `--color-tooltip-bg: var(--bow-tooltip-bg)`, `--color-tooltip-ink: var(--bow-tooltip-ink)`, `--color-tooltip-muted: var(--bow-tooltip-muted)`.
  - Semantic CSS surface & component classes themed per `[data-theme]` across all 3 theme files:
    - `.bow-stage-bg`, `.bow-ribbon-line`, `.bow-nav-active` (including `.bow-nav-active-icon`), `.bow-cta-gradient`, `.bow-rose-pill`, `.bow-cyan-btn`, `.bow-indigo-btn`
    - `.bow-blueprint-desk`, `.bow-desk-ornament`, `.elevation-float`, `.elevation-paper`
    - `.bow-kpi-card` + `.bow-kpi-card-indigo`, `.bow-kpi-card-positive`, `.bow-kpi-card-warning`, `.bow-kpi-card-negative` (with inner `.bow-kpi-title`, `.bow-kpi-value`, `.bow-kpi-sub`, `.bow-kpi-icon`)
    - `.bow-validate-btn`, `.bow-brand-callout`, `.bow-ai-action-btn`, `.bow-resolve-btn`, `.bow-editor-tab-active`

- [ ] **Step 1: Add failing CSS parity and `warm-paper` WCAG AA contrast tests to `frontend/src/__tests__/theme_system.test.tsx`**

Add two test blocks using Node `fs`/`path`:
1. `every theme in THEME_REGISTRY has a matching CSS file declaring :root[data-theme="<id>"]` — verifies `src/themes/${t.id}.css` exists, contains `:root[data-theme="${t.id}"]`, defines `--bow-ground`, `--bow-surface`, `--bow-input-bg`, `--bow-ink`, `--bow-brand`, and is imported in `src/index.css`.
2. `warm-paper CSS tokens meet WCAG AA contrast (>= 4.5:1)` — parses hex values from `src/themes/warm-paper.css` and asserts contrast ratio ≥ 4.5 for:
   - `--bow-ink` on `--bow-ground`, `--bow-surface`, `--bow-input-bg`
   - `--bow-ink-secondary`, `--bow-ink-muted`, `--bow-ink-faint` on `--bow-surface`
   - `--bow-ink-faint` on `--bow-input-bg` and `--bow-surface-muted`
   - `#ffffff` on `--bow-brand`
   - `--bow-brand` on `--bow-brand-soft` and `--bow-surface`
   - `--bow-positive` on `--bow-positive-soft`
   - `--bow-warning` on `--bow-warning-soft`
   - `--bow-negative` on `--bow-negative-soft`
   - `--bow-info` on `--bow-info-soft`

- [ ] **Step 2: Run test file to verify new CSS tests fail**

Run (in `frontend/`): `npx vitest run src/__tests__/theme_system.test.tsx`
Expected: FAIL because `themes/*.css` files do not exist yet.

- [ ] **Step 3: Create `frontend/src/themes/midnight-ribbon.css`**

Define `:root, :root[data-theme="midnight-ribbon"]` containing the exact existing dark midnight-ribbon tokens (zero color drift), plus the new tokens:
- `--bow-input-bg: #141c2e;`
- `--bow-desk-border: #2a4f5e;`
- `--bow-desk-empty-border: #4c7e8f;`
- `--bow-overlay: rgba(8, 12, 25, 0.7);`
- `--bow-tooltip-bg: #11182c; --bow-tooltip-ink: #f3f6fc; --bow-tooltip-muted: #cbd5e1;`
And define all midnight-ribbon surface classes (`.bow-stage-bg`, `.bow-ribbon-line` 2px rainbow gradient, `.bow-nav-active` gradient with `color: #ffffff`, `.bow-cta-gradient`, `.bow-rose-pill`, `.bow-cyan-btn`, `.bow-indigo-btn`, `.bow-blueprint-desk`, `.elevation-float`, `.elevation-paper`, `.bow-kpi-card-*` preserving the exact 4 dark gradients from `LedgerPage.tsx`, `.bow-validate-btn`, `.bow-brand-callout`, `.bow-ai-action-btn`, `.bow-resolve-btn`, `.bow-editor-tab-active`).

- [ ] **Step 4: Create `frontend/src/themes/warm-paper.css`**

Define `:root[data-theme="warm-paper"]` with the exact Spec §5.3 eye-care pale-yellow tokens (`--bow-ground: #f4efde`, `--bow-topbar: #fbf8ec`, `--bow-subbar: #fdfaf1`, `--bow-surface: #fbf8ec`, `--bow-surface-raised: #fffdf7`, `--bow-input-bg: #fffdf7`, `--bow-surface-muted: #eee8d3`, `--bow-surface-active: #e6dec4`, `--bow-desk: #efe9d4`, `--bow-desk-border: #dfd6bc`, `--bow-desk-empty-border: #c9be9e`, `--bow-border-hairline: #e4dcc6`, `--bow-border-rule: #ece5d2`, `--bow-border-control: #d7ceb5`, `--bow-border-strong: #bfb496`, `--bow-ink: #2b2822`, `--bow-ink-secondary: #4d483e`, `--bow-ink-muted: #6b6557`, `--bow-ink-faint: #6e6758`, `--bow-primary: #6d4ba8`, `--bow-primary-hover: #5a3b8f`, `--bow-brand: #be3450`, `--bow-brand-hover: #a52942`, `--bow-brand-soft: #fce9ee`, `--bow-brand-border: #efc2cf`, `--bow-positive: #166534`, `--bow-positive-soft: #eaf6ed`, `--bow-positive-border: #b6dfc2`, `--bow-warning: #9a520c`, `--bow-warning-soft: #fdf3df`, `--bow-warning-border: #eed29d`, `--bow-negative: #b4233f`, `--bow-negative-soft: #fcedef`, `--bow-negative-border: #f2bcc5`, `--bow-info: #245896`, `--bow-info-soft: #eef4fb`, `--bow-info-border: #c3d8f0`, `--bow-overlay: rgba(43, 40, 34, 0.34)`, `--bow-tooltip-bg: #2b2822`, `--bow-tooltip-ink: #fbf8ec`, `--bow-tooltip-muted: #d9d2c0`).
Define all `warm-paper` surface overrides matching `ui/主题2.jpeg` + pale-yellow minimalism:
- `.bow-stage-bg`: pure `#f4efde`, `background-image: none`.
- `.bow-ribbon-line`: `height: 1px; background: var(--bow-border-hairline);` (no neon stripe).
- `.bow-nav-active`: `background: var(--bow-brand-soft); color: var(--bow-brand); box-shadow: inset 0 0 0 1px var(--bow-brand-border);` (and nested icon inherits `var(--bow-brand)`).
- `.bow-cta-gradient`, `.bow-rose-pill`: restrained solid rose `#be3450` (`hover: #a52942`), subtle warm shadow, white text.
- `.bow-cyan-btn`, `.bow-indigo-btn`: clean minimalist low-saturation solid/tinted buttons (`#245896` info solid or soft tinted `#eef4fb` with `#245896` text/border; keep contrast ≥ 4.5:1 — use clean solid `#245896` / `#5a4390` with crisp white text and subtle warm shadow so button text stays white cleanly across themes without breaking `text-white` in `button.tsx`!).
- `.bow-blueprint-desk`: `#efe9d4` + subtle `radial-gradient(circle, rgba(139, 126, 98, 0.24) 1px, transparent 1px)` at `18px 18px`.
- `.bow-desk-ornament`: `display: none;`.
- `.elevation-float` & `.elevation-paper`: soft warm tactile shadows.
- `.bow-kpi-card-*`: light tinted cream/pastel cards (`#f3effa` / `#eaf6ed` / `#fdf3df` / `#fcedef`) with semantic borders and high-contrast values/labels (no dark `#232952` gradients).
- `.bow-validate-btn`, `.bow-brand-callout`, `.bow-ai-action-btn` (solid `#be3450` or soft-rose bordered chip), `.bow-resolve-btn` (soft mint `#eaf6ed` with `#166534` text & `#b6dfc2` border matching `ui/主题2.jpeg`), `.bow-editor-tab-active` (soft-rose `#fce9ee` pill with `#be3450` text & `#efc2cf` border).
- Custom scrollbar thumb tailored to warm neutral (`rgba(110, 103, 88, 0.3)` / hover `rgba(190, 52, 80, 0.48)`).

- [ ] **Step 5: Create `frontend/src/themes/ribbon-light.css` and update `frontend/src/index.css`**

- Extract existing `:root[data-theme="light"]` tokens into `frontend/src/themes/ribbon-light.css` under `:root[data-theme="ribbon-light"]`, adding `--bow-input-bg: #ffffff`, `--bow-desk-border: #b8ced6`, `--bow-desk-empty-border: #8eb2bf`, `--bow-overlay: rgba(24, 25, 43, 0.42)`, `--bow-tooltip-bg: #1e2036`, `--bow-tooltip-ink: #f8f9fc`, `--bow-tooltip-muted: #cbd5e1`, and clean light versions of `.bow-kpi-card-*`, `.bow-validate-btn`, and `.bow-brand-callout` so `ribbon-light` also renders cleanly on `LedgerPage` and `SettingsPage`.
- Refactor `frontend/src/index.css` to `@import "tailwindcss";` + `@import "./themes/midnight-ribbon.css";` + `@import "./themes/warm-paper.css";` + `@import "./themes/ribbon-light.css";`, keep `@theme inline` with the new semantic tokens (`--color-input-bg`, `--color-desk-border`, `--color-desk-empty-border`, `--color-tooltip-bg`, `--color-tooltip-ink`, `--color-tooltip-muted`), base layer, `.tabular-nums`, scrollbar defaults, and `prefers-reduced-motion`.

- [ ] **Step 6: Run tests and typecheck to verify Task 2 passes**

Run (in `frontend/`): `npx vitest run src/__tests__/theme_system.test.tsx; npm run typecheck`
Expected: All CSS parity & WCAG AA contrast tests PASS.

- [ ] **Step 7: Commit Task 2**

```bash
git add frontend/src/themes/midnight-ribbon.css frontend/src/themes/warm-paper.css frontend/src/themes/ribbon-light.css frontend/src/index.css frontend/src/__tests__/theme_system.test.tsx
git commit -m "feat(theme): add modular theme CSS packages and warm-paper eye-care palette"
```

---

### Task 3: Extensible `ThemeSwitcher` Menu (`AppShell`) & Semantic UI Primitives Refactor

**Files:**
- Create: `frontend/src/components/layout/ThemeSwitcher.tsx`
- Modify: `frontend/src/components/layout/AppShell.tsx:1-426`
- Modify: `frontend/src/components/ui/input.tsx:1-22`
- Modify: `frontend/src/components/ui/textarea.tsx:1-21`
- Modify: `frontend/src/components/ui/select.tsx:1-35`
- Modify: `frontend/src/components/ui/button.tsx:1-40`
- Modify: `frontend/src/components/ui/dialog.tsx:1-25`
- Modify: `frontend/src/components/ui/sheet.tsx:1-25`
- Modify: `frontend/src/components/ui/tooltip.tsx:1-27`
- Modify: `frontend/src/components/ui/switch.tsx:1-26`
- Test: `frontend/src/__tests__/theme_system.test.tsx`

**Interfaces:**
- Consumes: `THEME_REGISTRY`, `getThemeDefinition` from `frontend/src/themes/manifest.ts`; `useThemeStore` from `frontend/src/stores/useThemeStore.ts`; Radix `Popover` primitives from `frontend/src/components/ui/popover.tsx`.
- Produces:
  - `export function ThemeSwitcher({ variant?: "popover" | "list", onSelectAfter?: () => void }: { variant?: "popover" | "list"; onSelectAfter?: () => void }): JSX.Element`

- [ ] **Step 1: Add failing React Testing Library tests for `ThemeSwitcher` and `AppShell` in `frontend/src/__tests__/theme_system.test.tsx`**

Test:
- Rendering `AppShell` inside `MemoryRouter` + `TooltipProvider` renders a button with `aria-label="切换界面主题"`.
- Clicking `切换界面主题` opens a menu listing all 3 themes (`星夜丝带`, `护眼简约`, `星夜浅色` — exact `name` strings from `THEME_REGISTRY`).
- Clicking `护眼简约` updates `document.documentElement.dataset.theme === "warm-paper"`, `dataset.colorScheme === "light"`, `localStorage.getItem("bow-workbench-theme") === "warm-paper"`, and closes the popover.
- Rendering `ThemeSwitcher` with `variant="list"` renders all registered themes as clickable options with `aria-pressed` state.

- [ ] **Step 2: Run test file to verify the new UI tests fail**

Run (in `frontend/`): `npx vitest run src/__tests__/theme_system.test.tsx`
Expected: FAIL because `ThemeSwitcher` does not exist and `AppShell` still renders the old binary toggle.

- [ ] **Step 3: Create `frontend/src/components/layout/ThemeSwitcher.tsx`**

- `variant="popover"` (default, used in desktop topbar):
  - Trigger button (`aria-label="切换界面主题"`): displays overlapping 3-dot swatch preview for the active theme + active `shortName` (`hidden xl:inline`) + `ChevronDown`.
  - `PopoverContent` (`align="end"`, `className="w-[288px] p-2"`): header 「界面主题」 + subtitle 「即时切换，自动记住偏好」 + mapped list of `THEME_REGISTRY` buttons (`role="menuitemradio"` or button with `aria-pressed`), each showing 3-color preview card/dots, theme `name`, optional `badge`, `description`, and active `Check` icon. Clicking calls `setTheme(item.id)`, closes the popover, and calls `onSelectAfter?.()`.
- `variant="list"` (used in mobile Sheet drawer): renders vertical compact buttons iterating `THEME_REGISTRY` with swatch dots, `name`, `badge`, and active indicator.

- [ ] **Step 4: Update `frontend/src/components/layout/AppShell.tsx`**

- Remove local `theme` `useState`/`useEffect` and `THEME_STORAGE_KEY`; mount `useThemeStore` instead (no duplicate DOM/storage writes).
- Replace the desktop Sun/Moon toggle with `<ThemeSwitcher variant="popover" />` (visible on all screens or `sm:inline-flex` + mobile Sheet `<ThemeSwitcher variant="list" onSelectAfter={() => setMobileNavOpen(false)} />`).
- On both desktop and mobile `NavLink` items: remove forced `text-white` when `isActive` so `.bow-nav-active` controls both text and icon color cleanly (`isActive ? "bow-nav-active" : ...`, and icon uses `isActive ? "text-current" : "text-brand"`).
- In the Environment Status Tooltip: replace hardcoded `text-white` / `text-[#cbd5e1]` with `text-tooltip-ink` / `text-tooltip-muted`.
- Keep `.bow-ribbon-line` using `h-[var(--bow-ribbon-height,2px)]` or pure `.bow-ribbon-line` (letting theme CSS define `height: 2px` vs `1px` cleanly without Tailwind `h-[2px]` overriding it!).

- [ ] **Step 5: Refactor shared UI primitives to semantic theme tokens**

- `input.tsx`, `textarea.tsx`, `select.tsx`: replace `bg-surface-muted` with `bg-input-bg`.
- `button.tsx`: replace `bg-[#e11d48] text-white hover:bg-[#be123c]` with `bg-negative text-white hover:opacity-90 focus-visible:ring-negative/40`.
- `dialog.tsx`, `sheet.tsx`: replace `bg-[#080c19]/70` and `bg-[#080c19]/65` with `bg-[var(--bow-overlay)]`.
- `tooltip.tsx`: replace `bg-[#11182c]` and `text-[#f3f6fc]` with `bg-tooltip-bg` and `text-tooltip-ink`.
- `switch.tsx`: replace `data-[state=checked]:bg-[#10b981]` with `data-[state=checked]:bg-positive`.

- [ ] **Step 6: Run full frontend test suite & typecheck**

Run (in `frontend/`): `npm test; npm run typecheck`
Expected: All existing + new Vitest tests PASS, typecheck exits 0.

- [ ] **Step 7: Commit Task 3**

```bash
git add frontend/src/components/layout/ThemeSwitcher.tsx frontend/src/components/layout/AppShell.tsx frontend/src/components/ui/ frontend/src/__tests__/theme_system.test.tsx
git commit -m "feat(theme): add extensible ThemeSwitcher popover and semanticize UI primitives"
```

---

### Task 4: De-Hardcode All 4 Pages & Studio Components, Settings Appearance Card & Real-Browser Visual Verification

**Files:**
- Modify: `frontend/src/pages/LedgerPage.tsx`
- Modify: `frontend/src/pages/SettingsPage.tsx`
- Modify: `frontend/src/pages/MatchesPage.tsx`
- Modify: `frontend/src/pages/StudioPage.tsx`
- Modify: `frontend/src/components/studio/CanvasPreview.tsx`
- Modify: `frontend/src/components/studio/CommentSidebar.tsx`
- Modify: `frontend/src/components/studio/ResumeEditorPanel.tsx`
- Modify: `frontend/src/components/studio/ExportDialog.tsx`
- Modify: `frontend/src/components/studio/AiPolishDialog.tsx`
- Modify: `frontend/src/components/studio/FloatingNodeToolbar.tsx`
- Test: `frontend/src/__tests__/theme_system.test.tsx`

**Interfaces:**
- Consumes: semantic CSS classes from Task 2 (`.bow-kpi-card-*`, `.bow-validate-btn`, `.bow-brand-callout`, `.bow-ai-action-btn`, `.bow-resolve-btn`, `.bow-editor-tab-active`, `.bow-desk-ornament`, `border-desk-border`, `text-info`, `accent-brand`) and `THEME_REGISTRY` + `useThemeStore` from Task 1.
- Produces: fully theme-clean pages across all 4 routes, an in-page「界面主题」appearance selector card on `SettingsPage`, and verified production build `frontend/dist`.

- [ ] **Step 1: Add failing static hygiene & SettingsPage appearance tests to `frontend/src/__tests__/theme_system.test.tsx`**

Add tests asserting:
1. Target page & studio TSX files (`LedgerPage.tsx`, `SettingsPage.tsx`, `MatchesPage.tsx`, `StudioPage.tsx`, `CanvasPreview.tsx`, `CommentSidebar.tsx`, `ResumeEditorPanel.tsx`, `ExportDialog.tsx`, `AiPolishDialog.tsx`, `FloatingNodeToolbar.tsx`, `AppShell.tsx`) contain **zero** forbidden hardcoded dark hex color classes (`#232952`, `#143937`, `#3b321d`, `#402131`, `#202749`, `#231f47`, `#2a4f5e`, `#4c7e8f`, `#cbd5e1`, `#e2e8f0`, `#9fb0cb`, `#b8c4de`, `accent-[#ec4899]`, `text-[#38bdf8]`).
2. `SettingsPage` renders the「界面主题」appearance selector showing all `THEME_REGISTRY` themes and clicking「护眼简约」updates `useThemeStore.getState().themeId === "warm-paper"` and `document.documentElement.dataset.theme === "warm-paper"`.

- [ ] **Step 2: Run test file to verify new checks fail**

Run (in `frontend/`): `npx vitest run src/__tests__/theme_system.test.tsx`
Expected: FAIL on both the static hex-patch scan and the missing SettingsPage appearance selector.

- [ ] **Step 3: Refactor `LedgerPage.tsx`, `MatchesPage.tsx`, and `SettingsPage.tsx`**

- `LedgerPage.tsx`:
  - Migrate the 4 KPI cards to `.bow-kpi-card` + `.bow-kpi-card-indigo` / `.bow-kpi-card-positive` / `.bow-kpi-card-warning` / `.bow-kpi-card-negative` and inner `.bow-kpi-title`, `.bow-kpi-value`, `.bow-kpi-sub`, `.bow-kpi-icon` classes (zero hardcoded `#232952`/`#143937`/`#3b321d`/`#402131`/`#e2e8f0`/`#9fb0cb`).
  - Replace the「校验账本」button's hardcoded `#202749`/`#6366f1`/`#c7d2fe` with `.bow-validate-btn` and `text-primary`.
  - Replace `accent-[#ec4899]` with `accent-brand`.
- `SettingsPage.tsx`:
  - Add a clean「界面主题」appearance section inside the Settings page layout using `THEME_REGISTRY` and `useThemeStore` (showing 3-swatch preview cards, active ring, description, click-to-switch).
  - Replace hardcoded `#38bdf8`, `#f59e0b`, `#8b5cf6` section borders and icon/link colors with `border-info-border`, `border-warning-border`, `border-primary/40`, `text-info`.
  - Replace the About card's dark purple callout (`from-[#231f47] to-[#1a1f39]`, `text-[#b8c4de]`) with `.bow-brand-callout` and `text-ink-secondary`.
- `MatchesPage.tsx`:
  - Replace hardcoded `border-[#f59e0b]/40` and `border-[#8b5cf6]/45` with `border-warning-border` and `border-primary/40`.

- [ ] **Step 4: Refactor Studio components (`CanvasPreview`, `CommentSidebar`, `ResumeEditorPanel`, `StudioPage`, `ExportDialog`, `AiPolishDialog`, `FloatingNodeToolbar`)**

- `CanvasPreview.tsx`: replace `border-[#2a4f5e]` with `border-desk-border`, `border-[#4c7e8f]` with `border-desk-empty-border`, and add `bow-desk-ornament` class to the two corner `BowRibbonIcon` overlays.
- `CommentSidebar.tsx`: replace「AI 改写」hardcoded gradient with `.bow-ai-action-btn` and「已解决」`bg-[#10b981]` with `.bow-resolve-btn`.
- `ResumeEditorPanel.tsx`: replace the hardcoded rose-gradient active Tab classes with `.bow-editor-tab-active` (applied via `data-[state=active]` selector in theme CSS), `border-[#38bdf8]/45` with `border-info-border`, and `accent-[#ec4899]` with `accent-brand`.
- `StudioPage.tsx` & `ExportDialog.tsx`: replace `accent-[#ec4899]` with `accent-brand`.
- `AiPolishDialog.tsx` & `FloatingNodeToolbar.tsx`: replace `text-[#38bdf8]` with `text-info`.

- [ ] **Step 5: Run full unit tests, TypeScript check, production build, and verify `dist/index.html` anti-FOUC script**

Run (in `frontend/`): `npm run typecheck; npm test; npm run build`
Also inspect `frontend/dist/index.html` to confirm `data-bow-theme-init="true"` and `"warm-paper"` appear inside `<head>`.
Expected: TypeScript 0 errors, all Vitest suites PASS, Vite build succeeds cleanly, `dist/index.html` includes injected anti-FOUC script.

- [ ] **Step 6: Real-browser visual inspection across all 4 pages (1440px) in `warm-paper` & `midnight-ribbon`**

Start the local FastAPI server (serving fresh `frontend/dist`) and run a one-off Playwright/Edge headless capture script under `E:\Antigravity_Temp\theme_qa\` (same command per Windows sandbox rules) that:
1. Sets `localStorage["bow-workbench-theme"] = "warm-paper"` and reloads `/studio` — asserts `document.documentElement.dataset.theme === "warm-paper"` immediately on `DOMContentLoaded` and captures `warm-studio.png` + `warm-menu.png` (with `ThemeSwitcher` popover open).
2. Navigates to `/ledger`, `/matches`, `/settings` in `warm-paper` and captures `warm-ledger.png`, `warm-matches.png`, `warm-settings.png`.
3. Switches back to `midnight-ribbon` via the UI menu and captures `dark-studio.png`, `dark-ledger.png`.
Inspect EVERY captured screenshot with `read_file` to verify pale-yellow eye-care balance, crisp pure-white A4 paper contrast, legible text/buttons, zero dark patches in `warm-paper`, and zero regressions in `midnight-ribbon`. Fix any visual polish issue discovered before committing.

- [ ] **Step 7: Commit Task 4**

```bash
git add frontend/src/pages/ frontend/src/components/studio/ frontend/src/__tests__/theme_system.test.tsx
git commit -m "feat(theme): semanticize all 4 pages and studio components with warm-paper QA"
```
