# ASu 证据驱动可视化简历工作台 — 系统设计方案（定稿）

> **文档状态**：定稿待审（经需求收敛、技术瘦身与上游 `ASu-skills` 最新版同步）  
> **日期**：2026-12-28  
> **目标仓库**：`e:\ideas\Resume_Workbench`  
> **只读复用资产**：本地已同步至最新的 ASu 求职 Skills 套件（`ASu-skills v0.4.0 @ 3e21bda`，位于 `C:/Users/36643/.agents/assets/`、`scripts/` 与 `skills/make-resume/scripts/`）

---

## 1. 产品定位与核心价值（Intent & Why）

### 1.1 解决什么真实痛点
本地已安装的 ASu 求职套件覆盖了完整求职链路（`great-resume` / `make-resume` / `job-match` / `interview` / `offer` 等），但在纯对话 + 零散文件工作流下存在四个影响日常好用度的断层：

1. **数据与排版割裂**：事实账本（`career-claim-ledger-template.json`）、结构化简历（`resume-data-template.json`）、19 套静态 HTML 模板壳、投递进度表（`application-tracker.html`）彼此孤立，修改事实或切换模板需要手工同步。
2. **多版本维护与追溯困难**：针对不同 JD 改出多版简历后，很难回溯“哪条经历的依据是什么、上次投某公司用的是哪一版快照、哪条经历改坏了怎么回退”。
3. **修改反馈链路割裂**：纯对话框给一大段修改建议后，用户还得人肉对照哪一行文字、手工改完再重新测 A4 排版是否溢出。
4. **门禁与 QA 依赖自觉**：`待确认` 主张、占位符残余、A4 页面占用失衡（过空或跨页拆散）容易在最终导出 PDF 时漏查。

### 1.2 核心差异化：证据驱动 + 纸面批注式工作台
本工作台不是“表单填字 + 换皮”的普通简历编辑器，而是围绕以下三条核心体验打造：
- **单一事实源 + 硬门禁**：所有经历先沉淀为原子 Claim（绑定原始事实、证据指针、个人边界与 `已确认 / 待确认 / 已过期 / 不采用` 状态）；正式导出 PDF 前自动拦截未确认主张与模板占位符。
- **纸面点选与批注审稿（Inline Comment & AI Resolve）**：在 1:1 A4 预览画布上直接点击任意段落或要点，支持行内微调文字、挂载修改意见、一键触发 AI 按该意见局部改写并对比 Diff；门禁检查与 JD 匹配结果也直接以彩色审稿意见挂到对应文本行上。
- **一次接满全部模板，所见即所打**：同一份结构化数据一键切换 **ASu 默认 + 全部 18 套内置 HTML 模板 + 3 套 LaTeX 母版**，内置实时 A4 页面平衡 QA 检测，导出直接复用 ASu 原生脚本保证像素一致。

---

## 2. 目标、非目标与反目标

### 2.1 目标（Goals）
1. **真正好用、稳定不丢数据**：使用 SQLite 单文件作为唯一本地主存储，提供 ACID 事务、高频自动保存、简历版本历史快照回退、投递快照冻结与跨实体引用追踪。
2. **高颜值、类文档级可视化编辑**：采用 React + TypeScript + Tailwind CSS + shadcn/ui 构建克制精致的工作台；通过画布节点锚点实现“点选高亮 → 行内改字 / 添加意见 / 查证据 / AI 局部改写 Diff”的流畅体验。
3. **一次性接满全套 ASu 模板与导出**：Milestone 1 即完整覆盖 19 套 HTML 模板、3 套 LaTeX 母版、实时 A4 页面平衡 QA、自包含 HTML 导出、Edge/Chrome CDP 精确 A4 PDF 导出，以及标准 ASu JSON 导入/导出。
4. **AI 编排稳健可控（Phase 2）**：基于 LangGraph + OpenAI 兼容模型实现有状态断点续面（模拟追问）和带确定性防捏造校验的改写/匹配闭环，且 Phase 1 零 API Key 即可完整自用。
5. **开箱即用的本地启动体验**：通过本地一键脚本（`start.bat`）单端口拉起服务并自动打开浏览器，内置虚构示例数据（Demo 模式）便于随时体验和演示。

### 2.2 非目标（Non-Goals）
- **不做多租户云端 SaaS**：不做账号注册登录、权限系统、对象存储集群、计费或在线多人协同。
- **不打包独立 `.exe` / Electron 客户端**：明确采用“本地一键脚本打开浏览器”的交付形态，不引入 Electron/Tauri/PyInstaller 打包维护成本。
- **不做整页裸 `contenteditable` 双向 DOM Diff**：画布修改通过节点锚点映射到结构化 JSON 后毫秒级重渲染，避免富文本脏 HTML 破坏 19 套模板排版；导出后的离线 HTML 仍保留 ASu 原生编辑工具栏。
- **不做自动绕过登录/验证码的网申机器人**：招聘网申仅提供“已确认字段一键复制辅助面板”。
- **不在本地内嵌 TeX 编译器**：LaTeX 仅输出规范转义、可直接上传 Overleaf（XeLaTeX）编译的 `.tex` 源文件包。

### 2.3 反目标（Anti-Goals：出现以下情况即视为实现失败）
- 正式导出 PDF 中混入 `待确认`、`已过期`、`不采用` 的 Claim 或 `【待补】` / `待补充` 等占位符。
- 对 `C:/Users/36643/.agents/assets/` 中的只读母版执行任何写操作。
- 导出 PDF 变成不可复制文本的图片，或纸面链接退化为无目的地的“点击查看/CODE”标签。
- 引入无必要的重型中间件（外置 MySQL/Postgres、Redis、消息队列、向量数据库、后台双写文件监听守护）。
- 用户真实个人信息、证件照、数据库或 API Key 被纳入 Git 版本控制。

---

## 3. 建设路线与技术栈定稿

### 3.1 路线决策回顾
方案定型前评估了三条路线，最终收敛为 **瘦身后的渐进式本地全栈工作台（方案 B 定稿）**：
- **否决纯无后端/纯多文件 JSON 外壳**：高频自动保存易损坏、多版本快照与 Claim 跨实体关联查询脆弱、无法原生支撑多轮面试断点续跑。
- **否决 JSON + SQLite 双写同步与 `watchdog` 监听**：双真相源必然引入同步一致性 Bug，砍掉双写，确立 **SQLite 为唯一本地主存储**，JSON 退回为显式导入/导出交换格式。
- **否决在线多用户 SaaS 与桌面 `.exe` 打包**：超出单机好用目标，增加不必要的运维与打包复杂度。

### 3.2 最终技术栈（每项均直接对应不可替代的产品体验）

| 层级 | 定稿选型 | 职责与必要性说明 |
| --- | --- | --- |
| **前端工作台** | **React 19 + TypeScript + Vite + Tailwind CSS + shadcn/ui + Zustand** | 极高审美基线与丰富的文档/工作台交互组件生态；辅以 `react-resizable-panels`（可拖拽三栏）、`@floating-ui/react`（画布悬浮操作条与批注定位）、`@dnd-kit`（模块与要点排序）、`diff`（改写对比高亮） |
| **后端服务** | **Python 3.11+ / FastAPI / Pydantic v2 / Uvicorn (`uv`)** | REST API、原生 SSE 流式输出、确定性门禁校验、模板渲染适配、LaTeX 转义构建，与 LangGraph 同语言无胶水成本 |
| **本地存储** | **SQLite 单文件**（`workspace/workbench.db`，WAL 模式 + 外键） | 零安装零运维；ACID 事务保障高频自动保存安全；原生承载简历快照、批注、关联查询与检索；同目录独立 `workspace/checkpoints.db` 供 LangGraph `SqliteSaver` 持久化，避免业务表迁移与框架内部表耦合 |
| **AI 编排（Phase 2）** | **LangGraph + `langgraph-checkpoint-sqlite` + OpenAI 兼容 SDK** | 负责有状态多轮模拟面试（断点续面 + 评估分支）以及批注改写 / JD 匹配的“生成 → 确定性防捏造校验 → 自动修订 → 人工确认”闭环 |
| **HTML/PDF 导出** | **Node.js 子进程复用 ASu 原生脚本** | 直接调用只读 ASu `build-asu-resume.mjs`、`inline-template.mjs`、`export-resume-pdf.mjs`（Edge/Chrome CDP），零重造轮子、100% 像素还原 |
| **本地交付形态** | **一键启动脚本（`start.bat`）** | 生产模式由 FastAPI 托管前端 `dist/` 静态产物，单端口运行并自动打开默认浏览器；开发模式支持 Vite HMR 代理 |

---

## 4. 现有 ASu 资产核查与全量模板注册表

通过对本地 ASu 资产目录逐文件核查，确立以下精确复用边界与全量 19+3 模板元数据。

### 4.1 可直接复用 vs 需自建部分
- **直接只读复用**：
  - `assets/frame/`（`base.css`、`toolbar.css`、`toolbar.html`、`editor.js`）及 `assets/frame/asu/`
  - `assets/icons/`（6 个信息 SVG 图标）、`assets/logos/`（5 个品牌 SVG）、`assets/fictional-resume-photo.png`
  - `skills/make-resume/scripts/build-asu-resume.mjs`、`inline-template.mjs`、`export-resume-pdf.mjs`
  - `assets/latex-resume/` 下 3 套 `.tex` 母版与 `frame/preamble.tex`
  - `scripts/validate_claim_ledger.py`（确定性账本校验规则基线）与 `scripts/build-latex-resume.mjs`（LaTeX 契约参考）
  - 最新 `skills/great-resume/references/resume-audience.md`（HR 初筛版 `-hr` vs 技术面版 `-tech` 分版规范）
- **工作台自建适配**：
  - **两套 HTML 渲染适配器**：`AsuAdapter`（对接 ASu 默认母版 DOM）与 `Classic18Adapter`（对接 18 套 `templates-html/` 的 3 种布局 DOM）
  - **统一受限行内标记解析器（`inline_markup.py`）**：支持 `**加粗**`、`` `代码` ``、`[可见文本](url)`（外加裸 `https://` 自动识别）3 种语法，统一服务 HTML 渲染、LaTeX 转义前解析与门禁链接检查
  - **`classic-18` 打印一致层与 `fit` 打印补丁**：经核查，只读 `frame/base.css` 在 `@media screen`（900px / 14px）与 `@media print`（A4 186mm / 11.5px）下样式差异较大，且原版 `[data-fit-spacing="tight"]`（14px）会因优先级覆盖打印态默认（12px）。工作台在不改动只读 `base.css` 的前提下，通过预览态注入 `preview-print-emulation.css`（让画布 1:1 对齐 PDF 打印态）与导出态 `<style data-workbench-fit>` 覆盖补丁彻底解决
  - **Python `LatexBuilder`**：严格对齐 `scripts/build-latex-resume.mjs` 的 10 字符转义与 `@` 标记契约，同时扩展支持嵌套 `sub_projects` 无损展平及受限行内 Markdown 渲染（`\textbf` / `\texttt` / `\href`）
  - **预览交互桥 + 页面平衡 QA**：将 `page-balance-qa.md` 的 DOM 测量公式与节点点选桥注入预览 iframe（导出时绝不注入）

### 4.2 全量 19 套 HTML 模板精确注册表（经逐文件实测核对）

| ID | 展示名称 | 模板家族 | `body` 精确样式类（去除 `design-preview`） | 布局模式 | 默认页数 | 英文副标题 |
| --- | --- | --- | --- | --- | --- | --- |
| `asu-default` | ASu 单栏高密度（默认） | `asu` | `data-page-mode="paged"`（独立 `frame/asu/base.css`） | `asu-single` | 单页/双页 | 否 |
| `classic-01` | 01 · 蓝线极简 | `classic-18` | `variant-blue-line` | `single` | 单页 | 否 |
| `classic-02` | 02 · 蓝底色带 | `classic-18` | `variant-band` | `single` | 单页 | 否 |
| `classic-03` | 03 · 宽头时间线（双语） | `classic-18` | `variant-english wide-header variant-timeline` | `single` | 单页 | 是 |
| `classic-04` | 04 · 深蓝顶栏 | `classic-18` | `variant-top-banner` | `single` | 单页 | 否 |
| `classic-05` | 05 · 灰调左侧栏 | `classic-18` | `variant-gray variant-sidebar` | `sidebar` | 单页 | 否 |
| `classic-06` | 06 · 墨黑时间线双页 | `classic-18` | `variant-black variant-timeline variant-two-page` | `single` | 双页 | 否 |
| `classic-07` | 07 · 右侧蓝边条 | `classic-18` | `variant-right-rail` | `single` | 单页 | 否 |
| `classic-08` | 08 · 色带双栏双页 | `classic-18` | `variant-band variant-two-column variant-two-page` | `two-column` | 双页 | 否 |
| `classic-09` | 09 · 墨黑卡片双页 | `classic-18` | `variant-black variant-cards variant-two-page` | `single` | 双页 | 否 |
| `classic-10` | 10 · 蓝丝带（双语） | `classic-18` | `variant-ribbon` | `single` | 单页 | 是 |
| `classic-11` | 11 · 灰调衬线分栏头 | `classic-18` | `variant-gray variant-serif variant-split` | `single` | 单页 | 否 |
| `classic-12` | 12 · 居中作品集双页（双语） | `classic-18` | `variant-centered variant-compact variant-portfolio variant-two-page` | `single` | 双页 | 是 |
| `classic-13` | 13 · 墨黑紧凑左侧栏 | `classic-18` | `variant-black variant-compact variant-sidebar` | `sidebar` | 单页 | 否 |
| `classic-14` | 14 · 蓝线紧凑双栏双页 | `classic-18` | `variant-blue-line variant-compact variant-two-column variant-two-page` | `two-column` | 双页 | 否 |
| `classic-15` | 15 · 色带现代编号 | `classic-18` | `variant-band variant-modern` | `single` | 单页 | 否 |
| `classic-16` | 16 · 高密度双栏双页 | `classic-18` | `variant-dense variant-two-column variant-two-page` | `two-column` | 双页 | 否 |
| `classic-17` | 17 · 学术经典双页（双语） | `classic-18` | `variant-black variant-compact variant-two-page variant-academic` | `single` | 双页 | 是 |
| `classic-18` | 18 · 蓝线紧凑现代双页 | `classic-18` | `variant-blue-line variant-compact variant-two-page variant-modern` | `single` | 双页 | 否 |

**`Classic18Adapter` 与 `AsuAdapter` 布局与分页映射约定**：
- **分页粒度（分区级 + 条目级）**：`template.page_break_before` 支持传入 `sectionId`（如 `"skills"`）或具体 `entryId`（如 `"exp-2"` / `"proj-2"`）。`AsuAdapter` 遇到分页点时关闭当前 `<main class="sheet">` 并新开 `<main class="sheet page-break">`（若是同一分区内的条目跨页，新页不重复渲染 `section-title`）；`Classic18Adapter` 遇到分页点时插入 `<div class="page-break"></div>`。
- **`single`**：按 `section_order` 顺序输出 `<section class="resume-section">`；双页模板按 `page_break_before` 切页（默认在 `skills` 前，可由用户调整）。
- **`sidebar`**（`classic-05` / `classic-13`）：渲染 `<div class="layout-sidebar"><aside class="sidebar">...</aside><div class="main-column">...</div></div>`，默认左侧栏放 `education / skills / school`，主栏放 `experience / projects / self_evaluation`，支持用户在工作室面板自由切换每个分区的归属栏位。
- **`two-column`**（`classic-08` / `classic-14` / `classic-16`）：第 1 页与第 2 页各自包裹 `<div class="layout-two-column">`，中间用 `<div class="page-break"></div>` 分隔，默认第 1 页放 `education / experience / skills`，第 2 页放 `projects / school / self_evaluation`（支持自定义分配）。
- **子项目跨模板映射**：`experience[]` 同时支持扁平 `bullets[]` 与嵌套 `sub_projects[]`（ASu 模板原生渲染为同公司下的多个 `<article class="project">` 且支持 `level: 0 | 1 | 2` 三级缩进）；切到 `classic-18` 或 3 套 LaTeX 时，适配器按顺序将 `sub_projects[]` 无损展平为“加粗子项目标题行 + 对应要点列表”，确保 19+3 套模板任意切换零内容丢失。
- **英文副标题映射**（启用时自动追加 `<span class="section-en">`）：`education→Education`、`experience→Experience`、`projects→Projects`、`skills→Skills`、`school→Highlights`、`self_evaluation→Profile`。

### 4.3 全量 3 套 LaTeX 母版注册表

| ID | 源文件 | 风格说明 | 共同占位契约 |
| --- | --- | --- | --- |
| `latex-asu` | `latex-resume/template.tex` | ASu 蓝色单栏高密度 | 全部共用 `frame/preamble.tex` 与 12 个 `@` 标记：`@PREAMBLE`、`@PHOTOWIDTH`、`@NAME`、`@CONTACT`、`@HEADLINE`、`@PHOTO`、`@EDUCATION`、`@EXPERIENCE`、`@PROJECTS`、`@SCHOOL`、`@SKILLS`、`@SELF_EVALUATION` |
| `latex-compact` | `latex-resume/compact.tex` | 紧凑单栏色块标题（适合压单页） | 同上 |
| `latex-academic` | `latex-resume/academic.tex` | 学术黑白风（行距宽松、无彩色） | 同上 |

---

## 5. 总体系统架构与目录结构

### 5.1 架构全景图

```mermaid
flowchart TB
    subgraph FE["前端工作台（React 19 + TS + Tailwind + shadcn/ui + Zustand）"]
        V_LEDGER["事实账本\nClaim Ledger"]
        V_MATCH["JD 匹配台\nJob Match"]
        V_STUDIO["简历工作室（核心）\n左结构化编辑 | 中 A4 iframe 锚点画布 | 右审稿意见栏"]
        V_INTERVIEW["面试追问室\nPredict / Grill / Review / Retry"]
        V_TRACKER["投递与 Offer 看板\nTracker & Offer"]
    end

    subgraph BE["本地后端（Python FastAPI + Pydantic v2）"]
        API["REST API + 原生 SSE 网关 + 静态前端托管"]
        GATE["确定性门禁校验器\n账本一致性 / 导出拦截 / 数值防漂移"]
        RENDER["渲染与构建层\nAsuAdapter / Classic18Adapter / LatexBuilder"]
        SYNC["ASu JSON 显式导入导出器"]
        subgraph AI["Phase 2 · LangGraph 编排层"]
            G_COMMENT["CommentPolishGraph\n批注局部改写 + 校验重试"]
            G_MATCH["JobMatchGraph\nJD 拆解 + 矩阵 + 自动挂批注"]
            G_INTERVIEW["InterviewGraph\n断点续面状态机"]
        end
    end

    subgraph STORE["本地单机存储（workspace/）"]
        DB_MAIN[("SQLite 主库\nworkbench.db")]
        DB_CP[("LangGraph 检查点\ncheckpoints.db")]
        MEDIA["media/ 与 exports/\n证件照 / 专属 Logo / 导出产物"]
    end

    subgraph EXT["外部只读资产与子进程"]
        ASU["只读 ASu 资产\nframe / templates-html / latex / icons / logos"]
        NODE["Node.js 子进程\nbuild-asu-resume.mjs / inline-template.mjs / export-resume-pdf.mjs"]
        LLM["OpenAI 兼容大模型 API"]
    end

    FE -->|"HTTP / SSE"| API
    API --> GATE
    API --> RENDER
    API --> SYNC
    API --> AI
    API --> DB_MAIN
    AI --> DB_MAIN
    AI --> DB_CP
    AI -->|"流式推理"| LLM
    RENDER -->|"只读读取"| ASU
    RENDER -->|"组装 HTML & CDP 导 PDF"| NODE
    RENDER --> MEDIA
```

### 5.2 仓库与运行目录规划

```text
Resume_Workbench/
├── start.bat                          # Windows 一键启动脚本（检查环境 → 起单端口服务 → 打开浏览器）
├── dev.bat                            # 本地开发快捷脚本（并发起 FastAPI 热重载 + Vite HMR）
├── docs/
│   └── resume-workbench-design.md     # 本设计方案
├── frontend/                          # React 19 + TS + Vite + Tailwind + shadcn/ui
│   ├── src/
│   │   ├── pages/                     # Ledger / Match / Studio / Interview / Tracker / Settings
│   │   ├── components/
│   │   │   ├── ui/                    # shadcn/ui 基础原语
│   │   │   ├── studio/                # ResumeEditorPanel / CanvasIframe / FloatingCommentBar / CommentDrawer / QaMeterBar / DiffCard
│   │   │   └── common/                # TemplatePicker / GateAlertDialog / ExportModal
│   │   ├── stores/                    # Zustand stores (workspace / studio / comments / ai)
│   │   ├── lib/                       # API 客户端 / SSE 解析 / iframe postMessage 协议
│   │   └── types/                     # 与后端 Pydantic 对齐的 TS 类型
│   └── package.json
├── backend/                           # Python FastAPI + LangGraph
│   ├── app/
│   │   ├── main.py                    # 应用入口（含生产模式托管 frontend/dist）
│   │   ├── config.py                  # 配置加载（ASU_ASSETS_DIR / WORKSPACE_DIR / TEMP_DIR / LLM）
│   │   ├── db/
│   │   │   ├── connection.py          # SQLite WAL 连接管理与 Schema 初始化/迁移
│   │   │   └── repositories/          # claims / resumes / snapshots / comments / matches / applications / interviews
│   │   ├── schemas/                   # Pydantic v2 请求/响应与 Canonical Resume 模型
│   │   ├── services/
│   │   │   ├── gate_validator.py      # 账本校验 / 导出硬门禁 / 数值防漂移检测
│   │   │   ├── inline_markup.py       # 受限行内 Markdown 解析器 (**bold** / `code` / [text](url))
│   │   │   ├── template_registry.py   # 19 HTML + 3 LaTeX 静态注册表与资源检查
│   │   │   ├── html_renderer.py       # AsuAdapter + Classic18Adapter（预览锚点 & 纯净导出模式）
│   │   │   ├── preview_bridge.js      # 注入预览 iframe 的点选锚点与页面平衡测量脚本
│   │   │   ├── preview_print_emulation.css # classic-18 预览态打印 1:1 对齐层（只读不改原 CSS）
│   │   │   ├── latex_builder.py       # Python LaTeX 转义与 3 母版组装器
│   │   │   ├── export_runner.py       # Node 子进程调用 ASu 构建与 CDP PDF 导出
│   │   │   ├── asu_io.py              # 标准 ASu JSON 导入/导出 + 已有 ASu HTML 简历解析导入
│   │   │   └── demo_seeder.py         # 虚构示例数据初始化（不触碰真实库）
│   │   ├── agents/                    # Phase 2: LangGraph 工作流
│   │   │   ├── llm_client.py          # OpenAI 兼容客户端 + 发送前隐私脱敏中间件
│   │   │   ├── comment_polish.py      # CommentPolishGraph
│   │   │   ├── job_match.py           # JobMatchGraph
│   │   │   └── interview.py           # InterviewGraph (绑定 checkpoints.db)
│   │   └── api/                       # FastAPI 路由模块
│   └── pyproject.toml
├── workspace/                         # [已 .gitignore] 真实用户工作区
│   ├── workbench.db                   # SQLite 业务主库
│   ├── checkpoints.db                 # LangGraph 断点状态库
│   ├── media/                         # 证件照、专属品牌 Logo
│   └── exports/                       # 导出的离线 HTML / PDF / .tex 文件夹
├── workspace_demo/                    # [运行期生成，可一键重置] 虚构示例工作区（林知远 / 周予安）
├── .env.example                       # 环境变量示例
└── .gitignore                         # 严格忽略 workspace/、workspace_demo/、.env、frontend/dist/
```

---

## 6. SQLite 数据模型与核心契约

SQLite 启动时开启 `PRAGMA journal_mode=WAL;` 与 `PRAGMA foreign_keys=ON;`。真实工作区与 Demo 工作区使用完全独立的 SQLite 文件，一键切换零污染。

### 6.1 核心数据表结构

| 表名 | 核心字段 | 说明 |
| --- | --- | --- |
| `claims` | `id (PK)`, `category`, `tags_json`, `source_fact`, `candidate_wording`, `sources_json`, `responsibility_level`, `verification_status`, `allowed_uses_json`, `interview_details_json`, `boundary`, `risk_notes_json`, `last_verified`, `created_at`, `updated_at` | 字段与 ASu `career-claim-ledger-template.json` schema v1 一一对应，支持无损导出与导入 |
| `resumes` | `id (PK)`, `title`, `target_role`, `audience` (`general` / `hr` / `tech`), `paired_resume_id (FK nullable)`, `match_id (FK nullable)`, `template_family`, `template_id`, `content_json`, `created_at`, `updated_at` | 存储 Canonical Resume JSON；原生支持按阅读对象分版（通用 / HR 初筛版 `-hr` / 技术面版 `-tech`）及双版配对一致性核对 |
| `resume_snapshots` | `id (PK)`, `resume_id (FK)`, `trigger_type` (`manual` / `auto` / `export` / `application`), `label`, `content_hash`, `content_json`, `export_dir`, `pdf_path`, `created_at` | 不可变历史快照：支持改坏一键回退、投递冻结当时简历、按 `content_hash` 复用已有 PDF 或按需补生成 |
| `resume_comments` | `id (PK)`, `resume_id (FK)`, `node_id`, `claim_id (nullable)`, `quote_text`, `author_type` (`user` / `gate` / `ai_match`), `severity` (`info` / `warning` / `blocker`), `body`, `suggested_text`, `status` (`open` / `resolved` / `dismissed`), `created_at`, `updated_at` | **画布审稿意见核心表**：绑定到具体 `node_id`，支持人工批注、门禁阻断批注和 AI 匹配批注 |
| `job_matches` | `id (PK)`, `company`, `role`, `jd_text`, `captured_at`, `verdict`, `hard_requirements_json`, `matrix_json`, `created_at`, `updated_at` | 要求—证据矩阵（严格限定 5 种状态：`已匹配 / 表达缺口 / 证据不足 / 真实缺口 / 待确认`，不输出伪精确总分） |
| `applications` | `id (PK)`, `company`, `role`, `applied_date`, `status`, `resume_id (nullable)`, `snapshot_id (FK nullable)`, `match_id (FK nullable)`, `evidence_note`, `next_step`, `offer_details_json`, `created_at`, `updated_at` | 投递进度表与多 Offer 对比源数据（缺失项显式记 `待确认`，不按 0 分混算） |
| `interview_sessions` | `id (PK)`, `resume_id (FK)`, `match_id (nullable)`, `thread_id (UNIQUE)`, `mode` (`predict` / `grill` / `retry`), `contract_json`, `claim_assessments_json`, `review_report_json`, `status`, `created_at`, `updated_at` | 面试元数据与证据评估账本，通过 `thread_id` 与 `checkpoints.db` 的 LangGraph 状态绑定 |
| `app_settings` | `key (PK)`, `value_json`, `updated_at` | 存非敏感配置（默认模板、浏览器路径、脱敏开关、LLM Base URL / Model 名；API Key 优先读 `.env`） |

### 6.2 Canonical Resume JSON、行内标记与节点锚点规范（`resumes.content_json`）
每份简历内所有可编辑元素都有稳定 ID，且**所有含经历/成果陈述的条目与要点均统一支持可选 `claim_id`**（供画布点选锚定、批注挂载、引用雷达反查与门禁检查）。媒体文件（`workspace/media/`）采用 **SHA-256 短哈希命名且不可变**（替换证件照仅写入新文件，不覆写旧文件），保证历史快照永不裂图。

**受限行内标记子集**：所有 `text` 字段统一支持 `**加粗**`、`` `行内代码` ``、`[可见文本](https://...)`（及裸 URL 自动识别），由 `inline_markup.py` 统一处理渲染、LaTeX 转义与链接门禁检查。

```json
{
  "schema_version": 1,
  "template": {
    "family": "asu",
    "template_id": "asu-default",
    "page_mode": "paged",
    "layout": "one-page",
    "fit": { "spacing": "normal", "line_height": "normal", "scale": 1.0 },
    "section_order": ["education", "experience", "projects", "skills", "school"],
    "hidden_sections": ["self_evaluation"],
    "sidebar_sections": ["education", "skills", "school"],
    "page_break_before": ["skills"]
  },
  "profile": {
    "name": "林知远",
    "target_role": "AI 应用开发工程师",
    "headline_items": ["硕士在读", "Python / TypeScript", "RAG & Agent 工程化"],
    "city": "杭州市",
    "birth_date": "2002.05",
    "political_status": "共青团员",
    "language": "CET-6",
    "phone": "188-0000-0000",
    "email": "sample@example.com",
    "wechat_or_portfolio": "https://github.com/example",
    "photo": "fictional-resume-photo.png"
  },
  "education": [
    {
      "id": "edu-1",
      "school": "示例大学",
      "major_degree": "软件工程 · 硕士",
      "dates": "2024.09 - 2027.06",
      "bullets": [
        { "id": "eb-1", "label": "", "text": "研究方向为软件工程与智能体系统。", "level": 0, "claim_id": null }
      ]
    }
  ],
  "experience": [
    {
      "id": "exp-1",
      "organization": "示例科技 · AI 平台部",
      "logo": "logos/openai.svg",
      "role": "AI 工程实习生",
      "dates": "2025.07 - 2025.11",
      "bullets": [],
      "sub_projects": [
        {
          "id": "sub-1",
          "name": "Agent Workflow Engine",
          "subtitle": "意图路由与工具调用流水线",
          "url": "",
          "bullets": [
            { "id": "sb-1", "label": "核心职责：", "text": "负责工具协议封装与 `retry/checkpoint` 恢复链路。", "level": 0, "claim_id": "claim-exp-001" },
            { "id": "sb-2", "label": "工程细节：", "text": "补齐回归评测集与日志追踪。", "level": 1, "claim_id": "claim-exp-001" }
          ]
        }
      ]
    }
  ],
  "projects": [
    {
      "id": "proj-1",
      "organization": "示例智能平台实验室",
      "logo": "logos/github.svg",
      "name": "智能文档协作平台",
      "subtitle": "RAG 检索与流式问答",
      "dates": "2025.03 - 2025.11",
      "url": "https://github.com/example/doc-platform",
      "bullets": [
        {
          "id": "b-1",
          "label": "架构实现：",
          "text": "负责文档解析、检索重排与 **SSE 流式问答** 接口，支持引用溯源与离线评测。",
          "level": 0,
          "claim_id": "claim-project-001"
        }
      ]
    }
  ],
  "skills": [
    { "id": "sk-1", "label": "编程开发：", "text": "Python、TypeScript、SQL、Docker、Git", "claim_id": null }
  ],
  "school": [
    { "id": "sc-1", "label": "", "text": "校级优秀研究生；开源社团技术分享组织者。", "claim_id": null }
  ],
  "self_evaluation": [
    { "id": "se-1", "label": "工程素养：", "text": "重视可验证交付与清晰边界。", "claim_id": null }
  ]
}
```

**稳定 `node_id` 编码规则**（供画布点选与 `resume_comments.node_id` 统一引用）：
- 个人资料字段：`profile.name` / `profile.target_role` / `profile.headline`
- 条目头部：`education.<id>.head` / `experience.<id>.head` / `experience.<exp_id>.sub_projects.<sub_id>.head` / `projects.<id>.head`
- 具体要点：`education.<edu_id>.bullets.<bullet_id>` / `experience.<exp_id>.bullets.<bullet_id>` / `experience.<exp_id>.sub_projects.<sub_id>.bullets.<bullet_id>` / `projects.<proj_id>.bullets.<bullet_id>`
- 技能/校园/自评：`skills.<id>` / `school.<id>` / `self_evaluation.<id>`

---

## 7. 核心交互设计：可视化简历工作室与画布批注

这是整个产品“好用”的核心战场，采用 **三栏可拖拽工作台（`react-resizable-panels`）+ 顶部状态与导出栏**。

### 7.1 三栏布局与视觉风格
- **视觉基调**：克制干净的浅色纸张/编辑室风格（参考 Linear / 飞书文档）：中性灰画布底色衬托纯白 A4 纸张，仅用单一主强调色标示激活节点，批注按严重级区分蓝（人工意见）/ 琥珀（警告/表达缺口）/ 红（门禁阻断）。
- **顶栏**：
  - 简历版本下拉（支持克隆派生、查看并回滚历史快照）；
  - **19 套模板视觉选择器**（Popover 弹窗，按“ASu 默认 / 单页极简 / 侧栏 / 双栏双页 / 学术作品集”分组筛选，附缩略样式标识）；
  - **A4 页面平衡 QA 仪表条**（实时显示总页数 + 每页占用率如 `P1: 91% ✓` / `P1: 103% 溢出 18px` / `P2: 42% 末页偏空`）；
  - 门禁徽章（显示当前 `blocker` 数量）与一键导出按钮（HTML / PDF / LaTeX）。
- **左栏（结构化编辑区，可折叠）**：
  - 顶部快速切换“基础信息 / 经历与项目 / 技能与荣誉 / 排版参数”；
  - 支持 `@dnd-kit` 拖拽调整分区顺序、经历条目顺序、bullet 顺序与缩进层级（一级/二级 `nested`）；
  - 每条 bullet 旁显示已绑定的 Claim 状态胶囊（绿=已确认 / 黄=待确认 / 灰=未绑定），可一键从账本选取或新建 Claim；
  - 排版微调区提供 ASu 原生三档自动一页开关（间距、行距、缩放）与侧栏/分页归属设置。
- **中栏（1:1 A4 预览与点选画布）**：
  - 隔离的 `<iframe>` 加载真实模板 HTML + 原始 ASu CSS，确保**预览与打印 100% 像素一致**；
  - 支持缩放比例（75% / 100% / 适应宽度）和单页/连续视图切换。
- **右栏（审稿意见与 AI 改写抽屉，可折叠）**：
  - 按当前简历汇总全部 `open` 状态的审稿意见（筛选：全部 / 人工意见 / 门禁阻断 / AI 建议），以及已解决归档列表。

### 7.2 画布点选文字、行内编辑与批注闭环（核心技术机制）

```mermaid
sequenceDiagram
    participant U as 用户（在 A4 画布操作）
    participant IF as 预览 iframe (preview_bridge.js)
    participant RE as React Studio 外壳 (shadcn/ui)
    participant BE as FastAPI + SQLite + LangGraph

    U->>IF: 点击某条项目要点文字
    IF->>IF: 识别最近的 [data-node-id] 与 [data-claim-id]，计算相对视口坐标 rect
    IF-->>RE: postMessage({type: "node-select", nodeId, claimId, rect, text})
    RE->>RE: 在坐标旁弹出 Floating Action Bar，同时左侧面板定位高亮该条
    alt 选择“行内编辑”
        U->>RE: 在轻量化 Popover 中直接修改标签与正文
        RE->>BE: 防抖 PUT /api/resumes/{id}（自动保存 SQLite）
        BE-->>RE: 返回更新后的预览 HTML 与门禁检查
        RE->>IF: 无闪屏更新预览内容并回传新 A4 占用率
    else 选择“添加意见”
        U->>RE: 输入意见（如“补齐指标口径，压到两行内”）并提交
        RE->>BE: POST /api/resumes/{id}/comments
        BE-->>RE: 返回持久化批注，画布该行右侧出现意见角标
    else 点击意见卡片“AI 按此意见改写”（Phase 2）
        U->>RE: 触发按意见改写
        RE->>BE: POST /api/ai/polish-comment (SSE)
        BE-->>RE: 流式返回 稳妥版/进取版 Diff + 校验告警
        U->>RE: 点击“采纳”
        RE->>BE: 写入新正文 + 创建自动快照 + 将该批注标记 resolved
    end
```

**为什么这套“iframe 锚点桥 + React 悬浮壳”既美观又稳健？**
1. **样式零污染**：shadcn/ui 的 Tailwind 样式完全在 iframe 外层，ASu 19 套模板的原生 CSS 完全在 iframe 内层，互不打架。
2. **批注体验像飞书文档**：点文字直接出精致浮层，带行内编辑、挂意见、查证据边界、AI 按意见出 Diff 四大高频动作；未解决批注直接在对应行旁渲染彩色角标提示，点角标即可展开线程。
3. **预览与导出彻底解耦**：`preview_bridge.js` 和 `[data-comment-count]` 仅在 `/preview` 接口注入；正式导出走独立干净的渲染路径，**绝不会把任何编辑框、高亮或批注角标带进 HTML/PDF 产物**。

---

## 8. 其余四大工作区模块

### 8.1 事实账本（Claim Ledger）
- 表格 + 侧滑编辑抽屉，支持按分类、状态（`已确认 / 待确认 / 已过期 / 不采用`）、标签和关键词检索。
- 显示每条 Claim 的“引用雷达”（当前被哪几份简历引用），修改 `candidate_wording` 时可弹窗勾选是否批量同步到关联简历。
- 顶栏提供 **「导入 / 导出 ASu 标准 JSON」**，与外部 ASu Skills 套件无缝互通。

### 8.2 JD 匹配台（Job Match & Tailor）
- 输入公司、岗位和 JD 原文，支持人工录入或（Phase 2）一键 AI 分析生成「硬性门槛卡片 + 要求—证据矩阵」。
- **一键派生岗位简历（`POST /api/matches/{id}/derive-resume`）**：要求指定一份已有基础简历（`source_resume_id`，前端默认选中用户的通用主简历）作为派生母本，并可按 ASu 最新分版规范选择生成 **通用版 / HR 初筛版（`-hr`，一页精选）/ 技术面版（`-tech`，展开取舍与验证）/ 双版配对**：
  1. 完整继承母本的 `profile`、`education`、`template` 及经历/项目父级结构，不改动母本；
  2. 将母本中命中本次 JD 的关联项目/要点置前，并把矩阵中判定为 `表达缺口` 的项自动转化为对应 `node_id` 上的黄色审稿意见挂到新简历画布；
  3. 对于**账本里命中本次 JD、但母本简历尚未收录的 `已确认` Claim**，归入新简历左侧边栏的 **「JD 推荐待插入 Claim 池」**，由用户点选放入指定项目或经历下（不盲目猜测父级公司/时间）。

### 8.3 面试追问室（Interview Grill）
- 选择某份简历版本（可选绑定 JD 匹配）发起面试会话，完整支持 ASu 四模式：
  - `Predict`：按 Ownership / Metric / Technical / Architecture / Result 五类输出高概率追问清单；
  - `Grill`：双栏布局——左栏一次一问流式对话，右栏实时展示当前面试契约与各 Claim 验证进度（`已验证 / 部分验证 / 未验证 / 存在矛盾`）；**关闭页面后下次从 `checkpoints.db` 原地断点续面**；
  - `Review`：基于会话证据生成复盘与下一步行动清单（不给虚构百分制总分）；
  - `Retry`：仅抽取薄弱 Claim 发起变体追问复练。

### 8.4 投递进度与 Offer 决策看板（Tracker & Offer）
- 漏斗统计卡片 + 状态流转表格（`已投递 / 筛选中 / 测评中 / 面试 / Offer / 拒绝/已结束 / 待确认`）。
- **快速冻结投递快照（不阻塞接口、不受导出门禁阻断）**：新建/更新投递记录关联某 `resume_id` 时，后端**立即同步冻结**一份 `resume_snapshots`（`trigger_type="application"`，保存不可变 `content_json` 与 `content_hash`），绝不在投递写入时同步拉起无头浏览器卡住界面；若该 `content_hash` 已有正式导出的 PDF，则直接复用关联其 `pdf_path`；否则查看历史投递快照时瞬间渲染其 A4 HTML 预览，并提供 **「从此历史快照生成 PDF」** 按钮按需生成并缓存。
- 出现 ≥2 个 Offer 时切换到 **Offer 对比视图**：用户自定维度权重，缺失信息显式标为 `待确认` 并排除在加权计算之外，输出“选 A 放弃什么 / 选 B 放弃什么”的清晰对照。

---

## 9. 渲染、页面平衡 QA 与多格式导出流水线

### 9.1 确定性门禁校验器（Gate Validator）
每次保存简历时异步计算告警，正式导出（`mode: "final"`）前强制同步拦截：
1. **未确认 Claim 拦截（`blocker`）**：简历任意分区中绑定了 `claim_id` 的条目/要点，只要该 Claim 状态为 `待确认`、`已过期` 或 `不采用` → 记为 `blocker`，阻断正式导出并在画布对应行挂红标提示。
2. **模板残余与占位符拦截（`blocker`）**：全文正则扫描 `待补充`、`待确认`、`【待补`、`YYYY.MM`、`20XX`、`虚构示例` → 记为 `blocker`。
3. **未绑定 Claim 提示（默认 `warning`，可选严格模式升为 `blocker`）**：`claim_id: null` 的经历/项目要点在默认模式下产生 `warning` 提示“建议关联事实账本”，**不阻断冷启动或普通导出**；用户可在设置页开启“严格证据模式”将其升格为 `blocker`。
4. **手改数值防漂移提示（`warning`）**：在 Milestone 1 中，当用户手动编辑已绑定 `已确认` Claim 的正文并引入原 `source_fact` / `candidate_wording` 中未出现的数字或百分比时，触发 `warning` 提醒核实或同步更新账本（而在 Phase 2 的 AI 改写中则直接触发自动打回重试）。
5. **纸面链接可读性检查（`warning`）**：借助 `inline_markup.py` 解析全部链接，检测可见文本是否为无上下文词（“网站/链接/CODE/PAPER”）或含追踪参数（`utm_*` 等）。
6. **双版口径一致性校验（`warning`，关联 `paired_resume_id` 时触发）**：对齐 ASu `resume-audience.md` 规范，自动核对配对的 `-hr` 初筛版与 `-tech` 技术面版中共有经历的时间、角色名与共用 Claim 的指标口径是否出现矛盾。
7. **草稿导出逃生口与命名后缀**：若用户确实需要导出未完成稿给他人评审，可显式选择“导出草稿版（`mode: "draft"`）”，系统放行但强制在文件名追加 `-DRAFT` 后缀；若简历 `audience` 为 `hr` 或 `tech`，导出文件名自动按 ASu 规范在扩展名前追加 `-hr` 或 `-tech`。

### 9.2 A4 预览打印对齐与页面平衡 QA（实时内置）
- **`classic-18` 打印对齐层**：预览 iframe 在加载只读 `frame/base.css` 后追加工作台自备的 `preview-print-emulation.css`，将画布宽度、边距、字号（`11.5px / 10.5px`）和行距（`1.36 / 1.32`）精确模拟为 `@media print` 真实尺寸，彻底消除原版 `screen` 与 `print` 错位；`asu-default` 原生即为 `210mm × 297mm` 纸张比例，直接加载 `frame/asu/base.css`。
- **实时 DOM 测量**：预览 iframe 内的 `preview_bridge.js` 运行源自 ASu `page-balance-qa.md` 的测量算法：对 `asu` 模板测量每个 `main.sheet`；对 `classic-18` 按真实打印内容高度（`277mm` / centered 变体 `282mm`）或 `.page-break` 分段测量各页占用率与 `overflowPx`。
- **判定阈值**：
  - 单页模式：`82%–96%` 绿色健康；`<82%` 提示“偏空，建议补充细节或调整留白”；`>96%` 或 `overflowPx > 0` 标红提示“页尾拥挤/溢出，建议先精简要点，再开启自动一页收紧”；
  - 双页模式：非末页要求 `88%–98%`，末页 `<70%` 提示“末页偏空，建议合并回单页或重排内容”。

### 9.3 三格式导出实现
1. **自包含 HTML 导出**：
   - 后端将干净内容壳写入临时缓存目录（优先 `E:\Antigravity_Temp\resume_workbench`，不可用时回退系统临时目录）；
   - 对于启用了 `template.fit` 收紧参数的 `classic-18` 模板，在内容壳 `<head>` 末尾注入轻量 `<style data-workbench-fit>` 打印优先级补丁（保证 `tight` 档在 `@media print` 下真正收紧而不是被 `base.css` 原规则反向放宽），全程零修改只读 `frame/base.css`；
   - `asu` 家族调用 `node <ASu脚本>/build-asu-resume.mjs <壳> <输出HTML>`；`classic-18` 家族调用 `node <ASu脚本>/inline-template.mjs <壳> <输出HTML>`；
   - 将实际用到的 `icons/`、`logos/` 与 `media/` 文件拷贝至导出目录相对路径，确保离线双击打开完整可用。
2. **精确 A4 PDF 导出**：
   - 在上述自包含 HTML 生成后，直接调用 `node <ASu脚本>/export-resume-pdf.mjs <输出HTML> --out <输出PDF>`（若 `app_settings` 配了 `browser_path` 则透传 `--browser`）；
   - 记录导出快照（含 `content_hash`）到 `resume_snapshots`，并向前端返回下载链接与文件所在路径。
3. **LaTeX `.tex` 导出（3 套母版全支持）**：
   - 由 `backend/app/services/latex_builder.py` 读取指定母版（`template.tex` / `compact.tex` / `academic.tex`）与 `frame/preamble.tex`；
   - 剔除 `% @@TEMPLATE-ONLY-START@@ ... % @@TEMPLATE-ONLY-END@@` 维护注释；
   - 先用 `inline_markup.py` 解析 `**bold**` / `` `code` `` / `[text](url)`，再对每个纯文本段执行严格 LaTeX 转义（先 `\` → `\textbackslash{}`，再转义 `{ } $ & # % _ ^ ~`），输出 `\textbf{}`、`\texttt{}`、`\href{}`，杜绝 `C++`、`30%`、`snake_case` 编译报错；
   - 检查 `profile.photo` 文件名安全正则 `^[A-Za-z0-9._-]+$`，存在照片时自动打包为 `.zip`（含 `.tex` + 照片文件 + Overleaf XeLaTeX 三步说明 `README-Overleaf.txt`），无照片时直接提供单 `.tex` 下载。

### 9.4 已有 ASu HTML 简历导入器（降低冷启动门槛）
提供 `POST /api/resumes/import-html`：用户上传现有的 ASu 自包含 HTML 简历后，后端用 `BeautifulSoup` 按已知 DOM 结构（`.header-grid` / `.company` / `.project` / `li.nested` 或 `.resume-page`）提取出结构化 Canonical Resume JSON，预览确认后一键导入工作区并可按需自动拆出初始 Claim 存入账本。

---

## 10. AI 编排层设计（Phase 2 · LangGraph + SSE）

Phase 1 无需配置任何 API Key 即可使用全部非 AI 功能；配置任意 OpenAI 兼容模型（Qwen / DeepSeek / OpenAI / Ollama）后解锁以下 3 条 LangGraph 编排链路。

### 10.1 三条核心状态图

```mermaid
flowchart LR
    subgraph G1["1. CommentPolishGraph（批注/单条局部改写）"]
        C1["加载节点原文 + 绑定 Claim 事实与边界 + 批注意见"] --> C2["LLM 生成稳妥版/进取版 + 修改理由"]
        C2 --> C3["确定性审核节点\n比对数字/百分比/强动词是否超出源事实"]
        C3 -->|"检测到疑似捏造且重试 < 2"| C2
        C3 -->|"校验通过"| C4["SSE 推送 Diff 卡片 + 风险提示"]
    end

    subgraph G2["2. JobMatchGraph（JD 匹配与自动挂批注）"]
        M1["拆解 JD 硬门槛/核心职责/加分项"] --> M2["读取账本全部 Claim"]
        M2 --> M3["逐项对齐生成要求—证据矩阵"]
        M3 --> M4["确定性校验：所有 claim_id 必须真实存在\n过滤任何伪精确百分比总分"]
        M4 --> M5["落库报告 + 可选自动向简历画布挂审稿意见"]
    end

    subgraph G3["3. InterviewGraph（SqliteSaver 断点续面）"]
        I1["初始化面试契约与待验证 Claim 队列"] --> I2["选择最高风险 Claim 提出 1 个问题"]
        I2 --> I3["interrupt 等待用户回答\n(状态持久化至 checkpoints.db)"]
        I3 --> I4["评估节点：充分 / 部分 / 明显不懂 / 矛盾"]
        I4 -->|"深挖 / 降阶 / 切下一 Claim"| I2
        I4 -->|"预算耗尽或手动结束"| I5["生成证据复盘 + 写入弱项复练队列"]
    end
```

### 10.2 确定性防捏造校验与隐私脱敏
- **数值防漂移检查**：`CommentPolishGraph` 审核节点提取模型输出中的所有数字与百分比（如 `35%`、`120ms`、`10w+`），逐一核对是否出现在原始 bullet、`source_fact` 或用户本条批注意见中；若出现无中生有的数字，自动打回模型重写并向前端发 `warning` 事件说明。
- **发送前隐私脱敏（默认开启）**：调外部模型 API 前自动将真实姓名、手机、邮箱、微信号映射替换为固定占位符，收到结果后在本地无感还原，避免隐私裸奔。
- **SSE 事件契约**：统一使用 `stage`（当前节点）、`delta`（流式文本）、`warning`（规则拦截告警）、`result`（结构化 JSON 载荷）、`done`、`error` 六类事件。

---

## 11. 后端 API 接口总览

| 分组 | 端点 | 用途 |
| --- | --- | --- |
| **系统与模式** | `GET /api/health`<br>`GET/PUT /api/settings`<br>`POST /api/workspace/switch-mode` | 探测 ASu 资产、Node 与 Edge/Chrome 可用性；读写设置；切换真实库 / Demo 库 |
| **事实账本** | `GET/POST /api/claims`<br>`PUT/DELETE /api/claims/{id}`<br>`GET /api/claims/{id}/references`<br>`POST /api/claims/validate` | 账本 CRUD、反查引用该 Claim 的简历与面试、确定性结构校验 |
| **ASu 导入导出** | `GET /api/io/export-ledger`<br>`POST /api/io/import-ledger`<br>`POST /api/resumes/import-html` | 导入/导出标准 ASu `career-claim-ledger.json`；导入现有 ASu HTML 简历 |
| **模板与静态代理** | `GET /api/templates`<br>`GET /api/assets/asu/{path}`<br>`POST /api/media/upload` | 获取 19 HTML + 3 LaTeX 元数据；只读代理 ASu 共享静态资源；上传证件照与专属 Logo |
| **简历与快照** | `GET/POST /api/resumes`<br>`GET/PUT/DELETE /api/resumes/{id}`<br>`GET/POST /api/resumes/{id}/snapshots`<br>`POST /api/resumes/{id}/snapshots/{sid}/restore`<br>`POST /api/resumes/{id}/snapshots/{sid}/export-pdf` | 简历管理、克隆派生、自动/手动快照、一键回滚及历史快照按需补生成 PDF |
| **画布审稿意见** | `GET/POST /api/resumes/{id}/comments`<br>`PUT/DELETE /api/resumes/{id}/comments/{cid}` | 画布节点批注的增删改、标记解决/忽略、触发系统门禁批注同步 |
| **预览与导出** | `POST /api/resumes/{id}/preview`<br>`POST /api/resumes/{id}/export` | 生成带节点锚点的预览 HTML + 门禁状态；导出 HTML / A4 PDF / LaTeX（`.tex` 或 `.zip`） |
| **JD 匹配** | `GET/POST /api/matches`<br>`PUT/DELETE /api/matches/{id}`<br>`POST /api/matches/{id}/derive-resume` | 匹配报告 CRUD 与一键派生简历版本（附带自动批注） |
| **投递与 Offer** | `GET/POST/PUT/DELETE /api/applications`<br>`POST /api/applications/compare-offers` | 投递漏斗 CRUD（自动冻结简历快照）与多 Offer 加权对照 |
| **AI 编排（Phase 2）** | `POST /api/ai/polish-comment` (SSE)<br>`POST /api/ai/job-match` (SSE)<br>`POST /api/ai/interview/start` (SSE)<br>`POST /api/ai/interview/{sid}/turn` (SSE)<br>`POST /api/ai/interview/{sid}/review` (SSE) | 批注局部改写 Diff、自动 JD 匹配、模拟追问断点会话与复盘 |

---

## 12. 分阶段实施里程碑与验收标准

### Milestone 1：核心工作台 + 全量 19+3 模板 + 画布批注与导出闭环（零 API Key 完整可用）
- **交付内容**：
  1. 后端底座：FastAPI 骨架、SQLite 初始化（WAL + 全业务表 + Demo 虚构库初始化）、ASu 资产静态代理与门禁校验器；
  2. 全量渲染导出引擎：`template_registry.py`（19 HTML + 3 LaTeX）、`AsuAdapter`、`Classic18Adapter`（覆盖 `single / sidebar / two-column / two-page`）、`LatexBuilder`、`export_runner.py`（对接 ASu Node 构建与 CDP PDF 脚本）；
  3. 前端骨架（React 19 + TS + Tailwind + shadcn/ui + Zustand）：**事实账本页** + **简历工作室**（左栏结构化编辑与拖拽排序 + 中栏 1:1 A4 iframe 画布与 `preview_bridge.js` 点选锚点 + 行内编辑 Popover + 悬浮“添加意见”与右栏审稿意见抽屉 + A4 页面平衡实时 QA 条 + 19 套模板选择器 + 一键导出弹窗）；
  4. **ASu JSON 导入/导出** + **现有 ASu HTML 简历解析导入** + **`start.bat` 一键启动脚本**（自动检查 Python/Node/Edge 并打开浏览器）。
- **验收标准**：
  - 双击 `start.bat` 单端口启动并自动打开浏览器，Demo 模式下 19 套 HTML 模板全部可一键切换、无布局错位、无控制台报错；
  - 在画布上点击任意项目要点能弹出浮层，完成行内编辑与添加批注，刷新页面后状态持久化在 SQLite 不丢失；
  - 含 `待确认` Claim 或 `【待补】` 占位符的简历触发正式导出 PDF 时被门禁拦截并在画布标红；确认后成功导出精确 A4、文本可复制的 PDF 与离线可编辑 HTML；
  - 3 套 LaTeX 母版导出产物包含正确转义（验证 `C++`、`30%`、`snake_case`、`A&B`）且无维护注释残留；
  - `C:/Users/36643/.agents/assets/` 全程只读无变更。

### Milestone 2：JD 匹配、版本派生与投递 Offer 闭环
- **交付内容**：
  1. **JD 匹配台**：手工结构化录入/编辑硬性门槛与要求—证据矩阵，支持一键派生岗位简历并将 `表达缺口` 自动挂为新简历画布上的黄色审稿意见；
  2. **简历版本快照中心**：支持查看历史快照列表、差异预览与一键回退；
  3. **投递与 Offer 看板**：漏斗统计、搜索筛选、投递自动冻结快照（可随时预览当时 PDF）、以及多 Offer 加权对比视图（缺失字段显式标 `待确认`）。
- **验收标准**：
  - 可基于同一份账本派生并独立维护多份岗位简历，修改主简历不影响已投递记录里冻结的历史快照；
  - Offer 对比中缺失字段不参与 0 分计算并明确提示影响。

### Milestone 3：LangGraph AI 编排闭环（批注改写 + 自动匹配 + 断点模拟面试）
- **交付内容**：
  1. 设置页配置 OpenAI 兼容端点与模型参数 + 发送前隐私脱敏中间件；
  2. `CommentPolishGraph`：在画布任意批注上点「AI 按此意见改写」，流式呈现稳妥/进取版 Diff，带确定性数字防捏造校验与一键采纳（采纳同时生成快照并关闭批注）；
  3. `JobMatchGraph`：输入 JD 一键流式生成结构化要求—证据矩阵，并支持将发现的表达缺口一键注入目标简历画布批注；
  4. **面试追问室**与 `InterviewGraph`（绑定 `checkpoints.db`）：完整支持 Predict / Grill / Review / Retry 四模式及刷新/重启后端后的断点续面。
- **验收标准**：
  - 针对构造的“模型试图引入无来源百分比”测试用例，确定性校验节点能够捕获并触发重试或输出明确告警；
  - 模拟面试进行到第 2 轮时重启后端并刷新页面，能够从原 Claim 与追问进度无损续面。

---

## 13. 实施约束与交接说明

### 13.1 环境前置条件
- Windows 10/11，已安装 Python 3.11+（推荐 `uv`）、Node.js（支持原生 `fetch`/`WebSocket`，用于 `export-resume-pdf.mjs`）、以及系统 Edge 或 Chrome；
- 本地存在 ASu 资产目录（默认 `C:/Users/36643/.agents/assets/`，可通过 `.env` 的 `ASU_ASSETS_DIR` 覆盖）。

### 13.2 本设计中由方案直接拍板的工程默认值（经独立工程审稿核查补齐）
以下 9 项工程决策已作为最优默认写入正文，如无异议将直接沿用：
1. **双 SQLite 分离**：业务数据存 `workspace/workbench.db`，LangGraph 检查点存 `workspace/checkpoints.db`，避免业务表迁移与 LangGraph 内部表耦合。
2. **临时文件位置**：HTML/PDF 导出中间壳文件优先写入 `E:\Antigravity_Temp\resume_workbench`，不可访问时回退系统临时目录，保持工作区干净。
3. **自动快照触发点与媒体不可变**：每次“采纳 AI 改写 Diff”、“执行正式导出”或“关联投递记录”时自动留存不可变快照；`workspace/media/` 按内容短哈希命名、只增不覆写，确保历史快照永不裂图；投递记录仅同步冻结快照数据（命中同哈希导出则复用 PDF，否则按需补生成），绝不阻塞投递写入。
4. **`classic-18` 打印对齐预览 + `fit` 优先级补丁**：不改动只读 `frame/base.css`，预览态通过 `preview-print-emulation.css` 1:1 对齐 PDF 打印排版，导出态通过 `<style data-workbench-fit>` 修复 `tight` 档在打印态的优先级问题。
5. **超集 `experience` 模型与条目级分页**：`experience[]` 同时支持扁平 `bullets` 与 ASu 嵌套 `sub_projects`（3 级缩进），切至 `classic-18` / LaTeX 自动无损展平；`page_break_before` 支持分区级与条目级分页。
6. **宽进严出的门禁分级**：未绑定 Claim（`claim_id: null`）与手改新增未核实数值默认记为 `warning`（不卡冷启动，可开“严格证据模式”升为 `blocker`）；仅已绑定非 `已确认` 状态 Claim 与模板残余占位符作为正式导出硬 `blocker`。
7. **全分区支持 Claim 绑定**：`education / experience / projects / skills / school / self_evaluation` 统一支持可选 `claim_id`。
8. **受限行内 Markdown 子集**：正文支持 `**bold**`、`` `code` ``、`[label](url)`，由统一 `inline_markup.py` 解析供 HTML、LaTeX 与门禁共用。
9. **基于母本简历派生岗位版本**：`derive-resume` 需指定基础简历 `source_resume_id` 继承个人信息/教育/父级经历外壳，母本未收录的命中 Claim 放入「JD 推荐待插入池」。

### 13.3 留给实施计划（Builder）决定的细节
- 前端具体目录文件拆分、shadcn/ui 组件安装清单与具体 CSS token 色板细节；
- SQLite 具体建表 SQL 语句与轻量版本号迁移脚本（如 `schema_migrations` 表）；
- `import-html` 对非标准手改 HTML 简历的降级兜底解析策略。
