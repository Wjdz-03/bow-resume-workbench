# Bow简历工作台 · 项目进度与后续规划

- **更新日期**：2026-12-29
- **当前基线**：`main` + `feat/interview-grill`（已完成多主题体系、新「弓箭 B」Logo 与 Stage A 模拟面试追问室）
- **设计基准**：[resume-workbench-design.md](./resume-workbench-design.md)
- **当前验证基线**：后端 `pytest` **125 passed**（含 LangGraph `AsyncSqliteSaver` 重启续面、Predict/Grill/Review/Retry 与画布批注反推）；前端 `tsc --noEmit` 0 错误、`vitest` **40 passed**、`vite build` 构建成功。

---

## 一、总体进展一览

| 模块 / 阶段 | 对应设计里程碑 | 当前状态 | 核心交付与验证情况 |
| :--- | :--- | :--- | :--- |
| **1. 基础底座与启动脚本** | Milestone 1 | **已完成** | FastAPI + SQLite WAL 双工作区隔离（`workspace/` 与 `workspace_demo/`）、`start.bat` 自动重启旧进程并打开浏览器 |
| **2. 事实账本（Claim Ledger）** | Milestone 1 | **已完成** | CRUD、分类/状态/关键词检索、引用雷达反查、ASu schema v1 JSON 无损导入/导出 |
| **3. 可视化简历工作室（Studio）** | Milestone 1 | **已完成** | 三栏拖拽工作台、19 HTML + 3 LaTeX 全接入、1:1 A4 预览与页面平衡 QA、画布点选行内编辑与批注、双版配对、快照回滚、确定性门禁与导出、ASu HTML 导入 |
| **4. 品牌与可扩展多主题体系** | 体验升级 | **已完成** | 「Bow简历工作台」新「弓箭 B」Logo 与 favicon、可扩展主题注册表（星夜丝带暗夜 / 护眼简约淡黄 / 星夜浅色）、防刷新闪屏脚本与全站 4 页去硬编码 |
| **5. 大模型 API 接入 + 画布 AI 改写** | Milestone 3（前段） | **已完成** | 兼容 Magpie 本地网关与主流 OpenAI 协议、本机回环自动绕过 Windows 系统代理、模型链接与模型分组下拉列表、`.env` 凭据隔离、隐私脱敏、双版 Diff + 确定性数字防捏造自动打回重试 |
| **6. JD 匹配台 + 一键派生岗位简历** | Milestone 2 + 3（中段） | **已完成** | 硬性门槛独立核验、5 态要求—证据矩阵（无伪精确总分）、AI 流式拆解 + 确定性防幻觉校验、双版一键派生、自动挂载 `JD 匹配` 批注、工作室「JD 推荐待插入 Claim 池」 |
| **7. 模拟面试追问室（Interview Grill）** | Milestone 3（后段） | **已完成** | LangGraph `StateGraph` + `AsyncSqliteSaver` 独立 `checkpoints.db` 无损断点续面；Predict / Grill / Review / Retry 四模式、答题结构提示、连续两次无新证据自动止损、无虚构总分复盘与一键推回简历画布批注 |
| **8. 投递进度与多 Offer 决策看板** | Milestone 2（后段） | **待开发（下一优先）** | 数据库表 `applications` 已建好；待实现投递漏斗、投递自动冻结不可变快照、多 Offer 加权对比视图 |
| **9. 工程收尾与体验打磨** | 工程收尾 | **待执行** | 完整工作区 `.zip` 备份/恢复、前端路由级代码分割优化 |

---

## 二、现在已经做成什么样（已完成模块详述）

### 1. 已打通的核心业务闭环

```mermaid
flowchart LR
    A["事实账本 (/ledger)\n沉淀已确认 Claim 与证据来源"] --> B["JD 匹配台 (/matches)\nAI/手工拆解硬门槛与 5 态矩阵"]
    B -->|"一键派生 (-hr / -tech / 双版)"| C["简历工作室 (/studio)\n命中经历自动置顶 + 表达缺口自动挂批注"]
    C -->|"右侧卡片点「AI 改写」"| D["Magpie / LLM 双版 Diff\n隐私脱敏 + 确定性数字防捏造校验"]
    D -->|"采纳前自动备份快照"| C
    C -->|"确定性门禁通过 + A4 QA 绿标"| E["多格式导出\n离线 HTML / 精确 A4 PDF / Overleaf LaTeX"]
```

### 2. 已落地关键模块与代表性提交

1. **底座、渲染与多格式导出（`204df1b` → `18cced2` → `ec593c6`）**
   - 只读复用本机 `~/.agents/assets/` 与 `make-resume/scripts/`，全程零改动母版文件。
   - 支持 **19 套 HTML 模板**（ASu 单栏高密度 + Classic 18 套单栏/侧栏/双栏/双页）与 **3 套 LaTeX 母版**（`template.tex` / `compact.tex` / `academic.tex`，带严格 10 字符转义与 Overleaf `.zip` 自动打包）。
   - 内置 `data-workbench-layout-guard` 样式护栏，修复 ASu 页眉长标签撞击证件照、Classic 窄栏项目链接折行、深蓝顶栏链接对比度等问题。
   - 演示沙盒（`workspace_demo`）预置 6 条虚构 Claim、3 套单页平衡示例简历（填充度 `83%`~`87%`，`0px` 溢出）与 1 条完整 JD 匹配样例（`demo-match-001`）。

2. **品牌与视觉设计（`21a20ae` → `5c77a43` → `446e0b0`）**
   - 统一升级为 **Bow简历工作台** 暗夜蓝紫 + 粉紫丝带主题（支持顶栏一键切换暗夜/浅色模式），中栏采用蓝图制图垫衬托纯白 A4 实体纸张与底部悬浮 QA/缩放胶囊。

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

### 阶段 A：模拟面试追问室（Interview Grill）—— 推荐下一优先

**目标**：把简历和 JD 匹配中的高风险点直接变成可断点续面的实战模拟面试，帮用户真正吃透每一条写进简历的项目细节。

1. **后端实现**
   - 引入 `langgraph` + `langgraph-checkpoint-sqlite`，将对话状态与追问队列持久化到独立文件 `workspace/checkpoints.db`（演示模式下为 `workspace_demo/checkpoints.db`），避免与业务库迁移耦合。
   - 新增 `backend/app/schemas/interviews.py`、`backend/app/db/repositories/interviews.py`、`backend/app/services/interview_graph.py`、`backend/app/api/interviews.py`：
     - `POST /api/interviews` / `GET /api/interviews` / `GET /api/interviews/{id}`：创建、列出与加载历史面试会话（关联 `resume_id` 与可选 `match_id`）。
     - `POST /api/ai/interview/start`（SSE）：初始化面试契约（轮次、岗位、优先考察 Claim 队列），`predict` 模式直接输出 5 类高概率追问清单（Ownership / Metric / Technical / Architecture / Result）；`grill` / `retry` 模式提出第 1 题并进入 `interrupt` 等待回答。
     - `POST /api/ai/interview/{sid}/turn`（SSE）：接收用户回答，结合对应 Claim 的 `source_fact`、`boundary` 与 `interview_details` 评估掌握度（`已验证 / 部分验证 / 未验证 / 存在矛盾`），动态决定深挖、降阶或切换下一条 Claim。
     - `POST /api/ai/interview/{sid}/review`（SSE）：基于实际问答证据生成复盘报告与薄弱项清单（不给虚构百分制总分），并支持一键发起 `retry` 变体复练。
2. **前端实现**
   - 顶栏新增 **`面试追问`** 入口（`/interview` 与 `/interview/:sessionId`）。
   - `InterviewPage.tsx` 采用双栏布局：左栏一次一问流式问答区 + 模式切换（Predict / Grill / Review / Retry），右栏实时展示本次面试契约与各 Claim 验证状态卡片（点击可查看原事实与边界提示）。
3. **验收标准**
   - 模拟追问进行到第 2 轮时关闭页面或重启后端，重新打开该会话能从原 Claim 队列和进度无损续面；
   - 存在答错或与账本数字矛盾时，右栏准确标出 `存在矛盾` 并在复盘报告给出针对性补强动作。

---

### 阶段 B：投递进度与多 Offer 决策看板（Tracker & Offer）

**目标**：形成「改简历 → 投递留档 → 跟进推进 → Offer 决策」的完整秋招/实习闭环，确保永远能查到当初投给某家公司的是哪一版简历。

1. **后端实现**
   - 新增 `backend/app/schemas/applications.py`、`backend/app/db/repositories/applications.py`、`backend/app/api/applications.py`：
     - `GET/POST/PUT/DELETE /api/applications`：支持按状态、公司、岗位筛选与漏斗统计。
     - **投递自动冻结快照**：创建或关联 `resume_id` 时同步写入不可变 `resume_snapshots`（`trigger_type="application"`）；若同 `content_hash` 已有正式导出 PDF 则直接复用 `pdf_path`，否则保持轻量不阻塞，查看历史记录时再按需调用 `POST /api/resumes/{id}/snapshots/{sid}/export-pdf` 补生成并缓存。
     - `POST /api/applications/compare-offers`：多 Offer 加权对比接口（支持薪资结构、成长空间、团队、稳定性、城市/通勤等自定义维度权重；缺失字段显式记 `待确认` 并排除出加权分母，绝不按 0 分混算，输出“选 A 放弃什么 / 选 B 放弃什么”对照结论）。
2. **前端实现**
   - 顶栏新增 **`投递与 Offer`** 入口（`/tracker`）。
   - `TrackerPage.tsx` 提供顶部漏斗统计卡片（`已投递 / 筛选中 / 测评中 / 面试 / Offer / 拒绝/已结束 / 待确认`）、可检索投递进度表、历史冻结快照预览弹窗，以及 ≥2 个 Offer 时可切换的 **Offer 决策对比视图**。
3. **验收标准**
   - 投递后修改主简历，回到投递记录中查看当时简历快照内容完全不变，且可一键补导出当时的 A4 PDF；
   - Offer 对比中任一维度留空时明确标为 `待确认` 且提示其对决策的影响边界。

---

### 阶段 C：工程收尾、基线合并与体验打磨

1. **Git 分支治理**：在阶段 A 或 B 完成后（也可随时提前执行），将当前已稳定验证的 `feat/milestone-1-core-workbench` 合并回 `main` 并打 `v0.1.0` 标签，后续新模块独立开分支推进。
2. **数据便携与备份**：在「设置」页增加「一键导出完整工作区备份（`.zip`，不含 `.env` 密钥）」与恢复能力，防止本地误删。
3. **前端包体积优化**：目前 `vite build` 提示主 JS 块约 `787 kB`，后续通过 `React.lazy` 对 `StudioPage`、`MatchesPage`、`InterviewPage`、`TrackerPage` 做路由级按需拆分，加快冷启动首屏速度。

---

## 四、持续遵守的工程约束

- **只读保护**：绝不修改 `~/.agents/assets/` 与只读脚本目录，所有渲染增强均通过工作台自身的注入层完成。
- **隐私与凭据安全**：`.env` 永不提交 Git、API Key 永不入 SQLite；演示数据全程严格虚构（林知远），不混入个人真实隐私。
- **事实优先原则**：AI 仅负责改写润色、结构拆解与追问训练；涉及数字核验、Claim ID 存在性、导出门禁与 Offer 缺项处理一律使用确定性规则兜底。
