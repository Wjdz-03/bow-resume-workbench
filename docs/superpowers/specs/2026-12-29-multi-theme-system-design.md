# Bow简历工作台 · 可扩展多主题体系与「护眼简约」主题设计规格

- **日期**：2026-12-29
- **范围**：前端多主题注册架构、现有硬编码样式语义化收敛、顶部可扩展主题切换菜单、新增主题 2「护眼简约（淡黄纸感）」
- **参考资产**：
  - 主题 1（星夜丝带）参考：`ui/1.jpeg`、`ui/2.jpeg`、`ui/3.jpeg`
  - 主题 2（护眼简约）参考：`ui/主题2.jpeg` + 用户指定「护眼淡黄色背景、主打护眼简约」

---

## 1. 意图与背景（Why）

目前「Bow简历工作台」前端仅具备单一视觉风格（Bow Midnight-Ribbon 星夜丝带）的明暗二元切换（`data-theme="dark" | "light"`），且多个页面（尤其是 `LedgerPage`、`SettingsPage`、`ResumeEditorPanel`、`CanvasPreview`、`CommentSidebar`）中存在约 50 处直接写死在 TSX 里的深色渐变或十六进制色值。

用户希望：
1. 将当前这套 UI 保留为独立的第一套主题；
2. 基于 `ui/主题2.jpeg` 结合「护眼淡黄色背景、主打护眼简约」打造第二套截然不同气质的主题；
3. 将主题切换入口升级为**可扩展的多主题切换菜单**，方便未来继续叠加第 3、第 4 套主题而无需改动业务页面。

---

## 2. 目标、非目标与反目标

### 目标（Goals）
- 建立声明式**主题注册表 + 独立 CSS 主题包**机制，未来新增主题只需添加 1 个主题 CSS 文件并在注册表登记 1 条元数据，无需修改业务组件。
- 收敛全部页面的硬编码颜色、深色渐变与固定阴影为语义化 CSS Token / 表面类，保证**全部 4 个主页面（事实账本、JD 匹配、简历工作室、设置）及全部弹窗/抽屉**在任意主题下风格统一、无视觉割裂。
- 完整落地主题 2「**护眼简约（`warm-paper`）**」：低蓝光护眼淡黄纸感基底 + 纯白 A4 预览纸 + 浅暖点阵画布 + 极细暖灰边框 + 柔粉激活导航胶囊 + 克制纯色玫红主按钮 + 柔和低饱和批注/状态色块，所有文本与按钮满足 WCAG AA 对比度（≥ 4.5:1）。
- 右上角提供带色彩预览色块的多主题切换菜单（同步覆盖移动端导航抽屉），支持持久化与刷新无闪屏（Zero FOUC），平滑兼容历史 `localStorage` 值（`"dark"` / `"light"`）。

### 非目标（Non-Goals）
- **不改变页面布局骨架**：不引入顶栏 vs 左侧栏等多套布局结构分叉，4 个页面的信息架构、三栏比例与全部功能入口保持 100% 一致。
- **不改变 A4 简历导出内容与 ASu 模板渲染**：`CanvasPreview` 内的 iframe 简历纸始终为物理纯白纸张（`#ffffff`）与模板原始排版样式，不修改只读的 `~/.agents/assets/`。
- **不引入后端存储或用户自定义调色盘编辑器**：主题选择仅本地 `localStorage` 持久化；首期只提供内置主题包，不做运行时颜色拾取器。

### 反目标（Anti-Goals — 即使功能可用也视为失败）
- 切到「护眼简约」后，`事实账本` KPI 卡片、`设置` 品牌卡片、`编辑面板` Tab 或 `批注卡片` 中残留暗夜模式的深蓝/深紫/荧光霓虹补丁。
- 护眼淡黄底色过灰（沦为普通白底）或过黄刺眼，或与纯白 A4 简历纸之间缺少清晰边界对比。
- 刷新页面时先闪一下暗夜深蓝底再跳回护眼淡黄（FOUC）。
- 切回「星夜丝带 · 暗夜」后，原有视觉质感出现退化或样式丢失。

---

## 3. 约束条件（Constraints）

- **技术栈约束**：沿用现有 React 19 + TypeScript + Tailwind CSS v4 (`@theme inline`) + Radix UI (`Popover` / `Sheet`) + Zustand，**不新增第三方 UI 或 CSS-in-JS 依赖**。
- **持久化兼容约束**：沿用 `localStorage` key `bow-workbench-theme`。必须兼容旧值映射：
  - `"dark"` → `"midnight-ribbon"`
  - `"light"` → `"ribbon-light"`
  - 未知/缺失值 → 默认 `"midnight-ribbon"`
- **无障碍与对比度约束**：`warm-paper` 中全部正文、次级文字、按钮文字与状态徽章对比度 ≥ 4.5:1（WCAG AA）。
- **只读资源约束**：不得改动 `~/.agents/` 下任何 ASu 技能或模板文件。

---

## 4. 方案比选（Approaches）

| 方案 | 核心做法 | 权衡 | 结论 |
| --- | --- | --- | --- |
| **方案 A：独立主题注册表 + 语义化 CSS 主题包** | 建立 `frontend/src/themes/registry.ts` 与各主题独立 CSS 文件；将 TSX 中 ~50 处硬编码色值收敛为语义 Token/类；顶部升级为可扩展多主题 Popover 菜单 + `index.html` 防闪屏脚本。 | 前期需系统清理各组件硬编码色值；清理后全站 4 页 100% 干净换肤、零运行时开销，后续每加一套主题仅需 1 个 CSS + 1 条注册项。 | **已选定（用户确认）** |
| **方案 B：方案 A + 可切换外壳布局变体** | 在 CSS 主题包外再由 `AppShell` 根据主题动态切换导航结构（顶栏/侧边栏）与组件密度。 | 未来布局自由度更高，但主题 1 与主题 2（`ui/主题2.jpeg`）骨架完全一致，当前引入布局分叉会显著增加响应式与测试维护成本，属于过早抽象。 | 否决 |
| **方案 C：仅在 `index.css` 追加 `[data-theme]` 覆写块** | 不改 TSX，只靠 CSS 变量覆盖新主题。 | 上线快，但压不住 `LedgerPage` / `SettingsPage` / `ResumeEditorPanel` / `CanvasPreview` 里写死的 arbitrary hex 与暗色渐变类，会导致护眼模式残存暗色补丁，且扩展性差。 | 否决 |

---

## 5. 系统设计与规格（What Gets Built）

### 5.1 主题注册架构与目录组织

新增 `frontend/src/themes/` 目录：

```text
frontend/src/themes/
├── manifest.ts          # 纯数据主题清单、ThemeId 联合类型、默认主题与旧值迁移映射（零 DOM 依赖，供前端与 Vite 构建共用）
├── registry.ts          # 运行时辅助函数（读取/解析/应用 data-theme 与 colorScheme）
├── midnight-ribbon.css  # 主题 1：星夜丝带（暗夜，默认）
├── warm-paper.css       # 主题 2：护眼简约（淡黄纸感）
└── ribbon-light.css     # 主题 3：星夜丝带（浅色，兼容原有浅色模式）
```

新增 `frontend/src/stores/useThemeStore.ts`（Zustand store）：
- 状态：`themeId: ThemeId`、`setTheme(id: ThemeId): void`
- 初始化时调用 `resolveInitialThemeId()`：读取 `localStorage.getItem("bow-workbench-theme")`，若为旧值 `"dark"` / `"light"` 自动映射并回写新 ID，确保单一真源。
- 每次 `setTheme` 同步执行：
  1. 更新 `<html data-theme={themeId} data-color-scheme={meta.colorScheme}>` 与 `document.documentElement.style.colorScheme = meta.colorScheme`；
  2. 写入 `localStorage`（`try/catch` 兜底）；
  3. 更新 Zustand 状态，确保 `AppShell` 顶栏菜单、移动端抽屉及 `SettingsPage` 外观区块实时同步。

`ThemeDefinition` 类型契约（`registry.ts`）：

```ts
export type ThemeId = "midnight-ribbon" | "warm-paper" | "ribbon-light";

export interface ThemeDefinition {
  id: ThemeId;
  name: string;           // 菜单主标题，如 "护眼简约"
  shortName: string;      // 顶栏触发按钮短标签，如 "护眼简约"
  description: string;    // 一句话风格说明
  colorScheme: "dark" | "light";
  /** 3~4 色预览色块：[背景底色, 面板色, 主强调色, 辅助点缀色] */
  swatches: [string, string, string, string];
  badge?: string;         // 可选标签，如 "默认" / "护眼"
}
```

首期内置 3 套主题（按菜单展示顺序）：
1. **`midnight-ribbon` · 星夜丝带（暗夜）**（`badge: "默认"`，`colorScheme: "dark"`）
   - 说明：深邃午夜蓝底、霓虹丝带高光与蓝图画布
   - 色块：`["#111629", "#1b253a", "#a855f7", "#f472b6"]`
2. **`warm-paper` · 护眼简约**（`badge: "护眼"`，`colorScheme: "light"`）
   - 说明：低蓝光淡黄纸感背景、极细描边与浅暖点阵画布
   - 色块：`["#f4efde", "#fbf8ec", "#be3450", "#166534"]`
3. **`ribbon-light` · 星夜丝带（浅色）**（`colorScheme: "light"`）
   - 说明：明亮浅紫灰底与丝带渐变高亮
   - 色块：`["#f3f1fa", "#ffffff", "#7c3aed", "#db2777"]`

### 5.2 防刷新闪屏（Anti-FOUC）

> **[工程决策]** 通过 `vite.config.ts` 的 `transformIndexHtml` 插件在开发与构建阶段从纯数据模块 `frontend/src/themes/manifest.ts` 自动生成并注入 `<head>` 同步内联脚本，保证 `index.html` 白名单、`colorScheme` 映射与主题清单始终单一真源，无需手工同步 `index.html`。

注入脚本在 CSS 渲染和 React 挂载之前即完成 `data-theme` 与 `colorScheme` 写入：
- 读取 `localStorage.getItem("bow-workbench-theme")`；
- 应用由 `manifest.ts` 导出的旧值映射（`"dark"` → `"midnight-ribbon"`，`"light"` → `"ribbon-light"`）及当前白名单校验，缺省回退 `"midnight-ribbon"`；
- 立即写入 `document.documentElement.dataset.theme`、`document.documentElement.dataset.colorScheme` 与 `document.documentElement.style.colorScheme`。

### 5.3 主题 2「护眼简约（`warm-paper`）」视觉 Token 规格

基于 `ui/主题2.jpeg` 的结构气质与用户指定的「护眼淡黄色背景」，全部色对已通过 WCAG AA 对比度校验：

#### 核心表面与文字 Token
| Token | 色值 | 角色与依据 |
| --- | --- | --- |
| `--bow-ground` | `#f4efde` | 护眼淡黄主舞台背景（低蓝光羊皮纸暖调） |
| `--bow-topbar` | `#fbf8ec` | 顶栏柔和米黄底 |
| `--bow-subbar` | `#fdfaf1` | 工作室二级工具栏底 |
| `--bow-surface` | `#fbf8ec` | 主卡片、左右侧面板底 |
| `--bow-surface-raised` | `#fffdf7` | 浮起控件、次按钮底（微亮于面板） |
| `--bow-input-bg` | `#fffdf7` | **[工程决策]** 独立表单输入底色 Token（暗夜主题默认回退 `var(--bow-surface-muted)` 保持 `#141c2e` 凹陷感不退化；`warm-paper` 为 `#fffdf7`，`ribbon-light` 为 `#ffffff`） |
| `--bow-surface-muted` | `#eee8d3` | 凹陷槽位（分段器底、次级背景） |
| `--bow-surface-active` | `#e6dec4` | 选中态 / 悬停态底 |
| `--bow-desk` | `#efe9d4` | A4 预览区护眼淡黄桌垫，与纯白 `#ffffff` 纸面形成清晰对比 |
| `--bow-border-hairline` | `#e4dcc6` | 1px 暖灰极细分割线 |
| `--bow-border-rule` | `#ece5d2` | 列表行内柔分割线 |
| `--bow-border-control` | `#d7ceb5` | 输入框与按钮描边 |
| `--bow-border-strong` | `#bfb496` | 强交互描边 / 聚焦外环基准 |
| `--bow-ink` | `#2b2822` | 深暖炭墨主文字（对 `#fbf8ec` 对比度 **13.81:1 AAA**） |
| `--bow-ink-secondary` | `#4d483e` | 二级正文（**8.54:1 AAA**） |
| `--bow-ink-muted` | `#6b6557` | 辅助说明文字（**5.45:1 AA**） |
| `--bow-ink-faint` | `#6e6758` | **[工程决策]** 弱标签/输入框占位符（对 `#fffdf7` **5.51:1 AA**、对 `#fbf8ec` **5.27:1 AA**、对 `#eee8d3` **4.57:1 AA**） |

#### 品牌与语义状态 Token
| Token | 色值 | 对比度与角色 |
| --- | --- | --- |
| `--bow-brand` / `--bow-brand-hover` | `#be3450` / `#a52942` | **[工程决策]** 克制纯色玫红主强调（白字在其上 **5.53:1 AA**；对面板 **5.20:1 AA**；对柔粉底 `#fce9ee` **4.75:1 AA**，兼顾按钮、`Badge variant="brand"` 与导航激活态全部过 AA） |
| `--bow-brand-soft` / `--bow-brand-border` | `#fce9ee` / `#efc2cf` | 柔粉胶囊底与描边（匹配 `ui/主题2.jpeg` 导航激活态） |
| `--bow-primary` / `--bow-primary-hover` | `#6d4ba8` / `#5a3b8f` | 沉稳紫灰辅助强调（**6.13:1 AA**） |
| `--bow-positive` / `-soft` / `-border` | `#166534` / `#eaf6ed` / `#b6dfc2` | 柔薄荷绿「环境就绪」与已确认态（**6.42:1 AA**） |
| `--bow-warning` / `-soft` / `-border` | `#9a520c` / `#fdf3df` / `#eed29d` | 暖杏黄「告警意见」卡片（**5.32:1 AA**） |
| `--bow-negative` / `-soft` / `-border` | `#b4233f` / `#fcedef` / `#f2bcc5` | 浅玫粉「门禁阻断」卡片（**5.69:1 AA**） |
| `--bow-info` / `-soft` / `-border` | `#245896` / `#eef4fb` / `#c3d8f0` | 清淡雾蓝「人工意见」卡片（**6.52:1 AA**） |

#### 主题 2 专属视觉特征（与主题 1 形成鲜明差异）
1. **顶栏分割线（`.bow-ribbon-line`）**：高度 `1px` 纯暖灰线 `#e4dcc6`（替代主题 1 的 `2px` 霓虹渐变丝带）。
2. **主舞台背景（`.bow-stage-bg`）**：纯护眼淡黄 `#f4efde`，**去掉径向紫/粉发光光斑**。
3. **顶部导航激活态（`.bow-nav-active`）**：采用参考图风格——浅柔粉背景 `#fce9ee` + `1px solid #efc2cf` 细描边 + 玫红文字与图标 `#be3450`（**4.75:1 AA**），无荧光投影。
4. **按钮材质**：
   - 主按钮（`.bow-cta-gradient` / `.bow-rose-pill`）：克制纯色玫红 `#be3450`（hover `#a52942`，白字对比度 **5.53:1 AA**），微弱暖阴影，无紫粉强渐变发光；
   - 辅助功能按钮（`.bow-cyan-btn` / `.bow-indigo-btn`）：改为清透淡黄白底 + 语义细描边/柔色底的简约风格（或低饱和实色），避免在护眼纸感页面里出现突兀的霓虹蓝紫渐变块。
5. **A4 画布桌垫（`.bow-blueprint-desk`）**：
   - 背景 `#efe9d4` + 细腻点阵纹理（`radial-gradient(circle, rgba(139, 126, 98, 0.24) 1px, transparent 1px)`，`18px × 18px`），外框用 `--bow-border-hairline`（不再是暗青蓝 `#2a4f5e`）；
   - 隐藏桌面角落漂浮的两个装饰性蝴蝶结图标（`.bow-desk-ornament { display: none; }`），保持参考图般的纯净制图台；
   - A4 物理纸张阴影改为轻柔暖灰投影 `0 8px 24px -6px rgba(68, 56, 36, 0.14), 0 0 0 1px rgba(154, 141, 112, 0.22)`。
6. **浮层与控件**：
   - `Tooltip` 改用语义 Token（`warm-paper` 下用深暖炭底 `#2b2822` 配浅米白字 `#fbf8ec`，避免生硬冷黑 `#11182c`）；
   - `Dialog` / `Sheet` 遮罩层在浅色系主题下更轻盈（`rgba(43, 40, 34, 0.34)` 替代重暗遮罩 `#080c19/70`）。

### 5.4 组件样式语义化收敛清单（消除暗色补丁）

实施阶段必须把以下组件里的硬编码颜色与渐变替换为语义化 CSS Token 或主题表面类（同时保持 `midnight-ribbon` 外观不变）：

1. **`LedgerPage.tsx`**：
   - 4 张 KPI 统计卡（全部 / 已确认 / 待确认 / 已过期）改用主题类 `.bow-kpi-card` + 修饰类（`indigo` / `positive` / `warning` / `negative`）：`midnight-ribbon` 保留原有深色双色渐变质感，`warm-paper` 与 `ribbon-light` 呈现清透浅色微染卡片 + 高对比暖墨数字；
   - 顶部「校验账本」按钮、`card.sub` 灰蓝文字、复选框 `accent-[#ec4899]` 全部改为语义 Token（`accent-brand` / `text-ink-secondary` / `text-ink-muted`）。
2. **`SettingsPage.tsx`**：
   - 3 个主卡片外框（`#38bdf8/45`、`#f59e0b/40`、`#8b5cf6/45`）改为语义边框 Token（`border-info-border` / `border-warning-border` / `border-primary/40` 或 `.bow-section-card`）；
   - 品牌/关于卡内部深紫渐变块（`from-[#231f47] to-[#1a1f39]`、`text-[#b8c4de]`）改为主题类 `.bow-brand-callout`；
   - 图标与链接的 `#38bdf8` 改为 `text-info`（在护眼淡黄下为清晰深蓝 `#245896`，不会出现浅青在黄底看不清的问题）。
3. **`MatchesPage.tsx`**：
   - 2 处卡片硬编码边框（`#f59e0b/40`、`#8b5cf6/45`）改为语义 Token。
4. **`CanvasPreview.tsx`**：
   - 外层边框 `#2a4f5e`、空态虚线框 `#4c7e8f` 改为语义变量（`--bow-desk-border`）；
   - 两个角落装饰图标挂载 `.bow-desk-ornament` 类，允许极简主题隐藏。
5. **`CommentSidebar.tsx`**：
   - 「AI 改写」按钮（`from-[#6366f1] to-[#ec4899]`）改用主题类 `.bow-ai-action-btn`；
   - 「已解决」按钮（`bg-[#10b981]`）改用主题类 `.bow-resolve-btn`（在 `warm-paper` 下使用柔薄荷绿底+深绿字或克制实绿，匹配 `ui/主题2.jpeg` 的「标记解决」风格）。
6. **`ResumeEditorPanel.tsx`、`StudioPage.tsx`、`ExportDialog.tsx`、`AiPolishDialog.tsx`、`FloatingNodeToolbar.tsx`**：
   - 编辑面板 4 分组 Tab 激活态（写死的玫红渐变）改为 `.bow-editor-tab-active`；
   - `accent-[#ec4899]` 统一改为 `accent-brand`；
   - `text-[#38bdf8]` 图标与边框改为 `text-info` / `border-info-border`。
7. **基础 UI 组件**：
   - `input.tsx`、`textarea.tsx`、`select.tsx`：表单触发器与输入框背景从 `bg-surface-muted` 改为语义类 `bg-input-bg`（由 `--bow-input-bg` 驱动，`midnight-ribbon` 保持 `#141c2e` 不变，`warm-paper` 呈现干净浅暖白 `#fffdf7`）；
   - `button.tsx`：`destructive` 改用 `bg-negative` 变量；所有渐变变体通过 `.bow-cta-gradient` / `.bow-rose-pill` / `.bow-cyan-btn` / `.bow-indigo-btn` 随主题切换；
   - `dialog.tsx`、`sheet.tsx`：遮罩改用 `--bow-overlay` 变量；
   - `tooltip.tsx`：改用 `--bow-tooltip-bg` / `--bow-tooltip-ink`；
   - `switch.tsx`：选中态改用 `data-[state=checked]:bg-positive`（或 `--bow-switch-checked`）；
   - `AppShell.tsx`：Tooltip 内硬编码的 `text-white` / `text-[#cbd5e1]` 改用 `--bow-tooltip-ink` / `--bow-tooltip-muted`；顶栏 `bg-topbar/95` 与导航激活态（`.bow-nav-active` 不再强制附加 `text-white`，文字颜色完全交由 `.bow-nav-active` 自身控制，以便 `warm-paper` 使用浅粉底 + 玫红字！）。

### 5.5 可扩展多主题切换菜单 UI

#### 顶栏入口（`AppShell.tsx`）
- 替换现有右上角「日/月」二元分段按钮，改为一个 `ThemeSwitcher` 组件（基于现有 Radix `Popover`）：
  - **触发按钮**：显示当前主题的迷你双色/三色色点 + 当前主题短名（桌面端显示如 `护眼简约`，窄屏可仅显示调色板/色点图标 + 下拉箭头），`aria-label="切换界面主题"`；
  - **下拉菜单面板（PopoverContent，`w-[272px]`）**：
    - 顶部标题「界面主题」+ 副标题「即时切换，自动记住偏好」；
    - 遍历 `THEME_REGISTRY` 渲染每个主题选项卡片：左侧 3 色组合色块预览 + 中间主题名称、可选徽章与一句话描述 + 右侧当前激活勾选标记（`Check`）；
    - 支持键盘上下选择/回车/ESC 关闭；点击即刻生效并关闭菜单。
- **移动端抽屉（Sheet）**：底部「界面主题」区块同样遍历 `THEME_REGISTRY` 渲染紧凑主题按钮列表（附带色点预览与激活态），不再是两态切换按钮。
- **设置页（`SettingsPage.tsx`）外观区块**：在「关于」或工作区设置旁提供同源的主题卡片切换入口（复用 `THEME_REGISTRY` + `useThemeStore`），让用户在设置页也能直观预览和切换主题。

### 5.6 未来新增主题的扩展契约

后续要增加「主题 4（例如：极简墨黑 / 森林护眼 / 瑞士网格）」时，只需 2 步：
1. 新建 `frontend/src/themes/<theme-id>.css`，定义 `:root[data-theme="<theme-id>"]` 下的语义变量与覆盖类，并在 `index.css` 中 `@import`；
2. 在 `frontend/src/themes/manifest.ts` 的 `THEME_REGISTRY` 数组中追加一条 `ThemeDefinition` 对象并扩展 `ThemeId` 联合类型；
顶栏菜单、移动端抽屉、设置页外观卡片与 `vite.config.ts` 自动注入到 `index.html` 的防闪屏脚本即同步支持。

---

## 6. 留给实施者的决定（Left to the Builder）

以下细节无需反复确认，由实施计划与编码阶段合理定夺：
- `TemplatePickerModal.tsx` 内微型 A4 布局示意图的纯色小装饰条是否微调（示意的是简历排版而非应用皮肤，可保留清晰中性色）。
- `ThemeSwitcher` 按钮的精确内边距、色块几何形态（叠层圆点或三色胶囊）及过渡动画时长（需遵守 `prefers-reduced-motion`）。
- 单元测试的具体断言组织方式（至少覆盖：`registry` 完整性、旧 `localStorage` 值 `"dark"`/`"light"` 迁移、顶栏菜单切换写入 `data-theme` 与 `localStorage`）。

---

## 7. 验收标准（Verification）

1. **自动化测试**：前端 `npm run typecheck` 0 错误、`vitest` 全部通过（含新增主题注册/迁移/切换测试）、`vite build` 成功。
2. **实机浏览器视觉检查**：启动本地服务并在无头 Chromium/Edge（1440px）截图核验：
   - `warm-paper` 主题下的全部 4 个页面（`/studio`、`/ledger`、`/matches`、`/settings`）及展开后的主题切换菜单：确认淡黄护眼背景舒适清晰、A4 简历纸纯白突出、无任何暗色渐变残留或不可读低对比文字；
   - `midnight-ribbon` 主题下抽查 `/studio` 与 `/ledger`：确认既有暗夜丝带质感无退化。
3. **防闪屏与持久化检查**：切换至 `warm-paper` 后整页刷新，`html[data-theme]` 首帧即为 `warm-paper`。
