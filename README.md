# Resume_Workbench

<p align="center">
  <strong>证据驱动的本地可视化简历工作台 · 19 套 HTML + 3 套 LaTeX · JD 智能匹配 · 防捏造 AI 批注改写</strong>
</p>

<p align="center">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white" />
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white" />
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-WAL-003B57?logo=sqlite&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/License-MIT-ec4899" />
</p>

**Resume_Workbench** 是一款基于 [ASu-skills](https://github.com/Hisn00w/ASu-skills) 事实证据理念构建的本地优先（Local-First）可视化求职工作台。它将「事实账本（Claim Ledger）→ JD 匹配与定制派生 → 三栏可视化排版与批注 → 确定性门禁与精确 A4 导出」收拢进同一个浏览器工作台：既可在零 API Key 环境下完整使用，也可一键接入 **Magpie 本地网关** 或任意 **OpenAI 兼容大模型** 解锁防捏造 AI 改写与 JD 智能拆解。

---

## 核心特性

### 1. 事实账本（Claim Ledger）与 AI 既有简历导入
- **证据先行**：结构化维护个人经历事实（`source_fact`）、对外候选口径（`candidate_wording`）、责任级别、来源引用、核验状态（`已确认 / 待确认 / 已过期 / 不采用`）与责任边界。
- **AI 导入既有简历拆解**：在事实账本与简历工作室均支持上传 `.pdf` / `.docx` / `.html` / `.md` / `.txt` 或粘贴既有简历全文（需先配置大模型 API），经本地可逆隐私脱敏、SSE 分阶段拆解、数字防漂移核验与账本查重后，在同屏预览中勾选/微调，自主选择 **「仅拆入事实账本」** 或 **「拆入事实账本 + 同步生成已自动绑定 `claim_id` 的主简历」**（默认标记为 `待确认`，守住事实底线）。
- **引用雷达**：反查每条 Claim 当前被哪几份简历引用，支持与 ASu 标准 `career-claim-ledger.json`（schema v1）无损双向导入导出。

### 2. JD 匹配台与一键派生岗位简历（Job Match & Tailor）
- **5 态要求—证据矩阵**：将目标 JD 拆分为独立的「硬性门槛核验」与「要求—证据矩阵」，严格限定 5 种状态（`已匹配 / 表达缺口 / 证据不足 / 真实缺口 / 待确认`），坚决不输出伪精确百分制总分。
- **确定性防幻觉校验**：接入 AI 流式分析 JD 时，后端自动剔除模型编造的无效 Claim ID，并将仅依赖未确认 Claim 的匹配项自动降级为 `证据不足`。
- **一键派生双版简历**：基于母本无损派生通用版、HR 初筛版（`-hr`）、技术面版（`-tech`）或 **双版配对（`-hr` + `-tech`）**，自动按 JD 权重前置相关项目与经历，并将每条「表达缺口」挂为画布 `JD 匹配` 批注；账本中已确认但母本未收录的命中 Claim 会自动进入工作室左侧 **「JD 推荐待插入 Claim 池」**。

### 3. 三栏可视化简历工作室（Resume Studio）
- **全量 19 HTML + 3 LaTeX 模板**：只读复用本机 ASu 模板资产（零改动原母版），一键在 ASu 单栏高密度、18 套经典单栏/侧栏/双栏/双页 HTML 与 3 套 XeLaTeX 母版之间无损切换。
- **1:1 A4 画布点选与批注**：隔离 `<iframe>` 像素级预览 + 实时 A4 填充度/溢出 QA 测算（绿色健康区 `82%~96%`）；点击画布任意文字可弹出浮动工具栏执行行内编辑、添加审稿意见、核验 Claim 或触发 AI 润色。
- **确定性导出门禁与多格式导出**：自动拦截未确认 Claim 与占位符，核对配对双版（`-hr` / `-tech`）时间与岗位口径一致性，并支持离线可编辑 HTML、Headless Edge/Chrome 精确 A4 PDF 与 Overleaf XeLaTeX `.tex` / `.zip` 导出（保留 `-DRAFT` 草稿导出逃生口与历史快照回滚）。

### 4. Magpie / OpenAI 兼容模型接入与防捏造 AI 改写
- **多端兼容与代理隔离**：原生支持 **Magpie 本地网关**（`http://127.0.0.1:3425/v1`）、Ollama、LM Studio、DeepSeek、通义千问、OpenAI、智谱、硅基流动、OpenRouter 与自定义中转站；对本机回环地址自动绕过 Windows 系统代理，支持一键拉取 `/v1/models` 模型列表与连通性测试。
- **安全与隐私**：API Key 仅保存在项目根目录本地 `.env`（绝不写入 SQLite、不进 Git、不回传明文）；默认开启发送前 PII 脱敏（姓名/手机/邮箱/主页），返回后本地无感还原。
- **确定性数字防捏造审核**：批注 AI 改写流式生成「稳妥版 / 进取版」词级 Diff；若模型引入源事实、原文与批注之外的无来源数字，确定性校验器自动打回重写（最多 2 次），采纳前自动创建历史快照备份。

---

## 界面预览（内置虚构演示沙盒数据）

### 简历工作室 · 三栏实时 A4 预览与批注
![Resume_Workbench - 简历工作室](docs/screenshots/studio.png)

### JD 匹配台 · 硬性门槛与 5 态证据矩阵
![Resume_Workbench - JD 匹配台](docs/screenshots/matches.png)

### 设置中心 · Magpie / OpenAI 兼容模型配置与环境诊断
![Resume_Workbench - 设置中心](docs/screenshots/settings.png)

---

## 系统架构

```mermaid
flowchart LR
    subgraph FE["Frontend · React 19 + TypeScript + Tailwind + shadcn/ui"]
        Ledger["事实账本 (/ledger)"]
        Matches["JD 匹配台 (/matches)"]
        Studio["简历工作室 (/studio)\n3-Pane + A4 iframe 锚点桥 + AI Diff"]
        Settings["设置与模型配置 (/settings)"]
    end

    subgraph BE["Backend · FastAPI (Python 3.11+)"]
        API["REST & SSE API\n/api/claims · /api/matches · /api/resumes · /api/ai"]
        Render["模板渲染与导出管线\nHTML / Edge CDP PDF / XeLaTeX"]
        Gate["确定性门禁与防捏造校验器"]
        LLM["OpenAI-Compatible Client\n(Magpie / Ollama / Cloud)"]
    end

    subgraph Data["Local Storage (Gitignored)"]
        DB["SQLite WAL\nworkspace/workbench.db\nworkspace_demo/workbench.db"]
        Env[".env\nLLM_BASE_URL / LLM_API_KEY / LLM_MODEL"]
        Assets["Read-Only ASu Assets\n~/.agents/assets & skills"]
    end

    FE --> API
    API --> Render
    API --> Gate
    API --> LLM
    API --> DB
    LLM --> Env
    Render -.只读.-> Assets
```

---

## 快速开始（Windows）

### 前置依赖
- **Python 3.11+**（推荐使用 [`uv`](https://docs.astral.sh/uv/) 管理虚拟环境）
- **Node.js 18+**（用于前端构建以及调用 ASu HTML/PDF 构建脚本）
- **Microsoft Edge 或 Google Chrome**（用于无头 CDP 精确 A4 PDF 导出）
- **ASu 模板与脚本资产**：默认读取 `~/.agents/assets` 与 `~/.agents/skills/make-resume/scripts`（可在 `.env` 中通过 `ASU_ASSETS_DIR` / `ASU_SKILLS_DIR` 自定义路径）

### 方式一：一键启动（推荐）
1. 克隆仓库并准备环境变量（可选）：
   ```powershell
   git clone https://github.com/Wjdz-03/bow-resume-workbench.git
   cd bow-resume-workbench
   copy .env.example .env
   ```
2. 双击根目录 **`start.bat`**（或在终端执行 `.\start.bat`）：
   - 首次运行会自动检测并初始化 `backend/.venv` 与 `frontend/dist`；
   - 启动前自动检测并平滑重启占口旧版后端进程，随后自动打开浏览器访问 `http://127.0.0.1:8765`。
3. 顶部导航栏支持在 **「真实数据」** 与 **「演示沙盒」** 间物理隔离切换，体验完整示例数据后再切回真实库录入个人经历。

### 方式二：前后端热重载开发模式
```powershell
.\dev.bat
```
后端监听 `http://127.0.0.1:8765`（`uvicorn --reload`），前端 Vite 监听 `http://127.0.0.1:5173` 并自动代理 `/api`。

### 配置大模型 API（以 Magpie 本地网关为例）
1. 打开 **「设置」** → **「大模型 API 接入」**；
2. 在 **模型链接** 下拉列表中选择 **`Magpie 本地网关 · http://127.0.0.1:3425/v1`**（或选择其他云端接口 / 填入自定义 `/v1` 地址）；
3. 如网关无鉴权可留空 `API Key`，点击 **「拉取模型列表」** 选择模型 → **「测试连通性」** → **「保存模型配置」**（自动写入本地 `.env`）。

---

## 目录结构

```text
bow-resume-workbench/
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI 路由（claims, matches, resumes, comments, templates, ai, system）
│   │   ├── db/             # SQLite WAL 连接与 Repository 层
│   │   ├── schemas/        # Pydantic 数据契约（Claim / Canonical Resume / Match / Comment）
│   │   ├── services/       # HTML/LaTeX 渲染、导出、门禁、AI 改写、JD 匹配与派生引擎
│   │   ├── config.py       # 环境变量与路径配置
│   │   └── main.py         # 应用装配与 SPA 静态托管
│   ├── tests/              # pytest 单元测试与端到端测试（126 tests）
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── components/     # 布局外壳、shadcn/ui 基础件、工作室三栏与弹窗组件
│   │   ├── pages/          # LedgerPage / MatchesPage / StudioPage / SettingsPage
│   │   ├── stores/         # Zustand 工作区与工作室状态管理
│   │   ├── lib/            # API 客户端、SSE 流解析与 iframe 锚点通信协议
│   │   └── __tests__/      # Vitest + Testing Library 前端测试（24 tests）
│   └── package.json
├── docs/
│   ├── resume-workbench-design.md  # 完整系统架构设计文档
│   ├── PROJECT-PROGRESS.md         # 当前阶段进度与后续路线图
│   └── screenshots/                # 演示沙盒界面截图
├── start.bat               # Windows 一键启动脚本（单端口生产托管）
├── dev.bat                 # Windows 前后端联动开发脚本
├── .env.example            # 环境变量配置模板
└── LICENSE
```

---

## 测试与校验

```powershell
# 后端全量测试（126 tests，含真实 HTML / Edge PDF / LaTeX 导出验证）
backend\.venv\Scripts\pytest.exe backend\tests -q -rs

# 前端类型检查、单元测试（24 tests）与生产构建
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
```

---

## 开发路线图

详细进度与后续排期见 [docs/PROJECT-PROGRESS.md](docs/PROJECT-PROGRESS.md)：

- [x] **Milestone 1**：事实账本 + 三栏可视化工作室 + 19 HTML / 3 LaTeX 模板 + A4 QA + 确定性门禁与导出
- [x] **体验与品牌升级**：Bow Midnight-Ribbon 深浅双主题 + 示例模板单页平衡打磨
- [x] **AI 接入（Phase 1）**：Magpie / OpenAI 兼容 API 配置 + 画布批注一键 AI 改写（双版 Diff + 防捏造重试）
- [x] **JD 匹配闭环**：JD 匹配台 + AI 5 态矩阵拆解 + 一键派生双版简历 + 推荐待插入 Claim 池
- [ ] **模拟面试追问室**：LangGraph + `checkpoints.db` 断点续面（Predict / Grill / Review / Retry）
- [ ] **投递与 Offer 看板**：投递漏斗、投递自动冻结不可变快照与多 Offer 加权对比

---

## 致谢与许可

- 简历排版母版与证据账本规范灵感源自 [ASu-skills](https://github.com/Hisn00w/ASu-skills)（本工作台严格以只读方式复用本地资产）。
- 本项目基于 [MIT License](LICENSE) 开源。
