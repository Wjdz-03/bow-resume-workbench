# Apple HIG Full-App UI Refactor & Dual-Theme System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the entire Bow简历工作台 frontend around Apple HIG (`dickwu/apple-design-skill`), replacing the 3 legacy themes with 2 clean WCAG-verified themes (`apple-clarity` default + refined `warm-paper`), a macOS collapsible Liquid Glass sidebar + 3-zone top toolbar, unified Apple primitives, and refactored layouts across all 6 pages with 100% functional parity.

**Architecture:** The theme manifest (`manifest.ts`) and Vite pre-paint anti-FOUC bootstrap shrink cleanly to 2 light themes (`apple-clarity` and `warm-paper`) with automatic silent migration from legacy stored theme IDs. A dual-layer material system separates translucent Liquid Glass (`.bow-glass`, strictly for the sidebar, top toolbar, Studio floating QA/zoom capsule, and popovers) from crisp opaque content cards (`.bow-grouped-card`, zero `backdrop-filter`). `AppShell.tsx` manages a persistent docked 232px sidebar on the 5 standard routes and an ephemeral floating Liquid Glass overlay sidebar on `/studio` so the 3-pane `PanelGroup` and A4 canvas are never squeezed.

**Tech Stack:** React 19, TypeScript, Vite 7, Tailwind CSS v4 (`@theme inline`), Radix UI primitives, Zustand, `lucide-react`, Vitest + Testing Library, Headless Chromium CDP for 24-screenshot QA.

**Spec:** [2026-12-29-apple-hig-ui-refactor-design.md](../specs/2026-12-29-apple-hig-ui-refactor-design.md)

## Global Constraints

- **Two themes only**: `THEME_REGISTRY` contains strictly `apple-clarity` (default, `colorScheme: "light"`) and `warm-paper` (`colorScheme: "light"`). Delete `midnight-ribbon.css` and `ribbon-light.css`; migrate `"midnight-ribbon"`, `"ribbon-light"`, `"dark"`, `"light"` -> `"apple-clarity"` via `LEGACY_THEME_ALIASES`.
- **Two-layer material discipline (`liquid-glass.md`)**: `.bow-glass` (`backdrop-filter: blur(24px) saturate(180%)` with solid `--bow-surface-elevated` fallback under `@media (prefers-reduced-transparency: reduce)`) is used ONLY on functional chrome (sidebar, top toolbar, Studio floating bottom QA capsule, popover/dropdown surfaces) — NEVER on content cards, tables, list rows, or dialog/sheet bodies.
- **Strict WCAG ≥ 4.5:1 text contrast (`tokens.md`, `accessibility.md`)**: Every foreground/background pair (including `rgba()` alpha-composited labels and soft semantic fills) in BOTH `apple-clarity` and `warm-paper` must compute to ≥ 4.5:1.
- **No Apple trademarks/fonts/SF Symbols embedded (`web-build.md › Limits`)**: Use the system font stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", ...`) and `lucide-react` icons only.
- **Single logo anchor & button restraint (`branding.md`, `buttons.md › Style`)**: `<BowRibbonIcon />` renders ONLY in the sidebar header (and narrow-screen nav drawer), never repeated next to page `<h1>` titles. Keep prominent solid accent buttons to 1–2 per view; demote global `重置演示` to secondary/outline.
- **100% feature parity & zero backend changes**: Every existing route, filter, drawer, modal, drag-and-drop editor, SSE stream, export gate, snapshot preview/PDF export, Offer comparator, and `.env` API configuration remains intact.

## Review Focus

1. **Legacy `localStorage` migration & storage errors**: Stored values `"midnight-ribbon"`, `"ribbon-light"`, `"dark"`, `"light"`, garbage strings, or throwing `SecurityError` must all cleanly resolve to `"apple-clarity"` in both `buildThemeInitScript()` and `initThemeFromStorage()` without crashing (pinned in Task 1).
2. **Alpha-composited contrast pairs (`rgba()`)**: Semi-transparent labels (`rgba(60, 60, 67, 0.75)` on `#f2f2f7`, `rgba(60, 60, 67, 0.78)` on `rgba(120, 120, 128, 0.10)`) and `--bow-accent-text` on `--bow-brand-soft` must be composited before computing WCAG luminance ratios so low-contrast glass/muted combos cannot slip through (pinned in Task 1).
3. **Studio `/studio` floating overlay vs non-Studio docked sidebar state isolation**: Toggling/closing the floating sidebar overlay on `/studio` (button click, backdrop click, `Escape`, route transition) must NOT clobber `localStorage["bow-sidebar-collapsed"]` used by the other 5 routes, and `/studio` must never mount a docked sidebar beside `PanelGroup` (pinned in Task 3).
4. **Reduced transparency & reduced motion CSS degradation + legacy button variant safety**: `.bow-glass` must disable `backdrop-filter` and switch to `var(--bow-surface-elevated)` under `@media (prefers-reduced-transparency: reduce)`, and `Button` must accept `default | tinted | secondary | outline | ghost | destructive | link` plus gracefully map legacy `accent | cyan | indigo` without runtime or style breakage (pinned in Tasks 1 & 2).
5. **Cross-page functional parity & HIG hygiene invariants**: Static assertions confirm zero `<BowRibbonIcon />` inside `frontend/src/pages/*.tsx`, zero `.bow-glass` / `backdrop-blur` on content cards, zero leftover `midnight-ribbon` / `ribbon-light` / hardcoded dark hex strings, and all 6 page test suites remain green (pinned in Tasks 4–7).

---

### Task 1: Two-Theme Token System (`apple-clarity` + Refined `warm-paper`) & Computed Contrast Gate

**Files:**
- Create: `frontend/src/themes/apple-clarity.css`
- Modify: `frontend/src/themes/manifest.ts`
- Modify: `frontend/src/themes/warm-paper.css`
- Modify: `frontend/src/index.css`
- Delete: `frontend/src/themes/midnight-ribbon.css`
- Delete: `frontend/src/themes/ribbon-light.css`
- Test: `frontend/src/__tests__/theme_system.test.tsx`

**Interfaces:**
- Consumes: Vite `transformIndexHtml` hook in `frontend/vite.config.ts` calling `buildThemeInitScript()` from `frontend/src/themes/manifest.ts`.
- Produces:
  - `ThemeId = "apple-clarity" | "warm-paper"`
  - `DEFAULT_THEME_ID = "apple-clarity"`
  - `LEGACY_THEME_ALIASES` mapping `"midnight-ribbon" | "ribbon-light" | "dark" | "light"` -> `"apple-clarity"`
  - CSS custom properties (`--bow-ground`, `--bow-surface`, `--bow-surface-raised`, `--bow-surface-elevated`, `--bow-input-bg`, `--bow-surface-muted`, `--bow-surface-active`, `--bow-desk`, `--bow-desk-border`, `--bow-desk-empty-border`, `--bow-border-hairline`, `--bow-border-rule`, `--bow-border-control`, `--bow-border-strong`, `--bow-ink`, `--bow-ink-secondary`, `--bow-ink-muted`, `--bow-ink-faint`, `--bow-brand`, `--bow-brand-hover`, `--bow-accent-text`, `--bow-brand-soft`, `--bow-brand-border`, `--bow-positive*`, `--bow-warning*`, `--bow-negative*`, `--bow-destructive*`, `--bow-info*`, `--bow-glass-bg`, `--bow-glass-border`, `--bow-glass-highlight`, `--bow-overlay`, `--bow-tooltip-*`)
  - Shared utility classes in `index.css`: `.bow-glass`, `.bow-glass-pill`, `.bow-grouped-card`, `.bow-separator-inset`, `.elevation-float`, `.elevation-paper`, plus `@media (prefers-reduced-transparency: reduce)` and `@media (prefers-contrast: more)`.

- [ ] **Step 1: Write failing tests in `frontend/src/__tests__/theme_system.test.tsx`**
  - Update theme manifest assertions: `THEME_REGISTRY.map(t => t.id)` equals `["apple-clarity", "warm-paper"]`, `DEFAULT_THEME_ID === "apple-clarity"`.
  - Add legacy migration assertions for `"midnight-ribbon"`, `"ribbon-light"`, `"dark"`, `"light"`, `"unknown"`, and throwing `Storage.prototype.getItem` in both `resolveThemeId` / `initThemeFromStorage` and `buildThemeInitScript()`.
  - Assert `midnight-ribbon.css` and `ribbon-light.css` do not exist on disk and are not imported in `index.css`.
  - Upgrade contrast checker helper to parse both `#rrggbb` and `rgba(r, g, b, a)` with alpha compositing over the opaque base (`#ffffff` / `#f2f2f7` / `#fffdf7` / `#f4efde`), asserting **≥ 4.5:1** for all text/surface, white-on-brand, white-on-destructive, `--bow-accent-text` on `--bow-brand-soft`, and semantic badge pairs in BOTH `apple-clarity.css` and `warm-paper.css`.
  - Assert `index.css` defines `.bow-glass`, `@media (prefers-reduced-transparency: reduce)`, and `@media (prefers-contrast: more)`.

- [ ] **Step 2: Run test to verify RED**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/theme_system.test.tsx`
  - Expected: FAIL (`apple-clarity.css` missing, `THEME_REGISTRY` still has 3 old themes).

- [ ] **Step 3: Implement `manifest.ts`, `apple-clarity.css`, refined `warm-paper.css`, updated `index.css`, and delete the 2 legacy theme CSS files**
  - In `manifest.ts`: set `ThemeId = "apple-clarity" | "warm-paper"`, `DEFAULT_THEME_ID = "apple-clarity"`, `LEGACY_THEME_ALIASES` migrating all 4 legacy names to `"apple-clarity"`, and clean 2-entry `THEME_REGISTRY` (`Apple 清透` swatches `["#f2f2f7", "#ffffff", "#0071ec", "#166534"]`, `护眼简约` swatches `["#f4efde", "#fffdf7", "#b82f4b", "#166534"]`).
  - Create `apple-clarity.css` with exact verified token values from Spec §4.3 (`--bow-ground: #f2f2f7`, `--bow-surface: #ffffff`, `--bow-ink: #1d1d1f`, `--bow-ink-secondary: rgba(29, 29, 31, 0.78)`, `--bow-ink-muted: rgba(60, 60, 67, 0.75)`, `--bow-ink-faint: rgba(60, 60, 67, 0.78)`, `--bow-brand: #0071ec`, `--bow-brand-hover: #005ec4`, `--bow-accent-text: #0062ce`, `--bow-brand-soft: rgba(0, 113, 236, 0.10)`, `--bow-brand-border: rgba(0, 113, 236, 0.24)`, `--bow-positive: #166534`, `--bow-positive-soft: #eaf6ed`, `--bow-warning: #9a4d00`, `--bow-warning-soft: #fdf3df`, `--bow-negative: #c4261d`, `--bow-negative-soft: #fdecec`, `--bow-destructive: #de332a`, `--bow-destructive-hover: #c2271f`, `--bow-info: #005bb8`, `--bow-info-soft: #eaf2fc`, `--bow-glass-bg: rgba(255, 255, 255, 0.72)`, `--bow-glass-border: rgba(60, 60, 67, 0.14)`, `--bow-glass-highlight: rgba(255, 255, 255, 0.88)`, `--bow-surface-elevated: #f5f5f7`, `--bow-desk: #e8e8ed`).
  - Refine `warm-paper.css`: set `--bow-surface: #fffdf7` (crisp lifted card above `#f4efde` ground), `--bow-accent-text: #a52741`, add `--bow-glass-bg: rgba(251, 248, 236, 0.78)`, `--bow-glass-border: rgba(139, 126, 98, 0.22)`, `--bow-glass-highlight: rgba(255, 253, 247, 0.88)`, `--bow-surface-elevated: #fbf8ec`, remove heavy legacy gradient/KPI color patch bloat, keep clean dotted warm desk.
  - Update `index.css`: import only `./themes/apple-clarity.css` and `./themes/warm-paper.css`; add `--color-accent-text`, `--color-surface-elevated`, Apple system font stack (`--font-sans`, `--font-mono`), `.bow-glass`, `.bow-glass-pill`, `.bow-grouped-card`, `.bow-separator-inset`, subtle Apple `.elevation-paper` & `.elevation-float`, and `@media (prefers-reduced-transparency: reduce)` + `@media (prefers-contrast: more)`.
  - Delete `frontend/src/themes/midnight-ribbon.css` and `frontend/src/themes/ribbon-light.css`.

- [ ] **Step 4: Run test to verify GREEN**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/theme_system.test.tsx; npm run typecheck`
  - Expected: Theme manifest, migration, and WCAG ≥ 4.5:1 contrast tests PASS; `typecheck` 0 errors (any temporary `AppShell`/`SettingsPage` references to `"midnight-ribbon"` in `theme_system.test.tsx` updated to `"apple-clarity"`).

- [ ] **Step 5: Commit**
  - `git add frontend/src/themes frontend/src/index.css frontend/src/__tests__/theme_system.test.tsx`
  - `git commit -m "feat(ui): replace legacy themes with Apple Clarity and refined Warm Paper HIG tokens"`

---

### Task 2: Apple HIG Shared UI Primitives & `SegmentedControl`

**Files:**
- Create: `frontend/src/components/ui/segmented-control.tsx`
- Modify: `frontend/src/components/ui/button.tsx`
- Modify: `frontend/src/components/ui/badge.tsx`
- Modify: `frontend/src/components/ui/card.tsx`
- Modify: `frontend/src/components/ui/input.tsx`
- Modify: `frontend/src/components/ui/textarea.tsx`
- Modify: `frontend/src/components/ui/select.tsx`
- Modify: `frontend/src/components/ui/dialog.tsx`
- Modify: `frontend/src/components/ui/sheet.tsx`
- Modify: `frontend/src/components/ui/popover.tsx`
- Test: `frontend/src/__tests__/ui_primitives.test.tsx`

**Interfaces:**
- Consumes: Semantic Tailwind tokens & `.bow-glass` from Task 1 (`index.css`).
- Produces:
  - `SegmentedControl<T extends string>({ value, onValueChange, options, ariaLabel, size?, className?, disabled? })` in `frontend/src/components/ui/segmented-control.tsx` (each segment renders `role="radio"` inside `role="radiogroup"` or accessible `aria-pressed` buttons with ArrowLeft/ArrowRight keyboard support).
  - `Button` with Apple roles (`default`, `tinted`, `secondary`, `outline`, `ghost`, `destructive`, `link`, plus safe semantic aliases `accent`, `cyan`, `indigo`) and tactile active press state (`active:scale-[0.98] active:opacity-85`).
  - Liquid Glass `PopoverContent` & `SelectContent`; opaque `rounded-[18px]` `DialogContent` & `SheetContent` with Apple easing `cubic-bezier(0.32, 0.72, 0, 1)`.

- [ ] **Step 1: Write failing tests in `frontend/src/__tests__/ui_primitives.test.tsx`**
  - Verify `SegmentedControl` renders options, exposes `aria-pressed`, fires `onValueChange` on click, supports disabled state, and never applies glass blur to content options.
  - Verify `Button` renders all variants (`default`, `tinted`, `secondary`, `outline`, `ghost`, `destructive`, and legacy aliases `accent`, `cyan`, `indigo`) with `active:scale-[0.98]` press state and no legacy neon classes (`bow-cta-gradient`, `bow-rose-pill`).
  - Verify `PopoverContent` uses `.bow-glass` while `Card` / `DialogContent` remain opaque (`bg-surface`, no `bow-glass` / `backdrop-blur`).

- [ ] **Step 2: Run test to verify RED**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/ui_primitives.test.tsx`
  - Expected: FAIL (`segmented-control.tsx` not found).

- [ ] **Step 3: Implement `segmented-control.tsx` and upgrade the 9 UI primitive files**
  - Build `SegmentedControl` with `--bow-surface-muted` track (`rounded-[10px] p-0.5`), elevated `--bow-surface-active` selected thumb (`rounded-[8px] shadow-[0_1px_2px_rgba(0,0,0,0.08)]`), and crisp focus ring.
  - Update `button.tsx` to solid Apple prominent `bg-brand text-white hover:bg-brand-hover`, `tinted` (`bg-brand-soft text-accent-text hover:bg-brand-soft/80 border border-brand-border`), `secondary`, `outline`, `ghost`, `destructive`, tactile active transform, `rounded-[10px]`, and safe non-neon mapping for `accent`/`cyan`/`indigo`.
  - Refine `badge.tsx`, `card.tsx` (`rounded-[16px] bg-surface border border-border-hairline`), `input.tsx` / `textarea.tsx` (`rounded-[10px] bg-input-bg focus-visible:ring-2 focus-visible:ring-brand/45`), `select.tsx` / `popover.tsx` (`.bow-glass` floating menu), and `dialog.tsx` / `sheet.tsx` (opaque `bg-surface rounded-[18px]` with Apple transition curve).

- [ ] **Step 4: Run tests to verify GREEN**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/ui_primitives.test.tsx; npm run typecheck`
  - Expected: PASS, `typecheck` 0 errors.

- [ ] **Step 5: Commit**
  - `git add frontend/src/components/ui frontend/src/__tests__/ui_primitives.test.tsx`
  - `git commit -m "feat(ui): upgrade shared primitives to Apple HIG roles and add SegmentedControl"`

---

### Task 3: macOS Collapsible Liquid Glass Sidebar + Slim 3-Zone Top Toolbar (`AppShell` & `ThemeSwitcher`)

**Files:**
- Modify: `frontend/src/components/layout/AppShell.tsx`
- Modify: `frontend/src/components/layout/ThemeSwitcher.tsx`
- Test: `frontend/src/__tests__/theme_system.test.tsx`

**Interfaces:**
- Consumes: `SegmentedControl`, `Button`, `Sheet`, `Tooltip` from Task 2; `THEME_REGISTRY` & `useThemeStore` from Task 1.
- Produces:
  - `SIDEBAR_STORAGE_KEY = "bow-sidebar-collapsed"` exported from `AppShell.tsx`
  - `AppShell` layout:
    - Non-`/studio` desktop (`>= lg`): docked 232px `.bow-glass` `<aside aria-label="主导航侧边栏">` (grouped into 3 sections: `准备与构建`, `实战与决策`, `系统`; single `<BowRibbonIcon />` + `Bow简历工作台` anchor at top; zero bottom critical buttons), collapsible via toolbar `PanelLeft` button (`aria-label="切换导航侧边栏"`) persisting to `localStorage["bow-sidebar-collapsed"]`.
    - `/studio` desktop (`>= lg`): docked sidebar NOT mounted; clicking `aria-label="切换导航侧边栏"` opens an ephemeral `.bow-glass` floating overlay panel (`role="dialog"`, `aria-label="工作台导航"`, `z-40`) dismissible via backdrop click, `Escape`, or route change — never mutating `localStorage["bow-sidebar-collapsed"]`.
    - Top 52px `.bow-glass` toolbar: Leading (`PanelLeft` toggle + dynamic current view title `事实账本`/`JD 匹配`/`简历工作室`/`面试追问`/`投递与 Offer`/`设置` + subtle env status indicator Tooltip); Trailing (workspace mode `SegmentedControl`, restrained `outline` `重置演示` button when `mode === "demo"`, and compact 2-theme `ThemeSwitcher`).

- [ ] **Step 1: Write failing tests in `frontend/src/__tests__/theme_system.test.tsx`**
  - Test docked sidebar renders on `/ledger` with 3 groups (`准备与构建`, `实战与决策`, `系统`), toolbar displays current route title `"事实账本"` (not app name in toolbar title), and toggling `切换导航侧边栏` persists `"true"`/`"false"` in `localStorage["bow-sidebar-collapsed"]`.
  - Test navigating to `/studio` does NOT render the docked sidebar; clicking `切换导航侧边栏` opens the floating navigation overlay (`role="dialog"`, `name="工作台导航"`), pressing `Escape` closes it, and `localStorage["bow-sidebar-collapsed"]` remains untouched.
  - Test `重置演示` in demo mode uses restrained non-prominent styling (not `bg-brand` prominent fill) and `ThemeSwitcher` switches cleanly between `Apple 清透` and `护眼简约`.

- [ ] **Step 2: Run test to verify RED**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/theme_system.test.tsx`
  - Expected: FAIL (`切换导航侧边栏` button and grouped sidebar not yet implemented).

- [ ] **Step 3: Refactor `AppShell.tsx` and polish `ThemeSwitcher.tsx`**
  - Implement dual-track sidebar state (`dockedCollapsed` persisted to `localStorage["bow-sidebar-collapsed"]` + ephemeral `studioOverlayOpen` with `Escape` key handler & `location.pathname` reset effect) + narrow-screen `<Sheet>` drawer.
  - Implement 52px `.bow-glass` topbar with dynamic route title, env dot tooltip, `SegmentedControl` for `真实数据` / `演示沙盒`, `outline` `重置演示`, and updated `ThemeSwitcher`.
  - Polish `ThemeSwitcher.tsx` popover/list using `.bow-glass` popover surface, clean 2-theme swatch cards, full keyboard navigation (`ArrowUp`/`ArrowDown`/`Home`/`End`).

- [ ] **Step 4: Run tests to verify GREEN**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/theme_system.test.tsx; npm run typecheck`
  - Expected: PASS, `typecheck` 0 errors.

- [ ] **Step 5: Commit**
  - `git add frontend/src/components/layout/AppShell.tsx frontend/src/components/layout/ThemeSwitcher.tsx frontend/src/__tests__/theme_system.test.tsx`
  - `git commit -m "feat(ui): refactor AppShell to macOS collapsible Liquid Glass sidebar and 3-zone toolbar"`

---

### Task 4: Refactor `SettingsPage.tsx` (macOS Grouped Settings) & `LedgerPage.tsx` (Apple Grouped List)

**Files:**
- Modify: `frontend/src/pages/SettingsPage.tsx`
- Modify: `frontend/src/pages/LedgerPage.tsx`
- Test: `frontend/src/__tests__/ai_polish.test.tsx`, `frontend/src/__tests__/ledger.test.tsx`, `frontend/src/__tests__/theme_system.test.tsx`

**Interfaces:**
- Consumes: Apple `Button`, `Badge`, `Input`, `Select`, `SegmentedControl`, `.bow-grouped-card`, `.bow-separator-inset` from Tasks 1–2.
- Produces:
  - `SettingsPage` structured as centered macOS Grouped Settings (`max-w-[780px]`, uppercase muted section headers above crisp opaque `rounded-[16px]` grouped rows: `外观与界面主题` 2-theme visual cards, `大模型 API 接入`, `本地导出环境检测`, `数据与工作区偏好`), zero repeated `<BowRibbonIcon />`.
  - `LedgerPage` structured with clean page header (1 prominent `新建 Claim` CTA + secondary `导入`/`导出`/`校验`), calm 4-tile grouped summary strip, integrated search + status `SegmentedControl` bar, Apple grouped Claim list rows with `0.5px` inset separators and clear status/tag hierarchy, and refined right-side detail/editor Sheet.

- [ ] **Step 1: Add targeted regression tests for `SettingsPage` and `LedgerPage` HIG invariants**
  - In `frontend/src/__tests__/theme_system.test.tsx`, add assertions that `SettingsPage.tsx` and `LedgerPage.tsx` do not import/render `BowRibbonIcon`, and that `SettingsPage` renders exactly the 2 registered theme cards (`Apple 清透`, `护眼简约`) and switches cleanly.

- [ ] **Step 2: Run tests to verify RED**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/theme_system.test.tsx src/__tests__/ai_polish.test.tsx src/__tests__/ledger.test.tsx`
  - Expected: FAIL on new `BowRibbonIcon` removal check.

- [ ] **Step 3: Refactor `SettingsPage.tsx` and `LedgerPage.tsx`**
  - Rebuild `SettingsPage.tsx` layout as macOS Grouped Settings List while preserving every control, preset dropdown, model list fetch, test connection, `.env` save, `strict_evidence` switch, default template selector, browser path input, and 4-item environment diagnostic list.
  - Rebuild `LedgerPage.tsx` layout replacing heavy colored KPI blocks and repeated logo with calm grouped summary tiles, Apple segmented status filter, grouped list rows with inset dividers, and clean Sheet/Dialog forms while preserving 100% of CRUD, radar jump, schema validation, and JSON import/export.

- [ ] **Step 4: Run tests to verify GREEN**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/theme_system.test.tsx src/__tests__/ai_polish.test.tsx src/__tests__/ledger.test.tsx; npm run typecheck`
  - Expected: All tests PASS, `typecheck` 0 errors.

- [ ] **Step 5: Commit**
  - `git add frontend/src/pages/SettingsPage.tsx frontend/src/pages/LedgerPage.tsx frontend/src/__tests__/theme_system.test.tsx`
  - `git commit -m "feat(ui): refactor SettingsPage and LedgerPage to Apple HIG grouped layouts"`

---

### Task 5: Refactor `StudioPage.tsx` & Studio Subcomponents (macOS Document Bar & Liquid Glass Floating QA Capsule)

**Files:**
- Modify: `frontend/src/pages/StudioPage.tsx`
- Modify: `frontend/src/components/studio/CanvasPreview.tsx`
- Modify: `frontend/src/components/studio/ResumeEditorPanel.tsx`
- Modify: `frontend/src/components/studio/CommentSidebar.tsx`
- Modify: `frontend/src/components/studio/FloatingNodeToolbar.tsx`
- Modify: `frontend/src/components/studio/ExportDialog.tsx`
- Modify: `frontend/src/components/studio/AiPolishDialog.tsx`
- Modify: `frontend/src/components/studio/TemplatePickerModal.tsx`
- Modify: `frontend/src/components/studio/SnapshotDrawer.tsx`
- Modify: `frontend/src/components/studio/ImportHtmlDialog.tsx`
- Test: `frontend/src/__tests__/studio.test.tsx`

**Interfaces:**
- Consumes: Apple `Button`, `SegmentedControl`, `.bow-glass-pill`, `.bow-grouped-card` from Tasks 1–2; `/studio` floating overlay sidebar from Task 3.
- Produces:
  - Slim macOS document subbar in `StudioPage.tsx` (single prominent `导出` CTA on trailing edge; restrained secondary controls for resume switch, manage menu, template picker, history snapshots, gate status pill).
  - Clean neutral drafting desk (`bg-desk`) cradling pure white A4 sheet + **Liquid Glass floating bottom QA & Zoom capsule (`.bow-glass-pill`)** in `CanvasPreview.tsx`.
  - Apple `SegmentedControl` section tabs in `ResumeEditorPanel.tsx`, cleaner grouped comment/gate inspector cards in `CommentSidebar.tsx`, `.bow-glass` `FloatingNodeToolbar`, and crisp opaque Apple modals/drawers (`ExportDialog`, `AiPolishDialog`, `TemplatePickerModal`, `SnapshotDrawer`, `ImportHtmlDialog`) with zero `BowRibbonIcon` duplication or legacy neon classes.

- [ ] **Step 1: Add Studio HIG assertions to `frontend/src/__tests__/studio.test.tsx`**
  - Verify `CanvasPreview.tsx` uses `.bow-glass-pill` on the floating bottom QA/zoom capsule and does NOT import `BowRibbonIcon`; verify `StudioPage.tsx` and studio subcomponents contain zero legacy neon classes (`bow-cta-gradient`, `bow-rose-pill`, `bow-cyan-btn`, `bow-indigo-btn`).

- [ ] **Step 2: Run test to verify RED**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/studio.test.tsx`
  - Expected: FAIL on new Studio HIG assertions.

- [ ] **Step 3: Refactor `StudioPage.tsx` and the 9 Studio subcomponents**
  - Update `StudioPage.tsx` document subbar (remove noisy multi-color buttons, keep `导出` as the sole prominent primary action, keep undo/redo/snapshot/template/manage/gate indicators crisp and balanced).
  - Update `CanvasPreview.tsx`: remove unused `BowRibbonIcon` ornament, apply `.bow-glass-pill` to the bottom floating QA + zoom capsule, and use crisp segmented zoom buttons.
  - Update `ResumeEditorPanel.tsx`, `CommentSidebar.tsx`, `FloatingNodeToolbar.tsx`, and the 5 studio dialogs/drawers to Apple HIG spacing, grouped section cards, restrained semantic badges, and single prominent confirmation buttons while preserving every single handler and test selector.

- [ ] **Step 4: Run tests to verify GREEN**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/studio.test.tsx; npm run typecheck`
  - Expected: All 14+ tests in `studio.test.tsx` PASS, `typecheck` 0 errors.

- [ ] **Step 5: Commit**
  - `git add frontend/src/pages/StudioPage.tsx frontend/src/components/studio frontend/src/__tests__/studio.test.tsx`
  - `git commit -m "feat(ui): refactor StudioPage and studio subcomponents to Apple HIG document workspace"`

---

### Task 6: Refactor `MatchesPage.tsx`, `InterviewPage.tsx`, & `TrackerPage.tsx`

**Files:**
- Modify: `frontend/src/pages/MatchesPage.tsx`
- Modify: `frontend/src/pages/InterviewPage.tsx`
- Modify: `frontend/src/pages/TrackerPage.tsx`
- Test: `frontend/src/__tests__/matches.test.tsx`, `frontend/src/__tests__/interview.test.tsx`, `frontend/src/__tests__/tracker.test.tsx`

**Interfaces:**
- Consumes: Apple `Button`, `Badge`, `SegmentedControl`, `.bow-grouped-card`, `.bow-separator-inset` from Tasks 1–2.
- Produces:
  - `MatchesPage.tsx`: clean macOS master-detail split (280px grouped JD list + crisp detail pane), single prominent CTA per state (`AI 拆解匹配` / `一键派生简历`), airy 5-state Requirement-Evidence table, zero repeated page logo.
  - `InterviewPage.tsx`: clean 3-zone macOS workspace (compact session list + Messages-style calm Q&A bubbles + `SegmentedControl` for `追问实况` / `复盘报告` + grouped Claim verification cards with one-click push-to-canvas), zero repeated page logo.
  - `TrackerPage.tsx`: clean header with `SegmentedControl` (`投递进度` / `Offer 决策对比`) + single prominent `新增投递 / Offer` CTA, calm 8-tile funnel strip, grouped application rows, crisp read-only frozen snapshot preview modal, and aligned Offer weighted decision cards/table, zero repeated page logo.

- [ ] **Step 1: Add page-level HIG hygiene assertions across `matches.test.tsx`, `interview.test.tsx`, and `tracker.test.tsx`**
  - Assert none of `MatchesPage.tsx`, `InterviewPage.tsx`, or `TrackerPage.tsx` render `BowRibbonIcon`, use `bow-cta-gradient`/`bow-rose-pill`, or apply `bow-glass` / `backdrop-blur` to content cards.

- [ ] **Step 2: Run tests to verify RED**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/matches.test.tsx src/__tests__/interview.test.tsx src/__tests__/tracker.test.tsx`
  - Expected: FAIL (`BowRibbonIcon` still imported in those 3 pages).

- [ ] **Step 3: Refactor `MatchesPage.tsx`, `InterviewPage.tsx`, and `TrackerPage.tsx`**
  - Apply Apple HIG typography, grouped cards, inset dividers, `SegmentedControl` tabs, and 1–2 prominent button discipline across all 3 pages while keeping 100% of existing interactive controls, SSE streaming flows, snapshot preview/PDF export, Offer comparator, and test selectors intact.

- [ ] **Step 4: Run tests to verify GREEN**
  - Run: `Set-Location e:\ideas\Resume_Workbench\frontend; npx vitest run src/__tests__/matches.test.tsx src/__tests__/interview.test.tsx src/__tests__/tracker.test.tsx; npm run typecheck`
  - Expected: All tests PASS, `typecheck` 0 errors.

- [ ] **Step 5: Commit**
  - `git add frontend/src/pages/MatchesPage.tsx frontend/src/pages/InterviewPage.tsx frontend/src/pages/TrackerPage.tsx frontend/src/__tests__/matches.test.tsx frontend/src/__tests__/interview.test.tsx frontend/src/__tests__/tracker.test.tsx`
  - `git commit -m "feat(ui): refactor Matches, Interview, and Tracker pages to Apple HIG standards"`

---

### Task 7: Full-App HIG Hygiene Audit, Production Build, 24-Screenshot Real-Browser QA & Progress Docs

**Files:**
- Modify: `frontend/src/__tests__/theme_system.test.tsx` (add whole-app static audit for all 6 pages + zero legacy theme references)
- Modify: `docs/PROJECT-PROGRESS.md`
- Scratch QA script: `<appDataDir>/brain/<conversation-id>/scratch/apple_ui_qa/capture_all_pages.mjs`

**Interfaces:**
- Consumes: All refactored pages, themes, and components from Tasks 1–6; existing backend FastAPI server.
- Produces: Fresh production `frontend/dist`, verified full Vitest + Pytest runs, and 24 visually inspected headless Chromium screenshots (`6 pages × 2 themes × 2 viewports: 1440×900 & 1024×768`) with `console.error === 0` and zero horizontal overflow.

- [ ] **Step 1: Expand whole-app hygiene audit in `frontend/src/__tests__/theme_system.test.tsx`**
  - Assert zero occurrences of `midnight-ribbon`, `ribbon-light`, `bow-cta-gradient`, `bow-rose-pill`, `bow-cyan-btn`, `bow-indigo-btn`, and `BowRibbonIcon` across all 6 `frontend/src/pages/*.tsx` files.
  - Assert zero `backdrop-blur` or `bow-glass` usage inside `frontend/src/pages/*.tsx` content cards (glass strictly confined to `AppShell.tsx`, `ThemeSwitcher.tsx`, `CanvasPreview.tsx` floating pill, `FloatingNodeToolbar.tsx`, `popover.tsx`, `select.tsx`).

- [ ] **Step 2: Run full frontend & backend verification suites + production build**
  - Run frontend: `Set-Location e:\ideas\Resume_Workbench\frontend; npm run typecheck; if ($LASTEXITCODE -eq 0) { npm test }; if ($LASTEXITCODE -eq 0) { npm run build }`
  - Run backend: `Set-Location e:\ideas\Resume_Workbench\backend; .\.venv\Scripts\python.exe -m pytest -q`
  - Expected: Frontend `tsc` 0 errors, all 8 Vitest files PASS, `vite build` succeeds; Backend `128 passed, 6 skipped, 0 failed`.

- [ ] **Step 3: Run 24-screenshot real-browser CDP QA across `apple-clarity` & `warm-paper` at `1440×900` and `1024×768`**
  - Write scratch CDP script booting `uvicorn` on ephemeral port `18769`, switching to `demo` + `reset-demo`, visiting `/ledger`, `/matches`, `/studio`, `/interview`, `/tracker`, `/settings` in both themes at both `1440×900` and `1024×768`, also verifying `/studio` floating overlay open/close and zero horizontal overflow (`docOverflowX === false`) and `consoleErrors.length === 0`.
  - Visually inspect captured screenshots via `read_file`, fix any visual polish defects found, re-run affected tests & rebuild `frontend/dist`.

- [ ] **Step 4: Update `docs/PROJECT-PROGRESS.md` & Commit**
  - Update progress baseline in `docs/PROJECT-PROGRESS.md` to document the Apple HIG UI refactor and 2-theme system (`Apple 清透` + `护眼简约`).
  - Commit final verification/docs updates on `feat/apple-hig-ui-refactor`.
