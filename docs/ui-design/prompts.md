# ASu 简历工作台 · UI 美化设计规范与视觉提示词

## 1. 选定设计方向（基于 `design-taste-frontend` + `ui-ux-pro-max`）

- **风格方向**：`framed-sheet`（seed `1595148317`）— 低饱和建筑石材 L 型框架 + 内嵌 16px 圆角纯白工作纸（1px 细线描边、静态零投影）
- **品牌识别（Face）**：
  - 建筑石材外框 `#F5F5F4` + 制图桌灰底 `#ECECEB`（衬托物理 A4 简历纸）
  - 定制深青石折角 A4 图标与单一强调色 `#185E70`（占比 `< 3%`），主按钮采用克制近黑 `#17181A`
  - 字体系统：`IBM Plex Sans` + 中文无衬线回退；`IBM Plex Mono` 专用于 Claim ID、节点路径与代码哈希
- **功能零删减保障**：完整保留事实账本、19 套 HTML + 3 套 LaTeX 导出、行内编辑/批注/Claim 绑定浮动栏、拖拽排序与分页断点、版本快照、工作区真实/沙盒隔离、以及响应式平板/移动端切换。

## 2. 视觉参考图与生图提示词

### 2.1 简历工作室（3 栏 A4 工作台）— [studio-concept.jpg](studio-concept.jpg)

> Desktop web application UI design mockup (orthographic flat presentation) for a Chinese editorial resume workbench "ASu 简历工作台 · 简历工作室". Framed-Sheet Editorial Stationery palette: warm stone L-frame (#F5F4F0, 56px slim icon rail + unified 48px top bar with no divider seam), 8px-inset pure white workspace sheet (#FFFFFF, 16px corners, 1px hairline #E5E3DC, zero shadow), archival drafting mat (#ECEAE3) holding a centered unclipped physical A4 Chinese resume sheet. Single deep archival teal accent (#185E70) on custom folded-A4 mark and 2px active tab underlines, near-black (#17181A) primary "导出" button. Left pane: 4 underline tabs ("基础信息 / 经历与项目 / 技能与荣誉 / 排版与分页") and open flat form sections with side-by-side photo slot. Center pane: A4 resume with floating inline node toolbar ("行内编辑 | 添加意见 | demo-claim-001") and bottom-right utility pill ("P1 88% ✓ | 自适应 · 75% · 90% · 100%"). Right pane: "批注与门禁" with underline filter tabs and flat left-accented review cards.

### 2.2 事实账本（Claim Ledger）— [ledger-concept.jpg](ledger-concept.jpg)

> Desktop web application UI design mockup matching the same Framed-Sheet Editorial Stationery system for "ASu 简历工作台 · 事实账本". Inside the inset white sheet: 22px semibold H1 "事实账本" with action buttons ("校验账本", "导入 JSON", "导出 JSON", near-black "+ 新增事实"); one unified 4-cell hairline-divided Evidence Readiness strip ("全部条目 / 已确认 / 待确认 / 已过期/不采用") with 28px regular tabular numerals and 2px teal active bottom indicator; clean status filter bar + category dropdown + search input; rule-divided editorial Claim table (no grey header band, no zebra striping) with monospace teal Claim IDs, pale semantic status badges, outline tag chips, and right-aligned tabular dates.

### 2.3 工作台设置（Settings）— [settings-concept.jpg](settings-concept.jpg)

> Desktop web application UI design mockup matching the same Framed-Sheet Editorial Stationery system for "ASu 简历工作台 · 设置". Inside the inset white sheet: centered editorial two-column Settings layout with 22px H1 "设置" and near-black "保存设置" button; three full-width hairline-separated rows (left 36% title & guidance column, right 64% soft stone #F8F7F4 inset panel with 12px radius and crisp white controls): 1) 导出与门禁策略 (strict_evidence switch, default HTML template select, browser path input); 2) 工作区隔离与演示沙盒 (mode indicator, data directory well, real/demo/reset actions); 3) 环境健康检查 (4 hairline-divided rows with emerald checkmarks and right-aligned monospace status).
