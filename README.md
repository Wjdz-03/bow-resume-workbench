<p align="center">
  <img src="docs/screenshots/logo-icon.png" alt="Resume_Workbench Logo" width="88" height="88" />
</p>

<h1 align="center">Resume_Workbench</h1>

<p align="center">
  <strong>开源、本地优先的简历制作工具（AI 简历生成器 / Resume Builder）</strong><br />
  19 套 HTML + 3 套 LaTeX 模板 · 严格单页 A4 PDF 导出 · AI 导入旧简历与润色 · JD 匹配 · 模拟面试 · Offer 对比
</p>

<p align="center">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white" />
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white" />
  <img alt="LangGraph" src="https://img.shields.io/badge/LangGraph-0.3+-1C3C3C?logo=langchain&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white" />
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-WAL-003B57?logo=sqlite&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/License-MIT-0071EC" />
</p>

---

**Resume_Workbench** 是一款**免费开源、数据完全保存在本地的可视化简历制作工具（AI Resume Builder）**。

无需注册账号、无需上传云端——打开浏览器即可**导入已有简历（PDF / Word / HTML / Markdown）、选择 19 套 HTML 或 3 套 LaTeX 模板可视化编辑排版，并一键导出严格单页 A4 的 PDF、可编辑 HTML 与 Overleaf LaTeX 源文件**；同时内置事实账本、JD 岗位匹配、模拟面试追问与多 Offer 决策看板，覆盖从**写简历**到**拿 Offer** 的完整求职流程。

| 1. 导入旧简历 / 建档 | 2. 可视化简历制作与排版 | 3. JD 匹配与双版派生 | 4. 模拟面试追问 | 5. 投递留档与 Offer 对比 |
| :--- | :--- | :--- | :--- | :--- |
| AI 拆解 PDF / Word / MD 到**事实账本**（`/ledger`） | **19 HTML + 3 LaTeX** 模板，严格单页 A4 导出（`/studio`） | 5 态证据矩阵，一键派生 `-hr` / `-tech` 版（`/matches`） | LangGraph 断点续面，风险点推回画布（`/interview`） | 自动冻结投递快照，5 维权重取舍对比（`/tracker`） |

- **开箱即做简历**：不配置大模型也能新建/编辑简历、切换全部模板、导出精确 A4 PDF 与 LaTeX；接入 **Magpie 本地网关**、Ollama 或任意 **OpenAI 兼容接口**即可解锁 AI 导入拆解、画布批注改写、JD 分析与模拟面试。
- **零云端锁定**：全部数据保存在本地 SQLite（WAL），支持 **真实数据** 与 **虚构演示沙盒（林知远）** 一键切换，隐私安全可控。
- **事实优先不编造**：基于 [ASu-skills](https://github.com/Hisn00w/ASu-skills) 事实证据理念与 [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/) 设计规范——拒绝 AI 盲目编数字与伪精确打分，数字核验、Claim ID、导出门禁与 Offer 缺项均由确定性规则兜底。

---

## 核心功能一览

### 1. 事实账本（Claim Ledger）与 AI 导入既有简历
- **唯一事实源**：结构化管理经历源事实（`source_fact`）、对外候选口径（`candidate_wording`）、责任级别、来源凭证、核验状态（`已确认 / 待确认 / 已过期 / 不采用`）、责任边界与面试细节；支持引用雷达反查与 ASu 标准 `career-claim-ledger.json` 无损双向导入导出。
- **AI 导入既有简历拆解**（事实账本 & 简历工作室双入口，需先配置大模型 API）：
  - 支持上传 `.pdf`（可选文字层）、`.docx`（段落、合并单元格与嵌套表格按阅读顺序递归提取）、`.html`、`.md`、`.txt`（UTF-8/GB18030）或直接粘贴全文（单文件 `≤ 5 MB`，纯图片扫描件 PDF 明确提示不支持 OCR）；
  - 通过 SSE 分阶段展示 `提取文本 → 本地脱敏 → AI 拆解 → 校验去重`，支持随时取消；
  - 确定性校验原文数字防漂移（异常自动纠偏重试）、自动比对现有账本查重、拆出条目默认标记为 `待确认`；
  - 同屏预览支持勾选与行内修改（分类、责任级别、核验状态、口径、源事实、个人职责边界、重复项策略），并在底部自主选择 **「仅拆入事实账本」** 或 **「拆入事实账本 + 生成已自动绑定 `claim_id` 的主简历」**（单一 SQLite 事务原子写入并创建初始快照）。

### 2. JD 匹配台与一键派生岗位简历（`/matches`）
- **硬性门槛独立核验 + 5 态证据矩阵**：严格区分 `已匹配 / 表达缺口 / 证据不足 / 真实缺口 / 待确认`，坚决不输出伪精确百分制总分。
- **防幻觉校验**：AI 拆解 JD 时自动过滤编造的 Claim ID，仅依赖未确认 Claim 的匹配行自动降级为 `证据不足`。
- **一键派生双版**：基于母本无损派生通用版、HR 初筛版（`-hr`）、技术面版（`-tech`）或 **双版配对（`-hr` + `-tech`）**，自动按相关性重排项目、将表达缺口挂为画布 `JD 匹配` 批注，未入简历的高匹配 Claim 自动进入工作室左侧 **「JD 推荐待插入 Claim 池」**。

### 3. 三栏可视化简历工作室（`/studio`）
- **19 套 HTML + 3 套 LaTeX 全量模板与严格单页 A4 锁定**：只读复用本地 ASu 模板资产（零改动原母版），19 套 HTML 模板默认均锁定 **1 张标准 A4 纸（`210mm × 297mm`）**；内置全变体排版护栏（长副标题自动双行展开防挤压、双栏独立纵向流式容器、标签自动补齐中文冒号、新版 Chromium `zoom` 宽度修正），当内容超出单页时自动按 **收紧间距 → 收紧行高 → 等比微缩版面** 三档收敛，确保画布预览与导出 HTML/PDF 严格为 1 页 A4（亦可在「排版与分页」一键切回多页自适应）。
- **1:1 A4 预览、QA 测算与点选批注**：隔离 `<iframe>` 实时渲染 + Liquid Glass 底部悬浮 QA 胶囊（实时页数、A4 填充度、单页缩放比例、**正文末行不足半行检测**与溢出预警）；点击画布任意文本弹出浮动工具栏，**直接附带该节点的门禁阻断/告警、未解决批注与半行告警**，支持行内编辑、挂批注、绑定 Claim 或触发 AI 改写。
- **防捏造画布 AI 改写**：流式输出「稳妥版 / 进取版」词级 Diff，内置确定性数字防捏造审核（模型编造新数字自动打回重写，最多 2 次），采纳前自动创建历史快照备份。
- **确定性导出门禁与多格式导出**：自动拦截未确认 Claim 与占位符、校验配对双版时间与岗位口径一致性，支持离线可编辑 HTML、Headless Edge/Chrome 精确 A4 PDF 与 Overleaf XeLaTeX `.tex` / `.zip` 导出（保留 `-DRAFT` 草稿导出通道）。

### 4. 模拟面试追问室（`/interview`）
- 基于 **LangGraph `StateGraph` + `AsyncSqliteSaver`** 将会话状态持久化至独立 `checkpoints.db`，随时中断无损续面。
- 支持 **Predict（高频追问预测）/ Grill（一问一答深挖）/ Review（无虚构总分证据复盘）/ Retry（弱项变体复练）** 四模式；提供答题结构提示、连续无新证据自动止损，并可将高风险薄弱 Claim 一键推回简历画布批注。

### 5. 投递进度与多 Offer 决策看板（`/tracker`）
- **7 态投递漏斗与不可变快照冻结**：创建或绑定简历自动冻结不可变投递快照（复用同 `content_hash` 缓存 PDF，支持随时只读预览当时投出的版本并按需补导出 A4 PDF）。
- **5 维度加权多 Offer 对比**：围绕薪资结构、成长空间、团队、稳定性、个人成本自定义权重并透明归一化；缺失维度显式标为 `待确认` 并排除出加权分母（绝不按 0 分混算），输出“选 A 放弃什么 / 选 B 放弃什么”取舍清单、不确定性与谈薪要点，支持一键写回决策记录。

### 6. Apple HIG 界面体系与双主题（`/settings`）
- 精简内置两套经过 Alpha 混合计算验证（WCAG ≥ 4.5:1）的高对比主题，支持顶栏一键切换与持久记忆：
  - **Apple 清透（默认）**：中性冷白基底、macOS Liquid Glass 可折叠分组侧边栏与高可读分层卡片；
  - **护眼简约**：低蓝光暖米纸色基底，适合长时间撰写与模拟面试。
- 完整支持系统 `prefers-reduced-motion`、`prefers-reduced-transparency` 与 `prefers-contrast` 无障碍偏好。

---

## 界面预览（均使用内置虚构演示数据「林知远」）

### 简历工作室 · Apple 清透 · 三栏实时 A4 预览与悬浮 QA 胶囊
![Resume_Workbench - 简历工作室](docs/screenshots/studio.png)

### 事实账本 · 唯一事实源与 AI 导入既有简历入口
![Resume_Workbench - 事实账本](docs/screenshots/ledger.png)

### JD 匹配台 · 硬性门槛与 5 态要求—证据矩阵
![Resume_Workbench - JD 匹配台](docs/screenshots/matches.png)

### 模拟面试追问室 · 护眼简约主题 · LangGraph 追问实况与证据复盘
![Resume_Workbench - 模拟面试追问室](docs/screenshots/interview.png)

### 投递与 Offer 决策看板 · 7 态漏斗、冻结快照与 5 维权重取舍
![Resume_Workbench - 投递与 Offer 看板](docs/screenshots/tracker.png)

### 设置中心 · macOS 分组设置、大模型 API 接入与环境诊断
![Resume_Workbench - 设置中心](docs/screenshots/settings.png)

---

## 隐私与安全设计

- **凭据完全隔离**：大模型 API Key 仅保存于项目根目录本地 `.env`（已被 `.gitignore` 严格忽略），**绝不写入 SQLite 数据库、绝不提交 Git、接口绝不回传明文 Key**。
- **发送前可逆脱敏**：默认开启 `LLM_REDACT_PII=true`，调用外部/本地大模型前自动将手机号、邮箱（及个人档案姓名/主页）替换为占位符，返回候选与拆解结果后在本地无感还原。
- **本机代理绕过与长耗时容忍**：对 `127.0.0.1` / `localhost` / `::1` 回环地址自动 `trust_env=False` 绕过系统代理，默认模型响应超时 `120s`（可在 `.env` 中通过 `LLM_TIMEOUT_SECONDS` 调整）。
- **只读保护母版**：严格以只读方式复用本地 ASu 模板与构建脚本目录，绝不回写用户母版文件。

---

## 快速开始

### 前置依赖
- **Python 3.11+**（推荐使用 [`uv`](https://docs.astral.sh/uv/)）
- **Node.js 18+**（用于构建前端及运行 ASu HTML/PDF 脚本）
- **Microsoft Edge 或 Google Chrome**（用于无头 CDP 精确 A4 PDF 导出）
- **ASu 模板与脚本资产**：默认只读加载 `~/.agents/assets` 与 `~/.agents/skills/make-resume/scripts`（可在 `.env` 中通过 `ASU_ASSETS_DIR` / `ASU_SKILLS_DIR` 自定义路径）

### Windows 一键启动（推荐）
```powershell
git clone https://github.com/Wjdz-03/bow-resume-workbench.git
cd bow-resume-workbench
copy .env.example .env
```
双击根目录 **`start.bat`**（或在终端执行 `.\start.bat`）：
- 自动初始化 `backend/.venv` 与 `frontend/dist`；
- 启动前平滑重启占口旧版后端进程，就绪后自动打开 `http://127.0.0.1:8765`；
- 顶部导航栏可随时在 **「真实数据」** 与 **「演示沙盒」** 间切换，体验完整示例数据后再切回真实库。

### 前后端热重载开发模式
```powershell
# Windows 一键联动启动
.\dev.bat
```
或手动跨平台启动（Windows / macOS / Linux）：
```bash
# 1. 安装依赖
uv sync --project backend
npm --prefix frontend install

# 2. 启动后端（8765）
backend/.venv/bin/uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --reload

# 3. 启动前端（5173，自动代理 /api）
npm --prefix frontend run dev
```

### 配置大模型 API（以 Magpie 本地网关为例）
1. 进入左侧栏 **「设置」** → **「大模型 API 接入」**；
2. 在 **模型链接** 下拉列表选择 **`Magpie 本地网关 · http://127.0.0.1:3425/v1`**（或 Ollama / DeepSeek / 通义千问 / OpenAI / 智谱 / 硅基流动 / 自定义 `/v1` 中转站）；
3. 本地无鉴权网关可留空 `API Key`，点击 **「拉取模型列表」** 选择模型 → **「测试连通性」** → **「保存模型配置」**（自动写入本地 `.env`）。

---

## 目录结构

```text
Resume_Workbench/
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI 路由（claims, matches, resumes, comments, interviews, applications, templates, ai, system）
│   │   ├── db/             # SQLite WAL 连接与 Repository 层（支持单事务原子提交）
│   │   ├── schemas/        # Pydantic v2 数据契约（Claim / Resume / Import / Match / Interview / Application）
│   │   ├── services/       # 多格式文档提取、AI 拆解入库、HTML/LaTeX 渲染与导出、门禁、AI 改写、JD 派生、LangGraph 面试图、Offer 对比器
│   │   ├── config.py       # 环境变量与跨平台默认路径配置
│   │   └── main.py         # 应用装配与 SPA 静态托管
│   ├── tests/              # pytest 单元测试与端到端测试（174 passed）
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── components/     # AppShell 壳层、Apple HIG 基础件、ResumeImportDialog、Studio 三栏与弹窗组件
│   │   ├── pages/          # Ledger / Matches / Studio / Interview / Tracker / Settings 六大页面
│   │   ├── themes/         # 可扩展主题清单与 Apple 清透 / 护眼简约 CSS 令牌包
│   │   ├── stores/         # Zustand 工作区、工作室与主题状态管理
│   │   ├── lib/            # API/SSE 客户端与 iframe 锚点通信协议
│   │   └── __tests__/      # Vitest + Testing Library 前端与 HIG 对比度测试（61 passed）
│   └── package.json
├── docs/
│   ├── resume-workbench-design.md  # 完整系统架构设计文档
│   ├── PROJECT-PROGRESS.md         # 项目进度与后续规划
│   └── screenshots/                # 演示沙盒界面截图
├── start.bat               # Windows 一键单端口生产启动脚本
├── dev.bat                 # Windows 前后端联动开发脚本
├── .env.example            # 环境变量配置模板
└── LICENSE
```

---

## 测试与校验

```powershell
# 后端全量测试（174 passed, 6 skipped）
backend\.venv\Scripts\python.exe -m pytest backend\tests -q

# 前端类型检查、单元测试（61 passed）与生产构建
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
```

---

## 里程碑与路线图

详细记录见 [docs/PROJECT-PROGRESS.md](docs/PROJECT-PROGRESS.md)：

- [x] **Milestone 1**：事实账本 + 三栏可视化工作室 + 19 HTML / 3 LaTeX 模板 + A4 QA + 确定性门禁与精确导出
- [x] **AI 接入与画布改写**：Magpie / OpenAI 兼容网关配置 + 隐私脱敏 + 双版 Diff 与防捏造自动重试
- [x] **JD 匹配与派生闭环**：独立硬门槛核验 + 5 态证据矩阵 + 一键派生 `-hr`/`-tech` 双版 + 待插入 Claim 池
- [x] **模拟面试追问室**：LangGraph + `checkpoints.db` 断点续面（Predict / Grill / Review / Retry）与风险点推回画布
- [x] **投递与 Offer 看板**：7 态投递漏斗 + 不可变投递快照冻结 + 5 维权重多 Offer 对比与取舍清单
- [x] **Apple HIG 全站 UI 重构**：Liquid Glass 可折叠导航壳层 + 「Apple 清透 / 护眼简约」双主题 WCAG ≥ 4.5:1 体系
- [x] **AI 导入既有简历拆解**：PDF / DOCX（含合并与嵌套表格）/ HTML / MD / TXT 流式拆解 + 原子双模式落库
- [ ] **工程收尾增强**：一键导出/恢复完整工作区 `.zip` 备份（不含 `.env` 密钥）、前端路由级代码分割

---

## 致谢与开源许可

- 简历排版母版与证据账本方法论灵感源自 [ASu-skills](https://github.com/Hisn00w/ASu-skills)（严格以只读方式复用本地资产）。
- UI 交互规范参考 [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/) 与 [apple-design-skill](https://github.com/dickwu/apple-design-skill)。
- 本项目基于 [MIT License](LICENSE) 开源。
