# Resume_Workbench · 项目进度与后续规划

- **更新日期**：2026-12-31
- **当前版本与基线**：`v0.2.1` / `main`（已完成 Apple HIG 双主题重构、品牌更名 `Resume_Workbench`、AI 导入既有简历拆解入库、19 套模板严格单页 A4 适配、标题防断词均衡换行、正文半行告警与画布浮动工具栏就地警告展示）
- **设计基准**：[resume-workbench-design.md](./resume-workbench-design.md) · [2026-12-29-apple-hig-ui-refactor-design.md](./superpowers/specs/2026-12-29-apple-hig-ui-refactor-design.md) · [2026-12-29-ai-resume-import-design.md](./superpowers/specs/2026-12-29-ai-resume-import-design.md)
- **当前验证基线**：后端 `pytest` **174 passed**；前端 `tsc --noEmit` 0 错误、`vitest` **61 passed**、`vite build` 构建成功。

---

## 一、总体进展一览

| 模块 / 阶段 | 对应设计里程碑 | 当前状态 | 核心交付与验证情况 |
| :--- | :--- | :--- | :--- |
| **1. 基础底座与启动脚本** | Milestone 1 | **已完成** | FastAPI + SQLite WAL 双工作区隔离（`workspace/` 与 `workspace_demo/`）、`start.bat` 自动重启旧进程并打开浏览器 |
| **2. 事实账本与 AI 导入拆解** | Milestone 1 + 体验升级 | **已完成** | CRUD、分类/状态/关键词检索、引用雷达反查、ASu JSON 无损导入/导出；新增 **AI 导入既有简历**（支持 PDF / Word 段落+合并表格 / HTML / Markdown / TXT / 粘贴文本，强校验 API 已配置、可逆手机号/邮箱脱敏、数字防漂移核验、重复项检测，以及预览确认后自选「仅拆入事实账本」或「拆入事实账本 + 生成自动绑定 `claim_id` 主简历」） |
| **3. 可视化简历工作室（Studio）** | Milestone 1 + 版式升级 | **已完成** | 三栏拖拽工作台、19 HTML + 3 LaTeX 全接入、**严格单页 A4（`210mm × 297mm`）三档自动收敛与全变体防挤压护栏**、1:1 A4 预览与页面平衡 QA、画布点选行内编辑与批注、双版配对、快照回滚、确定性门禁与导出、ASu HTML 导入 |
| **4. Apple HIG 全站 UI 重构与双主题体系** | 体验升级 | **已完成** | 基于 `dickwu/apple-design-skill` 全站重构：删除旧暗夜/浅紫皮肤，精简为「Apple 清透」（默认）与升级版「护眼简约」双主题（WCAG ≥ 4.5:1 计算验证 + 减弱动态/透明/高对比度支持）；macOS 可折叠 Liquid Glass 侧边栏（工作室自动让位改用悬浮覆盖层）+ 52px 三分区顶栏；统一 Apple 4 角色按钮、`SegmentedControl`、分组设置页与 Liquid Glass 底部悬浮 QA 胶囊 |
| **5. 大模型 API 接入 + 画布 AI 改写** | Milestone 3（前段） | **已完成** | 兼容 Magpie 本地网关与主流 OpenAI 协议、本机回环自动绕过 Windows 系统代理、模型链接与模型分组下拉列表、`.env` 凭据隔离、隐私脱敏、双版 Diff + 确定性数字防捏造自动打回重试 |
| **6. JD 匹配台 + 一键派生岗位简历** | Milestone 2 + 3（中段） | **已完成** | 硬性门槛独立核验、5 态要求—证据矩阵（无伪精确总分）、AI 流式拆解 + 确定性防幻觉校验、双版一键派生、自动挂载 `JD 匹配` 批注、工作室「JD 推荐待插入 Claim 池」 |
| **7. 模拟面试追问室（Interview Grill）** | Milestone 3（后段） | **已完成** | LangGraph `StateGraph` + `AsyncSqliteSaver` 独立 `checkpoints.db` 无损断点续面；Predict / Grill / Review / Retry 四模式、答题结构提示、连续两次无新证据自动止损、无虚构总分复盘与一键推回简历画布批注 |
| **8. 投递进度与多 Offer 决策看板** | Milestone 2（后段） | **已完成** | 7 态投递漏斗 CRUD 与检索；创建/绑定简历自动冻结不可变快照（复用同 `content_hash` 缓存 PDF，支持冻结快照预览与按需补导出 A4 PDF）；5 维度自定义权重多 Offer 对比（缺失维度显式记 `待确认` 并排除出加权分母，输出“选 A 放弃什么 / 选 B 放弃什么”取舍清单、不确定性与谈判要点，并支持一键写回决策结论） |
| **9. 工程收尾与体验打磨** | 工程收尾 | **待执行（下一优先）** | 完整工作区 `.zip` 备份/恢复、前端路由级代码分割优化 |

---

## 二、现在已经做成什么样（已完成模块详述）

### 1. 已打通的核心业务闭环

```mermaid
flowchart LR
    A["事实账本 (/ledger)\n沉淀已确认 Claim 与证据来源"] --> B["JD 匹配台 (/matches)\nAI/手工拆解硬门槛与 5 态矩阵"]
    B -->|"一键派生 (-hr / -tech / 双版)"| C["简历工作室 (/studio)\n命中经历自动置顶 + 表达缺口自动挂批注"]
    C -->|"画布 AI 改写 / 多格式导出"| D["面试追问室 (/interview)\nLangGraph 断点续面 + 风险点推回画布"]
    D -->|"投递冻结不可变快照"| E["投递与 Offer 看板 (/tracker)\n7 态漏斗 + 5 维权重取舍对比"]
```

### 2. 已落地关键模块与代表性提交

1. **底座、渲染与多格式导出（`204df1b` → `18cced2` → `ec593c6`）**
   - 只读复用本机 `~/.agents/assets/` 与 `make-resume/scripts/`，全程零改动母版文件。
   - 支持 **19 套 HTML 模板**（ASu 单栏高密度 + Classic 18 套单栏/侧栏/双栏/双页）与 **3 套 LaTeX 母版**（`template.tex` / `compact.tex` / `academic.tex`，带严格 10 字符转义与 Overleaf `.zip` 自动打包）。
   - 内置 `data-workbench-layout-guard` 与严格单页 A4 自动适配（`data-workbench-one-page-fit`）：修复经典模板长项目副标题挤压标题列、双栏 CSS Grid 行高断层、分栏头/宽头证件照碰撞、现代编号重复 `01`、标签缺省中文冒号及新版 Chromium CSS `zoom` 宽度溢出等问题，确保 19 套模板在预览与 PDF 导出下默认严格锁定 1 张标准 A4 纸（`210mm × 297mm`）。
   - 演示沙盒（`workspace_demo`）预置 6 条虚构 Claim、3 套单页平衡示例简历（填充度 `83%`~`87%`，`0px` 溢出）与 1 条完整 JD 匹配样例（`demo-match-001`）。

2. **品牌、Apple HIG 界面体系与新图标（`97355f8`）**
   - 软件正式命名为 **`Resume_Workbench`** 并替换浅底 macOS 圆角矩形（squircle）弓箭 `B` Logo；全站按 Apple HIG 重构为 Liquid Glass 可折叠分组侧边栏 + **Apple 清透（默认）** 与 **护眼简约** 双主题（WCAG ≥ 4.5:1 计算门禁）。

3. **Magpie / OpenAI 兼容模型接入与防捏造 AI 改写（`f9313c9` → `b8bfab3` → `b31685d` → `c7d8211`）**
   - **安全与体验**：API 凭据仅写入项目根目录本地 `.env`（绝不写入 SQLite、真实模式与演示沙盒通用、重置演示不丢失）；设置页提供分组下拉「模型链接」（内置 Magpie 本地网关 `http://127.0.0.1:3425/v1`、Ollama、LM Studio、DeepSeek、通义千问、OpenAI、智谱、硅基流动、OpenRouter + 历史自定义链接记忆）及「拉取模型列表」下拉选择。
   - **Windows 工程避坑已解决**：回环地址（`127.0.0.1 / localhost / ::1`）强制 `trust_env=False` 绕过 Clash/v2rayN 等系统代理；根地址 404 时自动回退 `/v1`；`start.bat` 启动前自动清理占口旧版 Bow 后端进程，根治刷新后遇到 `405 Method Not Allowed` 的问题。
   - **画布 AI 改写**：支持从右侧批注卡片或画布浮动工具栏触发，流式输出「稳妥版 / 进取版」词级 Diff，内置确定性数字防捏造审核（模型一旦编造新数字自动打回重写，最多 2 次），采纳前自动创建历史快照并解决对应批注。

4. **JD 匹配台与一键派生岗位简历（`6758902`）**
   - 严格遵循 ASu `/job-match` 原则：独立评估硬性门槛、要求—证据矩阵严格限定 5 种状态（`已匹配 / 表达缺口 / 证据不足 / 真实缺口 / 待确认`），坚决不输出伪精确总分。
   - AI 分析内置确定性校验：过滤模型虚构 Claim ID，仅依赖未确认 Claim 的 `已匹配` 行自动降级为 `证据不足`。
   - 一键派生支持单版与 **双版配对（`-hr` + `-tech`）**，不修改母本，自动重排经历/项目、将 `表达缺口` 挂为画布 `JD 匹配` 批注，并在工作室左侧展示 **「JD 推荐待插入 Claim 池」** 一键补入指定项目/实习。

---

## 三、接下来怎么做（后续路线图）

当前数据库表结构（`interview_sessions`、`applications`）已在初始化脚本 [connection.py](../backend/app/db/connection.py) 中预建完成，后续开发**无需破坏性改库**。推荐按以下 3 个阶段稳步推进：

### 阶段 A：模拟面试追问室（Interview Grill）—— 已完成

**目标**：把简历和 JD 匹配中的高风险点直接变成可断点续面的实战模拟面试，帮用户真正吃透每一条写进简历的项目细节。

1. **后端实现**
   - 引入 `langgraph` + `langgraph-checkpoint-sqlite`，将对话状态与追问队列持久化到独立文件 `workspace/checkpoints.db`（演示模式下为 `workspace_demo/checkpoints.db`），避免与业务库迁移耦合。
   - 新增 `backend/app/schemas/interviews.py`、`backend/app/db/repositories/interviews.py`、`backend/app/services/interview_graph.py`、`backend/app/api/interviews.py`：
     - `POST /api/interviews` / `GET /api/interviews` / `GET /api/interviews/{id}`：创建、列出与加载历史面试会话（关联 `resume_id` 与可选 `match_id`）。
     - `POST /api/ai/interview/start`（SSE）：初始化面试契约（轮次、岗位、优先考察 Claim 队列），`predict` 模式直接输出 5 类高概率追问清单（Ownership / Metric / Technical / Architecture / Result）；`grill` / `retry` 模式提出第 1 题并进入 `interrupt` 等待回答。
     - `POST /api/ai/interview/{sid}/turn`（SSE）：接收用户回答，结合对应 Claim 的 `source_fact`、`boundary` 与 `interview_details` 评估掌握度（`已验证 / 部分验证 / 未验证 / 存在矛盾`），动态决定深挖、降阶或切换下一条 Claim。
     - `POST /api/ai/interview/{sid}/review`（SSE）：基于实际问答证据生成复盘报告与薄弱项清单（不给虚构百分制总分），并支持一键发起 `retry` 变体复练与 `POST /api/interviews/{sid}/push-comment` 推回简历画布批注。
2. **前端实现**
   - 顶栏新增 **`面试追问`** 入口（`/interview` 与 `/interview/:sessionId`），预置演示会话 `demo-interview-001`。

---

### 阶段 B：投递进度与多 Offer 决策看板（Tracker & Offer）—— 已完成

**目标**：形成「改简历 → 投递留档 → 跟进推进 → Offer 决策」的完整秋招/实习闭环，确保永远能查到当初投给某家公司的是哪一版简历。

1. **后端实现**
   - 新增 `backend/app/schemas/applications.py`、`backend/app/db/repositories/applications.py`、`backend/app/services/offer_comparator.py`、`backend/app/api/applications.py`：
     - `GET/POST/PUT/DELETE /api/applications`：支持按 7 态状态、公司、岗位筛选与漏斗统计。
     - **投递自动冻结快照**：创建或关联 `resume_id` 时同步写入不可变 `resume_snapshots`（`trigger_type="application"`）；若同 `content_hash` 已有正式导出 PDF 则直接复用 `pdf_path`，否则保持轻量不阻塞，查看历史记录时可通过 `GET /api/resumes/{id}/snapshots/{sid}/preview` 预览冻结 HTML，并按需调用 `POST /api/resumes/{id}/snapshots/{sid}/export-pdf` 补生成并缓存 A4 PDF。
     - `POST /api/applications/compare-offers`：多 Offer 加权对比接口（支持薪资结构、成长空间、团队、稳定性、个人成本 5 维度自定义权重并透明归一化；缺失字段显式记 `待确认` 并排除出加权分母，绝不按 0 分混算，输出“选 A 放弃什么 / 选 B 放弃什么”取舍清单、不确定性与谈判要点）。
2. **前端实现**
   - 顶栏新增 **`投递与 Offer`** 入口（`/tracker`），演示沙盒预置 4 条虚构投递记录（含 2 个可对比 Offer 及对应冻结快照）。
   - `TrackerPage.tsx` 提供顶部 7 态漏斗统计卡片、可检索投递进度表、只读冻结快照预览与按需导出弹窗，以及 **Offer 决策对比视图**（支持权重自定义、五维对照表、待确认提醒与一键将决策结论写回 Offer 记录）。

---

### 阶段 C：工程收尾与体验打磨

1. **Git 分支治理与开源准备**（已完成）：所有核心模块与 Apple HIG UI 重构、AI 导入既有简历均已合并回 `main`，完成全量历史密钥与隐私审计。
2. **数据便携与备份**（待推进）：在「设置」页增加「一键导出完整工作区备份（`.zip`，不含 `.env` 密钥）」与恢复能力，防止本地误删。
3. **前端包体积优化**（待推进）：通过 `React.lazy` 对 `StudioPage`、`MatchesPage`、`InterviewPage`、`TrackerPage` 做路由级按需拆分，加快冷启动首屏速度。

---

## 四、持续遵守的工程约束

- **只读保护**：绝不修改 `~/.agents/assets/` 与只读脚本目录，所有渲染增强均通过工作台自身的注入层完成。
- **隐私与凭据安全**：`.env` 永不提交 Git、API Key 永不入 SQLite；演示数据全程严格虚构（林知远），不混入个人真实隐私。
- **事实优先原则**：AI 仅负责改写润色、结构拆解与追问训练；涉及数字核验、Claim ID 存在性、导出门禁与 Offer 缺项处理一律使用确定性规则兜底。
