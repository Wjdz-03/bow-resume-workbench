# Bow简历工作台 · Apple HIG 全站 UI 重构与双主题体系设计方案

- **日期**：2026-12-29
- **状态**：已定稿，待用户审批（Ready for Approval）
- **设计依据**：`dickwu/apple-design-skill`（Apple Human Interface Guidelines 2025–2026：`design-principles.md`、`designing-for-macos.md`、`layout.md`、`sidebars.md`、`toolbars.md`、`buttons.md`、`color.md`、`typography.md`、`accessibility.md`、`liquid-glass.md`、`tokens.md`、`web-build.md`）
- **实施顺序**：先完成本阶段全站 UI 重构，再在新的 Apple HIG 组件与弹窗底座上落地「AI 导入既有简历（方案 A）」。

---

## 1. 背景与目标（Intent & Why）

当前工作台已经完整跑通 6 大核心页面（事实账本、JD 匹配、简历工作室、面试追问、投递与 Offer、设置），但现有界面存在三类结构性问题：

1. **视觉噪音与过时模板感**：`星夜暗夜 (midnight-ribbon)` 与 `星夜浅色 (ribbon-light)` 依赖霓虹渐变、发光按钮和重投影，与简历编辑、求职决策这类需要长时间专注的高密度生产力场景冲突；用户明确表示仅对 `护眼简约 (warm-paper)` 较满意。
2. **主按钮与视觉层级失衡**：多个页面同屏出现 3~4 个彩色实心按钮（含全局顶栏的珊瑚红「重置演示」按钮），且每个页面标题旁都重复放置 App Logo，削弱了真正的主操作焦点（违背 `buttons.md › Style` 与 `branding.md › Best practices`）。
3. **顶部横向导航逼近上限**：顶栏已塞满 6 个横向导航项 + 品牌名 + 模式切换 + 状态胶囊 + 主题切换，后续扩展「AI 导入简历」等能力空间局促，不利于长远演进。

本次重构的目标是**以 Apple macOS 原生生产力应用为标杆**，在不削减任何现有业务功能的前提下，精简为 **2 套高质量主题（全新「Apple 清透」+ 升级版「护眼简约」）**，重构全站导航骨架、基础组件与 6 大页面。

---

## 2. 目标、非目标与反目标

### Goals（必须达成）
- **100% 功能完整保留**：6 个路由（`/ledger`、`/matches`、`/studio`、`/interview`、`/tracker`、`/settings`）的所有 CRUD、筛选、拖拽、画布点选/行内编辑、批注与 AI 改写 Diff、门禁导出、JD 匹配与双版派生、LangGraph 面试追问/断点续面/推回画布、投递漏斗/不可变快照预览与按需 PDF/多 Offer 加权对比、API/环境设置全部完整可用。
- **双主题极简体系**：
  - 删除 `midnight-ribbon` 与 `ribbon-light`（保留 `LEGACY_THEME_ALIASES` 静默迁移旧 `localStorage` 配置至 `apple-clarity`，零报错）；
  - 保留并按 Apple HIG 精修 `warm-paper`（「护眼简约」）；
  - 新增 1 套严格遵循 `apple-design-skill` `tokens.md` 与 `liquid-glass.md` 的纯净 Apple 浅色新主题 **`apple-clarity`（「Apple 清透」，默认）**。
- **macOS 可折叠侧边栏 + 轻量顶栏骨架**：宽屏使用左侧 Liquid Glass 导航侧边栏 + 顶部 3 分区工具栏；进入「简历工作室」自动折叠侧边栏以让位给三栏 A4 编辑器（支持一键展开）；窄屏优雅切为抽屉 Sheet。
- **严格分层与对比度底线**：Liquid Glass 仅用于浮动功能层（侧边栏、顶栏、工作室底部悬浮 QA 胶囊、弹层），内容卡片严禁使用毛玻璃；两套主题所有文字/背景组合通过脚本计算验证 **WCAG ≥ 4.5:1**；完整响应 `prefers-reduced-motion`、`prefers-reduced-transparency`、`prefers-contrast: more`。

### Non-Goals（本阶段不做）
- 不修改后端任何业务接口、数据库表结构或业务逻辑（纯前端重构）。
- 不在本阶段实现「AI 导入既有简历（方案 A）」（留待本重构合并后紧接着实施，但在顶栏/页面操作区为其预留干净可扩展位置）。
- 不在仓库内嵌 Apple SF Pro 字体文件或 SF Symbols 专有资源（遵守 `typography.md › Using system fonts` 与 `web-build.md › Limits`：使用系统字体栈 + 统一描边粗细的 `lucide-react` 图标）。

### Anti-Goals（绝不允许出现）
- 严禁霓虹/彩虹渐变按钮、重阴影、彩色描边堆叠（`web-build.md › What does not look like Apple`）。
- 严禁在内容卡片、表格、列表行上叠加 `backdrop-filter` 毛玻璃（`liquid-glass.md › Where the material belongs`）。
- 严禁单屏出现超过 2 个 Prominent 彩色实心主按钮（`buttons.md › Style`）。
- 严禁出现 `< 11px` 的正文字号或 `< 4.5:1` 的灰字配灰底（`accessibility.md › Vision`、`tokens.md`）。
- 严禁因新增左侧侧边栏而挤压「简历工作室」A4 画布导致横向溢出或窄化。

---

## 3. 考虑过的方案与选型结论（Approaches）

在讨论阶段评估了 3 种重构深度：
1. **方案 1**：保留现有 6 项顶栏 + 原 3 套主题，叠加 Apple 新主题与局部组件微调（改动小，但未解决顶栏拥挤、旧主题冗余与整体非 Apple 布局感）。
2. **方案 2**：保留原 3 套主题，仅做 HIG 细节审查（视觉上限低，无法建立统一的高级极简气质）。
3. **方案 3（已选定并按用户反馈定型）**：**彻底精简主题并重构全站 UI**——删除不满意的 `midnight-ribbon` 与 `ribbon-light`，仅保留并精修 `护眼简约 (warm-paper)` + 新增 1 套 `Apple` 新主题；采用 macOS 可折叠 Liquid Glass 侧边栏 + 轻量顶栏架构，全站 6 页与基础组件统一按 `dickwu/apple-design-skill` 规范重构，保证功能齐全。

---

## 4. 视觉语言与双主题 Token 体系

### 4.1 设计定位与唯一视觉记忆点（Craft & Signature）
- **产品定位**：面向求职者的证据驱动型本地桌面生产力工作台（类 macOS 原生办公套件如 Pages / Craft / Linear-on-Mac 的克制精致感）。
- **核心签名元素（Signature）**：**双层材质纪律（Functional Liquid Glass + Opaque Tactile Paper）**——导航侧栏、顶栏、工作室悬浮 A4 分页胶囊呈轻盈通透的 Liquid Glass 浮层，而下方的事实账本列表、A4 实体纸张与 Offer 决策矩阵是绝对纯净、稳重、零噪点的不透明内容卡片。
- **字体体系（`typography.md` + `tokens.md`）**：
  - 正文与控件：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif`
  - 等宽数据（金额、填充率、日期、哈希、权重）：`ui-monospace, "SF Mono", "Cascadia Code", Menlo, Consolas, monospace` + `tabular-nums`
  - 桌面字阶（`rem` 定义支持浏览器缩放）：Page Title `1.375rem (22px, 600, -0.015em)` / Section Title `1.0rem (16px, 600)` / Body `0.875rem (14px, 400, 1.5)` / Control `0.8125rem (13px, 500)` / Footnote `0.75rem (12px, 400)` / Caption 最低 `0.6875rem (11px, 500)`；禁用 Ultralight / Thin / Light 字重。

### 4.2 主题清单（`frontend/src/themes/manifest.ts`）

删除 `midnight-ribbon.css` 与 `ribbon-light.css`，仅保留 **2 套主题**（保持 `THEME_REGISTRY` 可扩展架构，未来仍可一键追加主题）：

| 主题 ID | 中文名称 | 短名称 | 默认定位 | 视觉特征 |
| :--- | :--- | :--- | :--- | :--- |
| **`apple-clarity`** | **Apple 清透** | Apple 清透 | **默认** | Apple `tokens.md` 纯净浅色分组灰 `#f2f2f7` + 纯白卡片 `#ffffff` + Apple 蓝 `#0071ec` 强调 + 24px 浅色 Liquid Glass 浮层 |
| **`warm-paper`** | **护眼简约** | 护眼简约 | 护眼 | 保留用户喜爱的淡黄纸感底色 `#f4efde` + 象牙白卡片 `#fffdf7` + 暖红克制强调 `#b82f4b` + 暖纸毛玻璃浮层 |

- **旧缓存无缝迁移（`LEGACY_THEME_ALIASES`）**：
  - `"midnight-ribbon" -> "apple-clarity"`
  - `"ribbon-light" -> "apple-clarity"`
  - `"dark" -> "apple-clarity"`
  - `"light" -> "apple-clarity"`
  - Vite 构建期 `transformIndexHtml` 防闪屏脚本自动同步新清单，首帧零闪烁。

### 4.3 Token 色值与计算对比度底线（所有正文/控件对 ≥ 4.5:1）

#### Theme 1：`apple-clarity`（纯净 Apple 浅色，严格遵循 `tokens.md` Claro 值）

| 语义角色 | CSS 变量 | 色值（来源） | 关键对比度说明 |
| :--- | :--- | :--- | :--- |
| 分组底色 | `--bow-ground` | `#f2f2f7` (`tokens.md` `--bg-grouped`) | 页面画布底层 |
| 内容卡片 | `--bow-surface` | `#ffffff` (`tokens.md` `--bg-cell`) | 不透明内容层，禁用玻璃 |
| 抬升子层/输入框 | `--bow-surface-raised` / `--bow-input-bg` | `#ffffff` / `rgba(120,120,128,0.10)` | 控件底层 |
| 分段轨道 / 选中项 | `--bow-surface-muted` / `--bow-surface-active` | `rgba(118,118,128,0.12)` / `#ffffff` | `tokens.md` `--segment-*` |
| 主文字 | `--bow-ink` | `#1d1d1f` | on `#ffffff`: **16.9:1**；on `#f2f2f7`: **15.0:1** |
| 次级文字 | `--bow-ink-secondary` | `rgba(29,29,31,0.78)` | ≥ **7.0:1** |
| 辅助/说明文字 | `--bow-ink-muted` | `rgba(60,60,67,0.73)` (`tokens.md` `--label-2`) | ≥ **4.6:1** on `#f2f2f7` & `#ffffff` |
| 弱提示/占位符 | `--bow-ink-faint` | `rgba(60,60,67,0.76)` (`tokens.md` `--placeholder`) | ≥ **4.8:1** |
| 细分隔线 / 控件边 | `--bow-border-hairline` / `--bow-border-control` | `rgba(60,60,67,0.14)` / `rgba(60,60,67,0.24)` | 极细克制边框 |
| 主强调填充（白字按钮） | `--bow-brand` / `--bow-brand-hover` | `#0071ec` / `#005ec4` (`tokens.md` `--accent-fill`) | 白字对比度 ≥ **4.6:1** |
| 强调文字（链接/选中态） | `--bow-accent-text` | `#0062ce` (`tokens.md` `--accent-text`) | ≥ **5.4:1** on `#fff` & soft fill |
| 强调柔和背景 / 边 | `--bow-brand-soft` / `--bow-brand-border` | `rgba(0,113,236,0.10)` / `rgba(0,113,236,0.24)` | 选中项与 Tinted 按钮 |
| 语义正/警/危/信 | `--bow-positive` / `warning` / `negative` / `info` | `#16793b` / `#a35200` / `#de332a` / `#0062ce` | 全部在对应 `-soft` 底上 ≥ **4.5:1** |
| 危险实心按钮 | `--bow-destructive` / `-hover` | `#de332a` / `#c2271f` (`tokens.md` `--red-fill`) | 白字 ≥ **4.5:1** |
| Liquid Glass 浮层 | `--bow-glass-bg` / `--bow-glass-border` / `--bow-glass-highlight` | `rgba(255,255,255,0.68)` / `rgba(60,60,67,0.14)` / `rgba(255,255,255,0.85)` | 配合 `backdrop-filter: blur(24px) saturate(180%)` |
| 降透明兜底实底 | `--bow-surface-elevated` | `#f5f5f7` | `prefers-reduced-transparency: reduce` 时替代玻璃 |
| 工作室制图垫 | `--bow-desk` / `--bow-desk-border` | `#e8e8ed` / `#d6d6dc` | 衬托纯白 A4 实体纸张 |

#### Theme 2：`warm-paper`（护眼简约 · Apple HIG 工艺升级版）
- 完整保留用户认可的淡黄纸感核心色板：`--bow-ground: #f4efde`、`--bow-surface: #fffdf7`（卡片比背景微亮形成自然分组层次）、`--bow-surface-raised: #fbf8ec`、`--bow-desk: #ece5cf`、`--bow-ink: #2b2822`、`--bow-ink-muted: #686153`（≥ 4.8:1）、`--bow-brand: #b82f4b`（白字 5.6:1）、`--bow-accent-text: #a52741`、`--bow-positive: #166534`、`--bow-warning: #9a520c`、`--bow-negative: #b4233f`、`--bow-info: #245896`。
- 新增 Liquid Glass 暖纸变体：`--bow-glass-bg: rgba(251, 248, 236, 0.76)`、`--bow-glass-border: rgba(139, 126, 98, 0.22)`、`--bow-glass-highlight: rgba(255, 253, 247, 0.85)`、`--bow-surface-elevated: #fbf8ec`。
- 去除原有略重的彩色 KPI 底卡与多余渐变，统一采用 Apple HIG 分组卡片、同心圆角与克制图标底色。

### 4.4 无障碍与系统偏好响应（`accessibility.md` + `web-build.md`）
- `@media (prefers-reduced-motion: reduce)`：关闭侧边栏平滑过渡、按钮缩放与 Sheet 动效。
- `@media (prefers-reduced-transparency: reduce)`：所有 `.bow-glass` 浮层退化为纯实底 `var(--bow-surface-elevated)` 并关闭 `backdrop-filter`。
- `@media (prefers-contrast: more)`：提高 `--bow-ink-muted`、`--bow-border-hairline`、`--bow-border-control` 对比度。
- 键盘焦点环统一：`focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-1`。

---

## 5. 全局骨架重构（macOS 可折叠侧边栏 + 轻量顶栏）

### 5.1 宽屏常规模式（`>= 1024px`，非工作室页面）

```text
+-----------------------+---------------------------------------------------------------+
|  [Logo] Bow简历工作台  | [☰] 事实账本   ● 环境就绪      [真实数据 | 演示沙盒] [重置] [主题] |  <- 52px Liquid Glass Toolbar
+-----------------------+---------------------------------------------------------------+
|  准备与构建            |                                                               |
|  [●] 事实账本          |   Page Header (标题 + 简短副标题, 无重复Logo)   [主操作 CTA]    |
|  [ ] JD 匹配           |                                                               |
|  [ ] 简历工作室        |   +-------------------------------------------------------+   |
|                       |   |  Opaque Grouped Cards / Lists (圆角 16px, 无毛玻璃)      |   |
|  实战与决策            |   |  0.5px 内缩分隔线 · 清晰信息层级 · 克制色彩             |   |
|  [ ] 面试追问          |   +-------------------------------------------------------+   |
|  [ ] 投递与 Offer      |                                                               |
|                       |                                                               |
|  系统                  |                                                               |
|  [ ] 设置              |                                                               |
+-----------------------+---------------------------------------------------------------+
     232px Liquid Glass                        Content Stage (Grouped Ground)
     Collapsible Sidebar
```

### 5.2 简历工作室模式（`/studio`，`>= 1024px`）与折叠状态机（实施架构拍板）
- **双轨独立状态**：
  - **常规 5 页**（`/ledger`、`/matches`、`/interview`、`/tracker`、`/settings`）：在 `>= 1024px` 下使用左侧 `232px` 停靠式（Docked Push）Liquid Glass 侧边栏；用户点击顶栏折叠按钮后偏好持久化到 `localStorage`（`bow-sidebar-collapsed`），刷新与跨页保留。
  - **简历工作室（`/studio`）**：为彻底避免挤压三栏 `react-resizable-panels`（`defaultSize 25/53/22`）和触发 A4 `CanvasPreview` 反复重算缩放（尤其在 `1024×768` 桌面宽度下），进入 `/studio` 时停靠侧边栏恒定隐藏；点击顶栏左侧 `PanelLeft` 按钮时，以 **独立悬浮 Liquid Glass 覆盖层（`z-40`，点击外部 / 按 `Esc` / 跳转路由自动关闭）** 临时呼出导航，不改写常规 5 页的折叠偏好。

### 5.3 窄屏模式（`< 1024px`）
- 左侧固定侧边栏隐藏，点击顶栏左侧 `PanelLeft` 按钮打开左侧 Liquid Glass Sheet 抽屉，内含全部 6 项导航与窄屏工作区模式/主题切换。

### 5.4 顶栏 3 分区纪律（`toolbars.md › Item groupings`）
- **Leading（左区）**：侧边栏折叠/展开按钮（`aria-label="切换导航侧边栏"`，`28×28`+ 舒适点击区）+ **当前页面标题**（如 `事实账本`、`简历工作室`，绝不重复写 App 名称 `toolbars.md › Titles`）+ 紧凑的 `环境就绪` 状态点 Tooltip（点击直达设置页环境检测）。
- **Center（中区）**：保留给页面级上下文或留白呼吸（避免工具栏拥挤）。
- **Trailing（右区）**：
  1. Apple 分段控件（`真实数据` | `演示沙盒`）；
  2. 演示模式下显示克制的次级图标文字按钮 `重置演示`（从原先刺眼的珊瑚红主按钮降级为 `outline/tinted`，把每屏主焦点还给业务主 CTA）；
  3. 紧凑的 **双主题快捷切换器**（`ThemeSwitcher` 支持顶栏 Popover 或直接 2 选 1 胶囊切换，同时在「设置 → 外观主题」提供完整色板卡片预览）。

---

## 6. 基础组件库升级（`frontend/src/components/ui/`）

1. **`button.tsx`**：
   - 收敛为 Apple HIG 4 角色体系：
     - `default`（Prominent）：实心 `bg-brand text-white hover:bg-brand-hover`，**每屏最多 1~2 个**；
     - `tinted` / `secondary`：浅色强调或柔和灰底；
     - `outline` / `ghost`：轻量边框或透明悬停；
     - `destructive`：实心 `bg-[var(--bow-destructive)] text-white`（仅用于不可逆删除确认，永不设为默认主按钮）。
   - 为保持现有页面渐进迁移零报错，`accent` / `cyan` / `indigo` 映射为克制的语义样式并逐步在 6 个页面全部替换为标准 `default` / `secondary` / `outline`。
   - 统一加入轻巧按压反馈 `active:scale-[0.98] active:opacity-85 transition-[transform,opacity,background-color,border-color,color] duration-150`（`buttons.md › Best practices`）。
2. **`badge.tsx`**：柔和语义底色 + 克制胶囊圆角，避免高饱和亮色干扰主文本阅读；任何状态绝不单靠颜色传达，保持文字/图标双表达（`accessibility.md › Vision`）。
3. **`input.tsx` / `textarea.tsx` / `select.tsx`**：统一 Apple 圆角（`rounded-[10px]`）、柔和填充底（`bg-input-bg`）、聚焦态 `2px` `--bow-brand` 焦点环、高对比占位符。
4. **`dialog.tsx` / `sheet.tsx` / `popover.tsx`**：采用 `cubic-bezier(0.32, 0.72, 0, 1)` `0.3s` 顺滑动效；Popover 与 Dropdown 采用轻 Liquid Glass 浮层；Dialog / Sheet 主体采用纯不透明 `--bow-surface`（`rounded-[18px]` / `rounded-l-[18px]`）保证文字阅读清晰。
5. **通用 `SegmentedControl`（新增或抽离至 `ui/segmented-control.tsx`）**：统一全站分段切换（顶栏模式切换、工作室左栏 Tab、投递/Offer 视图切换、面试模式切换），轨道使用 `--bow-surface-muted`、选中滑块使用 `--bow-surface-active` + 极轻投影。

---

## 7. 六大页面逐页重构与功能完整性清单

> 铁律：**只优化布局、层级、间距、控件语义与视觉克制，不删减任何一项已实现功能**。所有页面删除标题旁重复的 `<BowRibbonIcon />`（App 图标仅保留在侧边栏顶部唯一锚点）。

| 页面 | Apple HIG 重构要点 | 100% 保留的功能核对 |
| :--- | :--- | :--- |
| **1. 事实账本 (`/ledger`)** | 顶部精简为页面说明 + 单一主按钮「新建 Claim」+ 次级「导入 / 导出 JSON」；4 个状态统计改用克制 Apple 分组数字卡（去掉高饱和粉/紫大色块）；搜索与状态筛选收拢进统一的分段控制工具条；列表改用 Apple Grouped List 风格（纯白圆角容器 + `0.5px` 内缩分隔线 + 清晰标签层级）；右侧详情抽屉按分组表单排版。 | Claim CRUD、分类/状态/搜索过滤、引用雷达反查并跳转工作室定位、Schema 校验、ASu JSON 导入/导出、删除确认。 |
| **2. JD 匹配 (`/matches`)** | macOS 经典主从分栏（左 280px JD 列表 + 右侧匹配详情工作区）；右侧顶栏单一主按钮（未分析时突出「AI 拆解匹配」，已分析时突出「一键派生简历」）；硬门槛清单改用清爽分组行；5 态要求—证据矩阵表格减少边框噪点、增大行呼吸感。 | JD 新建/编辑/删除、SSE 流式 AI 拆解与实时进度、手工增删改要求行、硬门槛核验、绑定 Claim、单版/双版（`-hr` + `-tech`）一键派生并跳转工作室。 |
| **3. 简历工作室 (`/studio`)** | 进入时停靠侧边栏恒定隐藏，最大化三栏编辑空间（点顶栏左上按钮可悬浮呼出导航）；顶部文档子工具栏采用 macOS 文档条（左：简历切换/受众标签/管理菜单；中：模板切换器 + 历史快照；右：门禁状态胶囊 + 单一主按钮「导出」）；左栏编辑器改用 Apple Segmented Control 切换 4 个分段；中栏纯净纸感制图垫 + 纯白 A4 纸 + **Liquid Glass 底部悬浮 QA/缩放胶囊**；右栏批注与门禁检验器精简卡片层级。 | 简历切换/新建/克隆（`-hr` / `-tech`）/标题修改、ASu HTML 导入、19 HTML + 3 LaTeX 模板切换、拖拽重排与所有字段编辑、证件照上传、JD 推荐待插入 Claim 池、画布点选/浮动工具条/行内编辑/绑定 Claim、批注 CRUD 与 AI 改写双版 Diff、历史快照创建/恢复、A4 页面平衡测算与缩放、确定性门禁校验与 PDF/HTML/LaTeX 导出。 |
| **4. 面试追问 (`/interview`)** | 左栏会话列表改用 Apple 侧边列表行（清晰主副标题与状态点）；中间追问区采用 Apple Messages 风格纯净对话气泡 + 底部圆角输入区 + 分段切换「追问实况 / 复盘报告」；右侧 Claim 核验台采用分组证据卡，风险项一键「推回简历批注」。 | 新建面试（选简历/可选 JD/轮次/模式）、Predict / Grill / Review / Retry 四模式 SSE 流式交互、答题提示、断点续面、停止与生成复盘、Claim 4 态追踪、一键推回简历画布批注。 |
| **5. 投递与 Offer (`/tracker`)** | 顶部标题行配合 Apple 分段控件切换「投递进度 / Offer 决策对比」+ 单一主按钮「新增投递 / Offer」；7 态漏斗卡改为精致 8 格平铺数字卡；投递列表改用分组卡片行；冻结快照弹窗顶部/底部简洁工具栏 + 中央纯白 A4 预览纸张；Offer 对比页 5 维权重卡基线对齐、干净的五维对照表、双列取舍卡与底部 3 栏风险/待确认/谈判要点。 | 投递 CRUD、7 态筛选与搜索、行内快捷改状态、自动冻结不可变快照、只读快照预览与按需补生成/下载 A4 PDF、多 Offer 勾选与自定义 5 维权重归一化对比、待确认排除分母提醒、结论一键写回进度表。 |
| **6. 设置 (`/settings`)** | 打造最具 macOS 辨识度的 **Grouped Settings List**（居中最大宽度 `780px`，大圆角纯白分组容器 + 分组小标题）：① 外观主题（2 套主题卡片预览 + 实时切换）② 大模型 API 接入（模型链接预设分组下拉 + 密钥安全输入 + 模型拉取 + 测试连接 + 保存 `.env`）③ 本地运行环境检查（4 项状态行）④ 演示沙盒与数据管理。 | 全部设置项、Magpie/OpenAI 兼容预设与历史链接记忆、模型列表拉取、连接测试、`.env` 保存、环境 4 项检测、演示数据重置、主题持久化。 |

---

## 8. 验证与验收标准（Verification Plan）

1. **自动化对比度与主题校验（`theme_system.test.tsx`）**：
   - 断言 `THEME_REGISTRY` 仅包含 `apple-clarity` 与 `warm-paper`，且 `midnight-ribbon` / `ribbon-light` 已删除但旧 `localStorage` 值可平滑迁移；
   - 使用与 `apple-design-skill/scripts/contrast.mjs` 相同的 WCAG 相对亮度与 Alpha 混合算法，对两套主题的每一组文字/表面配对执行断言 **≥ 4.5:1**；
   - 静态扫描确认无残留 `midnight-ribbon` / `ribbon-light` 引用、无硬编码暗色 hex 补丁、内容卡片无 `backdrop-blur` 滥用。
2. **全量前后端测试与构建**：
   - 前端 `npm run typecheck`（0 错误）、`npm test`（全部 7 份测试套件更新并 100% 通过）、`npm run build`（更新 `frontend/dist`）；
   - 后端 `pytest -q` 保持全绿（确认前端重构未破坏任何接口契约）。
3. **真实无头浏览器双主题全站截图验收（1440×900 + 1024×768）**：
   - 在 `apple-clarity` 与 `warm-paper` 两套主题下，分别截取全部 6 个页面（`/ledger`、`/matches`、`/studio`、`/interview`、`/tracker`、`/settings`）实机截图；
   - 自动检测 `console.error === 0`、横向溢出 `scrollWidth <= innerWidth`、`/studio` 侧边栏默认自动折叠且可手动展开、逐张视觉审查每一张 PNG 并修复任何细节瑕疵。

---

## 9. 已拍板决策与留给实施者的细节

### 已由用户确认的核心决策
- **主题清单**：删除 `midnight-ribbon`（星夜暗夜）与 `ribbon-light`（星夜浅色），仅保留 **2 套主题**：
  1. **`apple-clarity`（「Apple 清透」，默认）**：纯净 Apple 浅色（`#f2f2f7` / `#ffffff` / `#0071ec` + 浅色 Liquid Glass）；
  2. **`warm-paper`（「护眼简约」）**：保留淡黄纸感底色并按 Apple HIG 工艺全面升级。
- **架构与边界**：允许重排全局骨架与页面布局（左侧 macOS 可折叠 Liquid Glass 侧边栏 + 顶部 3 分区工具栏），但 100% 保留全部现有业务功能；本重构完成后再基于新组件底座落地「AI 导入简历（方案 A）」。

### 实施侧已拍板的架构细节（供审阅确认）
1. **`/studio` 工作室侧边栏采用悬浮 Liquid Glass 覆盖层**：为避免在 `1024px–1440px` 挤压三栏 `react-resizable-panels` 与 A4 缩放画布，进入 `/studio` 时停靠侧边栏恒定隐藏，点左上按钮以独立悬浮覆盖层呼出并在跳转/按 `Esc`/点击外部时自动关闭；常规 5 页的停靠折叠状态独立持久化到 `localStorage`（`bow-sidebar-collapsed`）。
2. **工作室管理菜单维持现有 4 项功能**：不在此纯 UI 重构阶段额外引入后端/前端简历删除确认流（维持「新建 / 克隆 `-hr` / 克隆 `-tech` / 导入 ASu HTML」）。
3. **旧主题缓存静默迁移**：历史浏览器中存有 `midnight-ribbon` / `ribbon-light` / `dark` / `light` 时，首帧内联脚本与主题注册表静默迁移至 `apple-clarity`。

### 留给实施者（Builder）的细节
- 具体的 `lucide-react` 图标选择（统一 1.75px 描边风格）；
- 4px 网格内的局部内边距微调与响应式断点细节；
- 现有单元测试中依赖旧主题 ID（`midnight-ribbon`）或旧顶部导航 DOM 选择器的同步更新。
