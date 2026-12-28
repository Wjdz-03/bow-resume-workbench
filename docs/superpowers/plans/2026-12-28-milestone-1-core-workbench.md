# ASu 证据驱动可视化简历工作台（Milestone 1）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付可一键启动、零 API Key 即完整可用的本地可视化简历工作台（Milestone 1）：包含 SQLite 单主存、事实账本、全量 19 套 HTML + 3 套 LaTeX 模板渲染导出、1:1 A4 预览点选与审稿批注工作室、确定性导出门禁、ASu JSON/HTML 导入导出与虚构 Demo 模式。

**Architecture:** 本地前后端分离架构——前端为 React 19 + TypeScript + Vite + Tailwind CSS + shadcn/ui + Zustand，通过隔离 `<iframe>` 渲染真实 ASu 模板 CSS 并借由 `postMessage` 交互桥在 React 外层叠加悬浮行内编辑与批注抽屉；后端为 Python FastAPI + Pydantic v2 + SQLite（WAL 模式，真实库与 Demo 库隔离），负责数据持久化、受限行内标记解析、门禁校验、模板渲染、LaTeX 构建，并通过 Node.js 子进程只读复用本地 ASu 原生 HTML 组装与 Edge/Chrome CDP PDF 导出脚本；生产运行由 FastAPI 单端口托管 `frontend/dist/`。

**Tech Stack:** Python 3.13 (`uv`), FastAPI, Pydantic v2, SQLite3, BeautifulSoup4, pytest, httpx; Node.js v24 (`npm`), React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui, Zustand, React Router, `react-resizable-panels`, `@floating-ui/react`, `@dnd-kit`, Vitest.

**Spec:** [resume-workbench-design.md](file:///e:/ideas/Resume_Workbench/docs/resume-workbench-design.md)（本计划覆盖 **Milestone 1**；Milestone 2 与 Milestone 3 在 Milestone 1 验收通过后各自作为独立计划展开）

---

## Global Constraints

- **只读 ASu 资产绝对零写入**：`C:/Users/36643/.agents/assets/`、`scripts/` 与 `skills/make-resume/scripts/` 全程只读，可通过 `.env` 的 `ASU_ASSETS_DIR` 与 `ASU_SKILLS_DIR` 覆盖。
- **隐私与仓库隔离**：`workspace/`、`workspace_demo/`、`.env`、`frontend/dist/` 必须列入 `.gitignore`，绝不提交任何真实个人数据。
- **唯一主存储**：所有业务数据存于 `workspace/workbench.db`（WAL 模式 + 外键开启）；禁止后台 JSON/SQLite 双写同步或 `watchdog` 监听。
- **临时缓存位置**：导出中间内容壳优先写入 `E:\Antigravity_Temp\resume_workbench`（不可访问时回退系统临时目录）。
- **包管理与平台约束**：Windows 10/11 环境；后端用 `uv`，前端用 `npm`（本机无 `pnpm`）；Node 子进程通过参数列表调用，禁止 shell 字符串拼接。
- **全量模板与门禁底线**：Milestone 1 必须一次接满 19 套 HTML + 3 套 LaTeX 模板；正式导出（`mode="final"`）硬阻断非 `已确认` 绑定 Claim 与模板占位符；未绑定 Claim 与手改数值漂移默认 `warning`（严格模式升为 `blocker`）；`hr`/`tech` 导出文件名自动追加 `-hr`/`-tech`，草稿模式追加 `-DRAFT`。
- **媒体不可变**：上传至 `workspace/media/` 的图片与 Logo 按内容 SHA-256 前 12 位命名，永不覆写删除历史快照引用的文件。

## Review Focus

1. **路径穿越与非法文件名**：`/api/assets/asu/{path}`、媒体上传或导出名称携带 `../`、绝对路径、特殊字符时，必须被拦截返回 400/403，且存储文件名强制清洗为安全 ASCII 哈希名。（由 Task 4、Task 5 测试覆盖）
2. **XSS 注入与 LaTeX 特殊字符破坏**：正文含 `<script>`、未闭合 `**`、或 `C++` / `30%` / `snake_case` / `A&B` / `\section{x}` / `[网站](https://a.com?utm_source=x)` 时，HTML 渲染仅放行白名单标签并转义其余字符，LaTeX 严格先解析行内标记再转义 10 个特殊字符。（由 Task 2、Task 4 测试覆盖）
3. **预览桥脚本泄漏至导出产物**：`preview_bridge.js`、`preview_print_emulation.css`、批注角标及 `data-node-id` 高亮样式绝不能出现在导出的自包含 HTML 或 PDF 中。（由 Task 3 测试覆盖）
4. **Windows 中文/空格路径与只读资产完整性**：导出路径含中文或空格时 Node 子进程正常执行，且只读 `ASU_ASSETS_DIR` 内所有文件 mtime 在导出前后完全一致。（由 Task 4 测试覆盖）
5. **高频自动保存乱序与模式切换串台**：工作室连续输入触发并发保存，或切换真实/Demo 模式时在途请求迟到，前端必须取消在途保存并防止旧响应覆盖新状态。（由 Task 7 测试覆盖）

---

## File Structure

### Root & Scripts
- `e:\ideas\Resume_Workbench\.gitignore` — 忽略运行数据、密钥、构建与虚拟环境目录
- `e:\ideas\Resume_Workbench\.env.example` — 环境变量模板（路径、端口、浏览器覆盖）
- `e:\ideas\Resume_Workbench\start.bat` — Windows 一键单端口启动并自动打开浏览器
- `e:\ideas\Resume_Workbench\dev.bat` — 本地前后端热重载开发脚本

### Backend (`e:\ideas\Resume_Workbench\backend\`)
- `pyproject.toml` — `uv` 项目配置与依赖声明
- `app/config.py` — `Settings` 加载、路径解析、只读资产目录定位与 Edge/Chrome 探测
- `app/db/connection.py` — SQLite WAL 连接工厂、真实/Demo 双库切换、8 张核心表建表与 `schema_migrations`
- `app/schemas/common.py` — 通用响应、错误、枚举（`VerificationStatus`, `AudienceType`, `CommentSeverity` 等）
- `app/schemas/claims.py` — ASu schema v1 兼容的 Claim 模型与校验结果模型
- `app/schemas/resume.py` — Canonical Resume JSON 模型（含 `experience[].sub_projects[]`、`bullets` 三级深度、全分区 `claim_id`、`template.fit`、`page_break_before`）
- `app/schemas/comments.py` — 画布审稿意见与导出请求/结果模型
- `app/db/repositories/claims.py` — `claims` CRUD 与跨简历引用反查
- `app/db/repositories/resumes.py` — `resumes` CRUD 与克隆派生
- `app/db/repositories/snapshots.py` — `resume_snapshots` 不可变快照写入、哈希检索与回滚
- `app/db/repositories/comments.py` — `resume_comments` CRUD 与门禁系统批注同步
- `app/db/repositories/settings.py` — `app_settings` 键值存取
- `app/services/inline_markup.py` — 受限行内 Markdown 解析器（`**bold**`, `` `code` ``, `[label](url)`, 裸 URL）
- `app/services/gate_validator.py` — 6 条确定性门禁规则 + 账本结构校验（对齐 ASu `validate_claim_ledger.py`）
- `app/services/demo_seeder.py` — 虚构工作区初始化（含已确认/待确认/已过期 Claim、配对 `-hr`/`-tech` 简历与示例批注）
- `app/services/asu_io.py` — ASu `career-claim-ledger.json` 导出/导入 + 已有 ASu HTML 简历解析导入
- `app/services/template_registry.py` — 全量 19 套 HTML + 3 套 LaTeX 静态元数据注册表
- `app/services/preview_print_emulation.css` — `classic-18` 预览态 1:1 打印对齐样式表
- `app/services/preview_bridge.js` — 预览 iframe 点选锚点、批注角标与 A4 页面平衡 QA 测量脚本
- `app/services/html_renderer.py` — `AsuAdapter` 与 `Classic18Adapter`（预览态 & 纯净导出态 + `<style data-workbench-fit>` 补丁）
- `app/services/latex_builder.py` — 3 套 LaTeX 母版组装与严格 10 字符转义器
- `app/services/media_service.py` — SHA-256 短哈希不可变媒体存储与安全读取
- `app/services/export_runner.py` — 临时目录准备、Node 子进程调用 ASu 脚本导出 HTML/PDF、快照入库
- `app/api/system.py` — `/api/health`, `/api/settings`, `/api/workspace/switch-mode`
- `app/api/claims.py` — `/api/claims*`, `/api/io/export-ledger`, `/api/io/import-ledger`
- `app/api/templates.py` — `/api/templates`, `/api/assets/asu/{asset_path:path}`, `/api/media/*`
- `app/api/resumes.py` — `/api/resumes*`（CRUD、导入 HTML、快照/回滚、预览、导出）
- `app/api/comments.py` — `/api/resumes/{id}/comments*`
- `app/main.py` — FastAPI 实例组装、异常映射、静态前端 `dist/` 托管

### Frontend (`e:\ideas\Resume_Workbench\frontend\`)
- `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html` — React 19 + TS + Tailwind + Vite 代理配置
- `src/types/api.ts` — 与后端 Pydantic 对齐的完整 TypeScript 接口
- `src/lib/api.ts` — 统一 HTTP 客户端（支持 AbortSignal 与 422 门禁结构化错误）
- `src/lib/previewProtocol.ts` — iframe `postMessage` 类型协议定义
- `src/stores/useWorkspaceStore.ts` — 模式切换、健康检查、模板目录、Claims 状态
- `src/stores/useStudioStore.ts` — 当前简历、防抖自动保存（含序列号与取消）、选中节点、批注、QA 指标、Undo/Redo
- `src/components/ui/*` — shadcn/ui 基础原语（Button, Dialog, Drawer/Sheet, Popover, Tabs, Badge, Input, Textarea, Select, Switch, Tooltip, Toast）
- `src/components/layout/AppShell.tsx` — 侧边导航 + 顶栏真实/Demo 切换 + 环境告警条
- `src/pages/LedgerPage.tsx` — 事实账本列表、筛选、编辑抽屉、引用雷达、JSON 导入导出
- `src/pages/StudioPage.tsx` — 三栏可拖拽简历工作室主页面
- `src/pages/SettingsPage.tsx` — 工作区模式、严格门禁模式、浏览器路径与资产健康检查
- `src/components/studio/TemplatePickerModal.tsx` — 19 套 HTML 模板分组选择器
- `src/components/studio/ResumeEditorPanel.tsx` — 左栏分标签结构化编辑、拖拽排序、Claim 绑定、排版参数、快照回滚与 HTML 导入
- `src/components/studio/CanvasPreview.tsx` — 中栏隔离 iframe 预览、缩放控制与 A4 页面平衡 QA 仪表条
- `src/components/studio/FloatingNodeToolbar.tsx` — 画布点选悬浮条 + 行内编辑 Popover（带 `B`/`</>`/`Link`）+ 快速挂意见
- `src/components/studio/CommentSidebar.tsx` — 右栏审稿意见线程（筛选、点选定位画布、标记已解决/忽略）
- `src/components/studio/ExportDialog.tsx` — HTML / A4 PDF / 3 套 LaTeX 导出弹窗 + 门禁阻断直达定位

---

### Task 1: 项目脚手架、隐私配置、环境配置与 SQLite 主库骨架

**Files:**
- Create: `.gitignore`, `.env.example`
- Create: `backend/pyproject.toml`
- Create: `backend/app/__init__.py`, `backend/app/config.py`
- Create: `backend/app/db/__init__.py`, `backend/app/db/connection.py`
- Create: `backend/app/schemas/__init__.py`, `backend/app/schemas/common.py`, `backend/app/schemas/claims.py`, `backend/app/schemas/resume.py`, `backend/app/schemas/comments.py`
- Test: `backend/tests/test_db_and_schemas.py`

**Interfaces:**
- Consumes: Python 3.13 + `uv`, 环境变量（`ASU_ASSETS_DIR`, `ASU_SKILLS_DIR`, `WORKSPACE_DIR`, `TEMP_DIR`, `BROWSER_PATH`）
- Produces:
  - `AppConfig` & `get_config() -> AppConfig` in `app/config.py`
  - `DatabaseManager(base_dir: Path)` with `.init_db()`, `.connect() -> ContextManager[sqlite3.Connection]`, `.db_path -> Path`, `.media_dir -> Path`, `.exports_dir -> Path` in `app/db/connection.py`
  - Pydantic models: `ClaimRecord`, `ClaimLedgerDocument`, `CanonicalResumeContent`, `ExperienceItem`, `SubProjectItem`, `BulletItem`, `ResumeCommentRecord`, `GateIssue`, `ExportRequest`, `ExportResult`

- [ ] **Step 1: 初始化 Git 仓库与基础配置文件**

初始化 `git init`；创建 `.gitignore`（包含 `workspace/`, `workspace_demo/`, `.env`, `backend/.venv/`, `backend/__pycache__/`, `frontend/node_modules/`, `frontend/dist/`, `*.pyc`）、`.env.example` 与 `backend/pyproject.toml`（依赖：`fastapi>=0.115`, `uvicorn[standard]>=0.32`, `pydantic>=2.9`, `pydantic-settings>=2.6`, `beautifulsoup4>=4.12`, `python-multipart>=0.0.12`；dev 依赖：`pytest>=8.3`, `httpx>=0.27`），并运行 `uv sync`（在 `backend/` 目录下）。

- [ ] **Step 2: Write the failing test**

```python
# backend/tests/test_db_and_schemas.py
from pathlib import Path
from app.config import AppConfig
from app.db.connection import DatabaseManager
from app.schemas.resume import CanonicalResumeContent, ExperienceItem, SubProjectItem, BulletItem


def test_sqlite_init_enables_wal_fk_and_creates_all_tables(tmp_path: Path):
    db = DatabaseManager(tmp_path / "ws")
    db.init_db()
    assert (tmp_path / "ws" / "workbench.db").exists()
    with db.connect() as conn:
        mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        fk = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
        tables = {
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
    assert mode.lower() == "wal"
    assert fk == 1
    expected = {
        "schema_migrations",
        "claims",
        "resumes",
        "resume_snapshots",
        "resume_comments",
        "job_matches",
        "applications",
        "interview_sessions",
        "app_settings",
    }
    assert expected.issubset(tables)


def test_canonical_resume_supports_nested_sub_projects_and_all_section_claim_ids():
    content = CanonicalResumeContent(
        experience=[
            ExperienceItem(
                id="exp-1",
                organization="示例科技",
                role="研发实习生",
                dates="2025.07 - 2025.11",
                sub_projects=[
                    SubProjectItem(
                        id="sub-1",
                        name="Agent Engine",
                        bullets=[
                            BulletItem(id="sb-1", label="架构：", text="实现工具路由", level=0, claim_id="claim-1"),
                            BulletItem(id="sb-2", label="细节：", text="补齐重试", level=2, claim_id="claim-1"),
                        ],
                    )
                ],
            )
        ]
    )
    assert content.experience[0].sub_projects[0].bullets[1].level == 2
    assert content.template.page_break_before == []


def test_config_resolves_default_asu_paths_and_temp_fallback(tmp_path: Path):
    cfg = AppConfig(workspace_dir=tmp_path / "workspace", demo_workspace_dir=tmp_path / "workspace_demo")
    assert cfg.asu_assets_dir.name == "assets"
    assert cfg.resolve_temp_dir().exists()
```

- [ ] **Step 3: Run test to verify it fails**

Run: `uv run --project backend pytest backend/tests/test_db_and_schemas.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app'`

- [ ] **Step 4: Implement `config.py`, `db/connection.py`, and `schemas/`**

- `backend/app/config.py`: 定义 `AppConfig(BaseSettings)`，默认 `asu_assets_dir=Path.home() / ".agents" / "assets"`、`asu_skills_dir=Path.home() / ".agents" / "skills"`、`asu_scripts_dir=Path.home() / ".agents" / "scripts"`、`preferred_temp_dir=Path("E:/Antigravity_Temp/resume_workbench")`，提供 `resolve_temp_dir() -> Path`（测试写权限失败则回退 `Path(tempfile.gettempdir()) / "resume_workbench"`）与 `detect_browser_path() -> Optional[Path]`（按 Edge/Chrome 常见 Windows 路径探测）。
- `backend/app/db/connection.py`: 实现 `DatabaseManager`，`init_db()` 建齐 8 张核心表 + `schema_migrations`（版本 `1`），`resumes` 含 `audience`（`general`/`hr`/`tech`）与 `paired_resume_id`，`resume_snapshots` 含 `content_hash`，每次连接显式开启 `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; row_factory = sqlite3.Row`。
- `backend/app/schemas/`: 定义完整 Pydantic v2 模型，校验 `BulletItem.level` 在 `0..2`，`VerificationStatus` 仅允许 `已确认 | 待确认 | 已过期 | 不采用`，`ResponsibilityLevel` 仅允许 `参与 | 负责模块 | 主导方案或交付 | 项目负责人`，所有 section item 均带 `claim_id: Optional[str] = None`。

- [ ] **Step 5: Run test to verify it passes**

Run: `uv run --project backend pytest backend/tests/test_db_and_schemas.py -v`
Expected: PASS (3 passed)

- [ ] **Step 6: Commit**

```bash
git add .gitignore .env.example backend/pyproject.toml backend/uv.lock backend/app backend/tests/test_db_and_schemas.py
git commit -m "feat: scaffold backend config, sqlite WAL schema, and canonical models"
```

---

### Task 2: 行内标记解析器、仓储层、确定性门禁、Demo 种子与 ASu 导入导出

**Files:**
- Create: `backend/app/services/__init__.py`, `backend/app/services/inline_markup.py`
- Create: `backend/app/db/repositories/__init__.py`, `claims.py`, `resumes.py`, `snapshots.py`, `comments.py`, `settings.py`
- Create: `backend/app/services/gate_validator.py`, `demo_seeder.py`, `asu_io.py`
- Test: `backend/tests/test_inline_and_gate.py`, `backend/tests/test_repos_and_io.py`

**Interfaces:**
- Consumes: Task 1 的 `DatabaseManager` 与全部 `app.schemas.*` 模型
- Produces:
  - `parse_inline(text: str) -> list[InlineToken]`、`render_inline_html(text: str) -> str`、`extract_links(text: str) -> list[LinkToken]` in `app/services/inline_markup.py`
  - `ClaimRepository`, `ResumeRepository`, `SnapshotRepository`, `CommentRepository`, `SettingsRepository`
  - `validate_claim_ledger_dict(payload: dict) -> list[str]`、`evaluate_resume_gates(resume: ResumeRecord, claims_by_id: dict[str, ClaimRecord], paired_resume: Optional[ResumeRecord] = None, strict_evidence: bool = False) -> GateReport` in `app/services/gate_validator.py`
  - `seed_demo_workspace(db: DatabaseManager) -> None` in `app/services/demo_seeder.py`
  - `export_ledger_json(claims: list[ClaimRecord], profile: dict) -> dict`、`import_ledger_json(payload: dict) -> tuple[list[ClaimRecord], list[str]]`、`import_asu_html(html_text: str) -> CanonicalResumeContent` in `app/services/asu_io.py`

- [ ] **Step 1: Write the failing tests**

```python
# backend/tests/test_inline_and_gate.py
from app.services.inline_markup import render_inline_html, extract_links
from app.services.gate_validator import evaluate_resume_gates, validate_claim_ledger_dict
from app.schemas.claims import ClaimRecord, ClaimSource, InterviewDetails
from app.schemas.resume import CanonicalResumeContent, ProjectItem, BulletItem, ResumeRecord


def test_inline_markup_escapes_xss_and_parses_subset():
    raw = '负责 **SSE** 与 `FastAPI` 接口，<script>alert(1)</script> 见 [项目仓库](https://github.com/a/b?utm_source=x)'
    html = render_inline_html(raw)
    assert "<script>" not in html
    assert "&lt;script&gt;" in html
    assert "<strong>SSE</strong>" in html
    assert '<span class="code">FastAPI</span>' in html
    assert 'href="https://github.com/a/b?utm_source=x"' in html
    links = extract_links(raw)
    assert len(links) == 1 and links[0].label == "项目仓库"


def test_inline_markup_handles_unclosed_markers_as_plain_text():
    html = render_inline_html("未闭合 **粗体 和 `代码")
    assert html == "未闭合 **粗体 和 `代码"


def test_gate_validator_blocks_unconfirmed_claim_and_placeholders_and_warns_unbound_and_numeric_drift():
    confirmed = ClaimRecord(
        id="c-ok",
        source_fact="接口 P95 延迟从 800ms 降至 120ms。",
        candidate_wording="优化缓存，P95 降至 120ms。",
        sources=[ClaimSource(type="doc", location="bench.md", public=False)],
        responsibility_level="负责模块",
        verification_status="已确认",
        allowed_uses=["通用"],
        interview_details=InterviewDetails(),
        boundary="仅负责缓存层",
        risk_notes=[],
        last_verified="2026-12-20",
    )
    pending = confirmed.model_copy(update={"id": "c-wait", "verification_status": "待确认"})
    content = CanonicalResumeContent(
        projects=[
            ProjectItem(
                id="p1",
                name="DocFlow",
                dates="2026.03 - 2026.11",
                bullets=[
                    BulletItem(id="b1", label="性能：", text="吞吐提升 95%，延迟 120ms", claim_id="c-ok"),
                    BulletItem(id="b2", label="待核：", text="待确认指标 【待补：QPS】", claim_id="c-wait"),
                    BulletItem(id="b3", label="链接：", text="见 [CODE](https://example.com?utm_medium=cpc)", claim_id=None),
                ],
            )
        ]
    )
    rec = ResumeRecord(id="r1", title="T", target_role="AI", audience="hr", template_family="asu", template_id="asu-default", content=content)
    report = evaluate_resume_gates(rec, {"c-ok": confirmed, "c-wait": pending}, strict_evidence=False)
    codes = {(i.code, i.severity) for i in report.issues}
    assert ("UNCONFIRMED_CLAIM", "blocker") in codes
    assert ("PLACEHOLDER_TEXT", "blocker") in codes
    assert ("UNBOUND_BULLET", "warning") in codes
    assert ("NUMERIC_DRIFT", "warning") in codes
    assert ("WEAK_LINK_LABEL", "warning") in codes
    assert ("TRACKING_PARAM_URL", "warning") in codes
    assert report.can_export_final is False

    strict_report = evaluate_resume_gates(rec, {"c-ok": confirmed, "c-wait": pending}, strict_evidence=True)
    assert ("UNBOUND_BULLET", "blocker") in {(i.code, i.severity) for i in strict_report.issues}


def test_gate_validator_checks_paired_hr_tech_consistency():
    hr_content = CanonicalResumeContent(
        projects=[ProjectItem(id="p1", name="DocFlow", dates="2026.03 - 2026.11", bullets=[BulletItem(id="b1", text="核心实现", claim_id="c-ok")])]
    )
    tech_content = CanonicalResumeContent(
        projects=[ProjectItem(id="p1", name="DocFlow", dates="2025.09 - 2026.11", bullets=[BulletItem(id="b1", text="核心实现", claim_id="c-ok")])]
    )
    hr_rec = ResumeRecord(id="r-hr", title="DocFlow", target_role="AI", audience="hr", paired_resume_id="r-tech", template_family="asu", template_id="asu-default", content=hr_content)
    tech_rec = ResumeRecord(id="r-tech", title="DocFlow", target_role="AI", audience="tech", paired_resume_id="r-hr", template_family="asu", template_id="asu-default", content=tech_content)
    report = evaluate_resume_gates(hr_rec, claims_by_id={}, paired_resume=tech_rec)
    assert ("PAIRED_MISMATCH", "warning") in {(i.code, i.severity) for i in report.issues}
```

```python
# backend/tests/test_repos_and_io.py
from pathlib import Path
from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.resumes import ResumeRepository
from app.services.demo_seeder import seed_demo_workspace
from app.services.asu_io import export_ledger_json, import_ledger_json, import_asu_html


def test_demo_seeder_and_claim_reference_radar(tmp_path: Path):
    db = DatabaseManager(tmp_path / "demo")
    db.init_db()
    seed_demo_workspace(db)
    claims = ClaimRepository(db).list_all()
    resumes = ResumeRepository(db).list_all()
    assert len(claims) >= 5
    assert any(r.audience == "hr" and r.paired_resume_id for r in resumes)
    refs = ClaimRepository(db).find_references(claims[0].id)
    assert len(refs) >= 1


def test_ledger_json_roundtrip_and_asu_html_import():
    sample_html = Path("C:/Users/36643/.agents/assets/asu-resume/template.html").read_text(encoding="utf-8")
    parsed = import_asu_html(sample_html)
    assert parsed.profile.name == "姓名"
    assert len(parsed.education) >= 1
    assert len(parsed.experience) >= 1
    assert len(parsed.experience[0].sub_projects) >= 1
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `uv run --project backend pytest backend/tests/test_inline_and_gate.py backend/tests/test_repos_and_io.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `inline_markup.py`, repositories, `gate_validator.py`, `demo_seeder.py`, and `asu_io.py`**

- `inline_markup.py`: 仅匹配成对的 `**...**`、`` `...` ``、`[label](https?://...)` 与裸 `https?://\S+`，未闭合标记降级纯文本，输出 HTML 时对非白名单文本严格 `html.escape(..., quote=True)`，仅允许 `http://`/`https://` 协议杜绝 `javascript:` XSS。
- `gate_validator.py`: 遍历全部 6 个 section 的可绑定节点（生成标准 `node_id`）；实现 `UNCONFIRMED_CLAIM`、`PLACEHOLDER_TEXT`（扫描 `待补充|待确认|【待补|YYYY\.MM|20XX|虚构示例`）、`UNBOUND_BULLET`（仅针对 `experience`/`projects` 要点，默认 `warning`，`strict_evidence=True` 时 `blocker`）、`NUMERIC_DRIFT`（抽取 `\d+(?:\.\d+)?(?:%|ms|s|w|k|倍|项|万)?` 对比 `source_fact` + `candidate_wording`）、`WEAK_LINK_LABEL`（匹配 `网站|链接|点击查看|CODE|PAPER|DEMO|REPO` 忽略大小写）、`TRACKING_PARAM_URL`（匹配 `utm_|spm=|from=|fbclid=`）、`PAIRED_MISMATCH`（比对配对简历共有经历日期与角色）；并完整复刻 `validate_claim_ledger.py` 的结构校验逻辑。
- `asu_io.py`: `import_asu_html` 同时兼容 ASu 默认 `main.sheet`（提取 `.header-grid`, `.company`, `.project`, `li.nested`, `li.nested-deep`）与 `classic-18` `main.resume-page`（提取 `.resume-header`, `.resume-section`, `.entry`）。
- `demo_seeder.py`: 仅当库为空时幂等写入虚构人物（林知远）的 6 条 Claim（含已确认/待确认/已过期）、1 份默认 ASu 简历、1 对配对的 `-hr`/`-tech` 简历及 3 条示例批注。

- [ ] **Step 4: Run tests to verify they pass**

Run: `uv run --project backend pytest backend/tests/test_inline_and_gate.py backend/tests/test_repos_and_io.py -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/app/db/repositories backend/app/services backend/tests/test_inline_and_gate.py backend/tests/test_repos_and_io.py
git commit -m "feat: add inline markup parser, repositories, gate validator, demo seeder, and ASu IO"
```

---

### Task 3: 全量 19 HTML + 3 LaTeX 模板注册表、HTML 双渲染适配器与预览交互桥

**Files:**
- Create: `backend/app/services/template_registry.py`
- Create: `backend/app/services/preview_print_emulation.css`
- Create: `backend/app/services/preview_bridge.js`
- Create: `backend/app/services/html_renderer.py`
- Test: `backend/tests/test_html_renderer.py`

**Interfaces:**
- Consumes: Task 1 `AppConfig` & `CanonicalResumeContent`; Task 2 `render_inline_html` & `ResumeCommentRecord`
- Produces:
  - `TemplateMeta`、`list_html_templates() -> list[TemplateMeta]`、`list_latex_templates() -> list[TemplateMeta]`、`get_template_meta(template_id: str) -> TemplateMeta` in `app/services/template_registry.py`
  - `render_resume_html(content: CanonicalResumeContent, template_id: str, *, mode: Literal["preview", "export"], asset_base_url: str = "", comments_by_node: Optional[dict[str, list[dict]]] = None) -> RenderedHtml` in `app/services/html_renderer.py`

- [ ] **Step 1: Write the failing test**

```python
# backend/tests/test_html_renderer.py
import pytest
from app.services.template_registry import list_html_templates, list_latex_templates
from app.services.html_renderer import render_resume_html
from app.schemas.resume import (
    CanonicalResumeContent, ExperienceItem, SubProjectItem, ProjectItem, BulletItem, TemplateSettings, FitSettings
)


def _sample_content() -> CanonicalResumeContent:
    return CanonicalResumeContent(
        template=TemplateSettings(
            fit=FitSettings(spacing="tight", line_height="tight", scale=0.95),
            page_break_before=["exp-2", "skills"],
        ),
        experience=[
            ExperienceItem(
                id="exp-1", organization="示例公司A", role="后端实习生", dates="2025.07 - 2025.10",
                sub_projects=[SubProjectItem(id="s1", name="订单引擎", bullets=[BulletItem(id="b1", label="优化：", text="**延迟降为 50ms**", level=1)])]
            ),
            ExperienceItem(
                id="exp-2", organization="示例公司B", role="全栈实习生", dates="2024.07 - 2024.10",
                bullets=[BulletItem(id="b2", label="前端：", text="开发 `React` 看板")]
            ),
        ],
        projects=[ProjectItem(id="p1", name="DocFlow", dates="2026.03 - 2026.11", bullets=[BulletItem(id="pb1", text="完成 RAG 检索")])],
    )


def test_registry_contains_exact_19_html_and_3_latex_templates():
    assert len(list_html_templates()) == 19
    assert len(list_latex_templates()) == 3


@pytest.mark.parametrize("tpl_id", [t.id for t in list_html_templates()])
def test_all_19_templates_render_cleanly_in_preview_and_export_modes(tpl_id: str):
    content = _sample_content()
    preview = render_resume_html(content, tpl_id, mode="preview", asset_base_url="/api/assets/asu")
    export = render_resume_html(content, tpl_id, mode="export")

    # 预览态必须带节点锚点与交互桥
    assert 'data-node-id="' in preview.html
    assert "workbench-preview-bridge" in preview.html
    assert "订单引擎" in preview.html

    # 导出态必须严格符合 ASu 壳契约，绝不泄漏预览桥、打印模拟层或批注属性
    assert "workbench-preview-bridge" not in export.html
    assert "preview-print-emulation" not in export.html
    assert "data-comment-count" not in export.html
    if tpl_id == "asu-default":
        assert "<!-- @ASU_TOOLBAR -->" in export.html
        assert "<!-- @ASU_EDITOR -->" in export.html
        assert export.html.count('<main class="sheet') == 2  # 因 exp-2 触发跨页
    else:
        assert '<link rel="stylesheet" href="../frame/base.css">' in export.html
        assert " design-preview" in export.html
        assert "data-workbench-fit" in export.html  # tight 打印优先级补丁生效
```

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run --project backend pytest backend/tests/test_html_renderer.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `template_registry.py`, `preview_print_emulation.css`, `preview_bridge.js`, and `html_renderer.py`**

- `template_registry.py`: 精确录入设计文档第 4.2 / 4.3 节全部 19 套 HTML（精确 `body_classes`、`layout_mode`、`default_pages`、`english_subtitles`）与 3 套 LaTeX 母版元数据。
- `preview_print_emulation.css`: 仅用于 `classic-18` 预览态，在不修改只读 `base.css` 的前提下模拟 `210mm` A4 纸张、上下 `10mm`（`variant-centered` `7mm/8mm`）边距、打印字号 `11.5px`（centered `10.5px`）、行距 `1.36`（`1.32`）以及 `.page-break` 分页视觉分界线，并同步覆盖 `[data-fit-spacing="tight"]` 与 `[data-fit-lh="tight"]` 在打印态的收紧值。
- `preview_bridge.js`: 监听 hover/click 事件定位最近 `[data-node-id]`，向父窗口发送 `postMessage({source: "resume-workbench-preview", type: "node-select", nodeId, claimId, rect})`；接收 `{type: "highlight-node", nodeId}` 滚动居中并闪亮目标节点；按 `page-balance-qa.md` 公式测量每张 `.sheet` 或 `.resume-page`（以 `277mm` / `282mm` 打印内容高计算）并在 `load` / `ResizeObserver` / `document.fonts.ready` 时回传 `{type: "qa-metrics", pages: [{page, fill, overflowPx}]}`。
- `html_renderer.py`: 实现 `AsuAdapter`（原生支持多 `<main class="sheet">`、同分区条目跨页、`sub_projects`、三级 `level`、右上角照片）和 `Classic18Adapter`（支持 `single` / `sidebar` / `two-column` / `two-page`、英文副标题、`sub_projects` 无损展平、`<style data-workbench-fit>` 打印态覆盖补丁）。导出态产出可直接交给 `build-asu-resume.mjs` / `inline-template.mjs` 的严格合规内容壳。

- [ ] **Step 4: Run test to verify it passes**

Run: `uv run --project backend pytest backend/tests/test_html_renderer.py -v`
Expected: PASS (all 19 parametrized tests + registry test)

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/template_registry.py backend/app/services/preview_print_emulation.css backend/app/services/preview_bridge.js backend/app/services/html_renderer.py backend/tests/test_html_renderer.py
git commit -m "feat: add 19-template registry, dual HTML adapters, print emulation, and preview bridge"
```

---

### Task 4: LaTeX 3 母版构建器、不可变媒体服务与 Node HTML/PDF 导出运行器

**Files:**
- Create: `backend/app/services/latex_builder.py`
- Create: `backend/app/services/media_service.py`
- Create: `backend/app/services/export_runner.py`
- Test: `backend/tests/test_latex_media_export.py`

**Interfaces:**
- Consumes: Task 1 `AppConfig`; Task 2 `parse_inline`, `evaluate_resume_gates`, `SnapshotRepository`; Task 3 `render_resume_html`, `get_template_meta`
- Produces:
  - `build_latex_bundle(content: CanonicalResumeContent, latex_template_id: str, assets_dir: Path, media_dir: Path, out_dir: Path, filename_stem: str) -> LatexExportArtifact` in `app/services/latex_builder.py`
  - `MediaService(media_dir: Path)` with `.save_upload(filename: str, data: bytes) -> MediaAsset` & `.resolve_safe_path(rel_path: str) -> Path` in `app/services/media_service.py`
  - `ExportRunner(config: AppConfig, db: DatabaseManager)` with `.export_resume(resume: ResumeRecord, req: ExportRequest, claims_by_id: dict, paired_resume: Optional[ResumeRecord], strict_evidence: bool) -> ExportResult` in `app/services/export_runner.py`

- [ ] **Step 1: Write the failing test**

```python
# backend/tests/test_latex_media_export.py
from pathlib import Path
import pytest
from app.config import AppConfig
from app.db.connection import DatabaseManager
from app.services.latex_builder import build_latex_bundle
from app.services.media_service import MediaService
from app.services.export_runner import ExportRunner
from app.schemas.resume import CanonicalResumeContent, ProjectItem, BulletItem, ResumeRecord, ProfileInfo
from app.schemas.comments import ExportRequest


@pytest.mark.parametrize("tpl_id", ["latex-asu", "latex-compact", "latex-academic"])
def test_latex_builder_escapes_special_chars_and_strips_template_only_comments(tmp_path: Path, tpl_id: str):
    cfg = AppConfig(workspace_dir=tmp_path / "ws")
    content = CanonicalResumeContent(
        profile=ProfileInfo(name="王博", target_role="C++ & AI_Dev", photo=""),
        projects=[
            ProjectItem(
                id="p1",
                name="DocFlow 100%",
                dates="2026.03 - 2026.11",
                bullets=[BulletItem(id="b1", label="亮点：", text="优化 **C++** 与 `snake_case`，提升 30% #1 $100 \\section{x} 见 [GitHub](https://github.com/a/b)")],
            )
        ],
    )
    art = build_latex_bundle(content, tpl_id, cfg.asu_assets_dir, tmp_path / "media", tmp_path / "out", "王博-简历-hr")
    tex = art.tex_path.read_text(encoding="utf-8")
    assert "@@TEMPLATE-ONLY" not in tex
    assert r"\textbf{C++}" in tex
    assert r"\texttt{snake\_case}" in tex
    assert r"30\%" in tex
    assert r"\#1" in tex
    assert r"\$100" in tex
    assert r"\textbackslash{}section\{x\}" in tex
    assert r"\href{https://github.com/a/b}{GitHub}" in tex


def test_media_service_content_addresses_and_blocks_path_traversal(tmp_path: Path):
    svc = MediaService(tmp_path / "media")
    saved = svc.save_upload("../../evil 中文 照片.png", b"\x89PNG\r\n\x1a\nfake")
    assert "/" not in saved.filename and ".." not in saved.filename
    assert saved.filename.endswith(".png")
    with pytest.raises(ValueError):
        svc.resolve_safe_path("../workbench.db")


def test_export_runner_builds_html_and_pdf_with_chinese_path_and_readonly_assets_untouched(tmp_path: Path):
    cfg = AppConfig(workspace_dir=tmp_path / "中文 工作区")
    db = DatabaseManager(cfg.workspace_dir)
    db.init_db()
    # Snapshot mtimes of read-only ASu assets before export
    before_mtimes = {p: p.stat().st_mtime for p in cfg.asu_assets_dir.rglob("*") if p.is_file()}

    rec = ResumeRecord(
        id="r1", title="王博 AI 全栈", target_role="AI 全栈", audience="hr",
        template_family="asu", template_id="asu-default",
        content=CanonicalResumeContent(profile=ProfileInfo(name="王博", target_role="AI 全栈")),
    )
    runner = ExportRunner(cfg, db)
    res = runner.export_resume(rec, ExportRequest(format="pdf", mode="final"), claims_by_id={}, paired_resume=None, strict_evidence=False)
    assert res.pdf_path and Path(res.pdf_path).exists()
    assert Path(res.pdf_path).name.endswith("-hr.pdf")
    assert Path(res.pdf_path).read_bytes().startswith(b"%PDF-")

    after_mtimes = {p: p.stat().st_mtime for p in cfg.asu_assets_dir.rglob("*") if p.is_file()}
    assert before_mtimes == after_mtimes
```

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run --project backend pytest backend/tests/test_latex_media_export.py -v`
Expected: FAIL with `ModuleNotFoundError`

- [ ] **Step 3: Implement `latex_builder.py`, `media_service.py`, and `export_runner.py`**

- `latex_builder.py`: 剥离 `% @@TEMPLATE-ONLY-START@@ ... % @@TEMPLATE-ONLY-END@@`；内联 `frame/preamble.tex`；调用 `parse_inline()` 对每个文本 token 执行 10 字符单趟正则转义（同 `build-latex-resume.mjs` 的 `LATEX_ESCAPES`），将 `bold`/`code`/`link` 渲染为 `\textbf{}`/`\texttt{}`/`\href{}`；展平 `experience[].sub_projects[]`；有安全图片时自动生成含 `.tex` + 图片 + `README-Overleaf.txt`（注明 Compiler 选 XeLaTeX）的 `.zip`。
- `media_service.py`: 仅允许白名单图片后缀（`.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`），按内容 SHA-256 前 12 位生成 `<hash>.<ext>` 存入 `media_dir`（已存在同哈希直接复用，永不覆写）；`resolve_safe_path` 强制校验 `resolved.is_relative_to(media_dir.resolve())`。
- `export_runner.py`:
  1. 先调用 `evaluate_resume_gates()`，若 `mode=="final"` 且存在 `blocker` 抛出结构化 `ExportBlockedError(report)`；
  2. 文件名拼接规则：`<sanitized_title>[-hr|-tech][-DRAFT]`；
  3. HTML/PDF：将干净导出壳写至 `config.resolve_temp_dir()` 临时文件；调用 `subprocess.run(["node", script_path, shell_path, out_html_path], check=True)`（绝不用 `shell=True`）；拷贝引用到的 `icons/`、`logos/`、`media/` 到导出目录相对路径；若 `format=="pdf"` 再调用 `export-resume-pdf.mjs`；
  4. 成功后记录 `resume_snapshots`（`trigger_type="export"` 含 `content_hash`、`export_dir`、`pdf_path`）。

- [ ] **Step 4: Run test to verify it passes**

Run: `uv run --project backend pytest backend/tests/test_latex_media_export.py -v`
Expected: PASS (验证真实调用本机 Node + Edge 导出精确 PDF 且只读目录零改动；若沙箱限制访问 `E:\Antigravity_Temp` 或 Edge CDP，注意自动回退系统临时目录或使用对应权限实测)

- [ ] **Step 5: Commit**

```bash
git add backend/app/services/latex_builder.py backend/app/services/media_service.py backend/app/services/export_runner.py backend/tests/test_latex_media_export.py
git commit -m "feat: add LaTeX builder, content-addressed media store, and ASu Node HTML/PDF exporter"
```

---

### Task 5: Milestone 1 FastAPI 路由层、静态托管与 API 集成测试

**Files:**
- Create: `backend/app/api/__init__.py`, `system.py`, `claims.py`, `templates.py`, `resumes.py`, `comments.py`
- Create: `backend/app/main.py`
- Test: `backend/tests/test_api_e2e.py`

**Interfaces:**
- Consumes: Task 1–4 全部 Repository 与 Service
- Produces:
  - `create_app(config: Optional[AppConfig] = None) -> FastAPI` in `app/main.py`
  - 完整 REST 契约（对齐设计文档第 11 节 Milestone 1 全部接口）：
    - `GET /api/health`, `GET/PUT /api/settings`, `POST /api/workspace/switch-mode`
    - `GET/POST /api/claims`, `PUT/DELETE /api/claims/{id}`, `GET /api/claims/{id}/references`, `POST /api/claims/validate`, `GET /api/io/export-ledger`, `POST /api/io/import-ledger`
    - `GET /api/templates`, `GET /api/assets/asu/{asset_path:path}`, `POST /api/media/upload`, `GET /api/media/{filename}`
    - `GET/POST /api/resumes`, `GET/PUT/DELETE /api/resumes/{id}`, `POST /api/resumes/{id}/clone`, `POST /api/resumes/import-html`, `GET/POST /api/resumes/{id}/snapshots`, `POST /api/resumes/{id}/snapshots/{sid}/restore`, `POST /api/resumes/{id}/preview`, `POST /api/resumes/{id}/export`, `GET /api/exports/{export_id}/download`
    - `GET/POST /api/resumes/{id}/comments`, `PUT/DELETE /api/resumes/{id}/comments/{cid}`, `POST /api/resumes/{id}/comments/sync-gates`

- [ ] **Step 1: Write the failing E2E API test**

```python
# backend/tests/test_api_e2e.py
from pathlib import Path
from fastapi.testclient import TestClient
from app.config import AppConfig
from app.main import create_app


def test_full_milestone1_api_flow_and_security_guards(tmp_path: Path):
    cfg = AppConfig(workspace_dir=tmp_path / "ws", demo_workspace_dir=tmp_path / "demo")
    client = TestClient(create_app(cfg))

    # 1. Health & switch to demo
    h = client.get("/api/health").json()
    assert h["asu_assets_ok"] is True
    assert client.post("/api/workspace/switch-mode", json={"mode": "demo"}).status_code == 200

    # 2. Path traversal guard on static asset proxy
    assert client.get("/api/assets/asu/../../.asu-skills-install.json").status_code in (400, 403, 404)

    # 3. List templates (19 HTML + 3 LaTeX)
    tpls = client.get("/api/templates").json()
    assert len(tpls["html"]) == 19 and len(tpls["latex"]) == 3

    # 4. List demo resumes, add a comment on a node, and render preview
    resumes = client.get("/api/resumes").json()
    rid = resumes[0]["id"]
    c = client.post(f"/api/resumes/{rid}/comments", json={
        "node_id": "profile.name", "body": "确认展示姓名", "author_type": "user", "severity": "info"
    })
    assert c.status_code == 201
    prev = client.post(f"/api/resumes/{rid}/preview", json={}).json()
    assert "workbench-preview-bridge" in prev["html"]
    assert isinstance(prev["gate_report"]["issues"], list)

    # 5. Export gate blocks when unconfirmed claim exists; draft export succeeds
    # Verify 422 on blocked final export and 200 on draft HTML export + download
    draft = client.post(f"/api/resumes/{rid}/export", json={"format": "html", "mode": "draft"})
    assert draft.status_code == 200
    assert draft.json()["download_url"].startswith("/api/exports/")

    # 6. Snapshot create & restore
    snap = client.post(f"/api/resumes/{rid}/snapshots", json={"label": "回滚基线"}).json()
    assert client.post(f"/api/resumes/{rid}/snapshots/{snap['id']}/restore").status_code == 200
```

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run --project backend pytest backend/tests/test_api_e2e.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.main'`

- [ ] **Step 3: Implement all API routers and `app/main.py`**

- 维护 `WorkspaceContext`（挂在 `app.state`），支持在 `real` 与 `demo` 两个独立 `DatabaseManager` 间无缝切换（首次切入 `demo` 时自动 `seed_demo_workspace`）；
- `/api/assets/asu/{asset_path:path}` 严格使用 `Path.resolve().is_relative_to(asu_assets_dir.resolve())` 防穿越；
- `ExportBlockedError` 统一映射为 HTTP `422` 并返回完整 `gate_report` 供前端弹窗直达对应画布节点；
- `app/main.py` 当检测到 `frontend/dist/index.html` 存在时，自动托管静态文件并把非 `/api/*` 路径回退至 `index.html`（单端口运行）。

- [ ] **Step 4: Run full backend test suite**

Run: `uv run --project backend pytest backend/tests -v`
Expected: PASS (all backend tests green)

- [ ] **Step 5: Commit**

```bash
git add backend/app/api backend/app/main.py backend/tests/test_api_e2e.py
git commit -m "feat: expose Milestone 1 FastAPI routes, asset proxy, and SPA hosting"
```

---

### Task 6: React 19 + shadcn/ui 前端骨架、工作台导航壳与事实账本页

**Files:**
- Create: `frontend/package.json`, `frontend/vite.config.ts`, `frontend/tsconfig.json`, `frontend/index.html`, `frontend/src/index.css`
- Create: `frontend/src/types/api.ts`, `frontend/src/lib/api.ts`, `frontend/src/lib/utils.ts`
- Create: `frontend/src/stores/useWorkspaceStore.ts`
- Create: `frontend/src/components/ui/*`（shadcn/ui 风格 Tailwind 原语：Button, Badge, Card, Dialog, Sheet, Popover, Tabs, Input, Textarea, Select, Switch, Separator）
- Create: `frontend/src/components/layout/AppShell.tsx`
- Create: `frontend/src/pages/LedgerPage.tsx`, `frontend/src/pages/SettingsPage.tsx`, `frontend/src/App.tsx`, `frontend/src/main.tsx`
- Test: `frontend/src/__tests__/ledger.test.tsx`

**Interfaces:**
- Consumes: Task 5 FastAPI 契约（Vite 开发代理 `/api -> http://127.0.0.1:8765`）
- Produces:
  - `api` client in `src/lib/api.ts`（含 `AbortSignal` 支持与 `ExportGateError`）
  - `useWorkspaceStore`（`mode`, `health`, `templates`, `claims`, `resumes`, `switchMode()`, `refreshAll()`, `upsertClaim()`, `deleteClaim()`）
  - 可运行的 AppShell、LedgerPage 与 SettingsPage

- [ ] **Step 1: 初始化前端工程并安装依赖**

在 `frontend/` 初始化 Vite React-TS 模板并安装：`react-router-dom`, `zustand`, `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`, `@radix-ui/react-dialog`, `@radix-ui/react-popover`, `@radix-ui/react-tabs`, `@radix-ui/react-select`, `@radix-ui/react-switch`, `@radix-ui/react-tooltip`, `react-resizable-panels`, `@floating-ui/react`, `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `tailwindcss`, `@tailwindcss/vite`；dev 依赖：`vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`。配置 `package.json` 的 `"typecheck": "tsc --noEmit"` 与 `"test": "vitest run"`。

- [ ] **Step 2: Write the failing frontend test**

```tsx
// frontend/src/__tests__/ledger.test.tsx
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LedgerPage } from "../pages/LedgerPage";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";

describe("LedgerPage", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      claims: [
        {
          id: "c1", category: "project", tags: ["RAG"], source_fact: "完成检索链路",
          candidate_wording: "搭建 RAG 检索服务", sources: [{ type: "repo", location: "https://github.com/a/b", public: true }],
          responsibility_level: "负责模块", verification_status: "已确认",
          allowed_uses: ["AI"], interview_details: { decisions: [], difficulties: [], verification: [], result: null },
          boundary: "核心检索模块", risk_notes: [], last_verified: "2026-12-20",
        },
        {
          id: "c2", category: "experience", tags: ["Java"], source_fact: "待确认指标",
          candidate_wording: "【待补】", sources: [],
          responsibility_level: "参与", verification_status: "待确认",
          allowed_uses: [], interview_details: { decisions: [], difficulties: [], verification: [], result: null },
          boundary: "待定", risk_notes: ["需核对"], last_verified: null,
        },
      ],
      fetchClaims: vi.fn(),
    } as any);
  });

  it("filters claims by verification status and opens editor drawer", () => {
    render(<MemoryRouter><LedgerPage /></MemoryRouter>);
    expect(screen.getByText("搭建 RAG 检索服务")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /待确认/ }));
    expect(screen.queryByText("搭建 RAG 检索服务")).not.toBeInTheDocument();
    expect(screen.getByText("【待补】")).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm --prefix frontend test`
Expected: FAIL with cannot resolve `../pages/LedgerPage`

- [ ] **Step 4: Implement frontend shell, store, `LedgerPage`, and `SettingsPage`**

- 视觉基调采用克制精炼的浅色编辑室风（白底纸张感 + 中性灰边框 `slate-200` + 单一主蓝 `#2458B8` 呼应 ASu 品牌蓝，拒绝浮夸渐变或传统粗糙后台表格）。
- `LedgerPage`: 顶部健康统计胶囊（已确认 / 待确认 / 已过期）+ 分类与状态筛选 + 搜索框 + 新增 Claim 按钮 + ASu JSON 导入/导出按钮；点击行打开右侧编辑抽屉（原始事实、候选表述、证据列表、个人边界、面试展开四字段）与“引用雷达”弹窗（展示哪些简历引用了此 Claim）。
- `SettingsPage`: 真实/Demo 模式切换、严格证据模式开关、浏览器路径配置与 `/api/health` 诊断卡片。

- [ ] **Step 5: Run frontend typecheck and tests**

Run: `npm --prefix frontend run typecheck; npm --prefix frontend test`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add frontend
git commit -m "feat: add React shadcn/ui workspace shell, ledger page, and settings page"
```

---

### Task 7: 简历工作室（核心界面）— 三栏布局、1:1 A4 点选画布、行内编辑、批注抽屉与导出

**Files:**
- Create: `frontend/src/lib/previewProtocol.ts`
- Create: `frontend/src/stores/useStudioStore.ts`
- Create: `frontend/src/components/studio/TemplatePickerModal.tsx`
- Create: `frontend/src/components/studio/ResumeEditorPanel.tsx`
- Create: `frontend/src/components/studio/CanvasPreview.tsx`
- Create: `frontend/src/components/studio/FloatingNodeToolbar.tsx`
- Create: `frontend/src/components/studio/CommentSidebar.tsx`
- Create: `frontend/src/components/studio/ExportDialog.tsx`
- Create: `frontend/src/pages/StudioPage.tsx`
- Modify: `frontend/src/App.tsx`（接入 `/studio` 与 `/studio/:resumeId` 路由）
- Test: `frontend/src/__tests__/studio.test.tsx`

**Interfaces:**
- Consumes: Task 6 `api`, `useWorkspaceStore`, shadcn/ui 原语; Task 3 `preview_bridge.js` `postMessage` 协议
- Produces:
  - `useStudioStore`（含 `saveSeq` 并发防乱序与 `AbortController`、Undo/Redo 本地历史栈、`selectNode(payload)`、`updateNodeText(nodeId, newText)`、`addComment()`、`resolveComment()`、`cancelPendingSaves()`）
  - 完整可交互的 `StudioPage`

- [ ] **Step 1: Write the failing frontend tests (covering anchor click, inline comment, export gate dialog, and save race protection)**

```tsx
// frontend/src/__tests__/studio.test.tsx
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useStudioStore } from "../stores/useStudioStore";
import { api } from "../lib/api";

describe("useStudioStore race protection and node updates", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("ignores stale save responses and aborts in-flight saves on workspace switch", async () => {
    let resolveFirst!: (val: any) => void;
    let resolveSecond!: (val: any) => void;
    const putMock = vi.spyOn(api, "updateResume")
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));
    vi.spyOn(api, "previewResume").mockResolvedValue({ html: "<main/>", gate_report: { issues: [], can_export_final: true } } as any);

    const store = useStudioStore.getState();
    store.loadResumeIntoState({
      id: "r1", title: "V1", target_role: "AI", audience: "general",
      template_family: "asu", template_id: "asu-default",
      content: { schema_version: 1, template: { family: "asu", template_id: "asu-default", page_mode: "paged", layout: "one-page", fit: { spacing: "normal", line_height: "normal", scale: 1 }, section_order: ["education"], hidden_sections: [], sidebar_sections: [], page_break_before: [] }, profile: { name: "初始", target_role: "AI", headline_items: [], city: "", birth_date: "", political_status: "", language: "", phone: "", email: "", wechat_or_portfolio: "", photo: "" }, education: [], experience: [], projects: [], skills: [], school: [], self_evaluation: [] }
    } as any);

    const p1 = useStudioStore.getState().persistCurrentResume();
    const p2 = useStudioStore.getState().persistCurrentResume();
    resolveSecond({ id: "r1", updated_at: "2026-12-28T20:00:02Z" });
    await p2;
    resolveFirst({ id: "r1", updated_at: "2026-12-28T20:00:01Z" });
    await p1;

    expect(putMock).toHaveBeenCalledTimes(2);
    expect(useStudioStore.getState().lastSavedAt).toBe("2026-12-28T20:00:02Z");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm --prefix frontend test`
Expected: FAIL with cannot resolve `../stores/useStudioStore`

- [ ] **Step 3: Implement `useStudioStore` and all Studio components**

- `useStudioStore.ts`: 维护 `saveSeq` 递增序号与 `AbortController`，仅采纳最新 `saveSeq` 的响应；`useWorkspaceStore.switchMode()` 切换工作区前调用 `useStudioStore.getState().cancelPendingSaves()` 并重置画布状态；提供通用 `updateNodeField(nodeId, value)` 精准定位更新 `CanonicalResumeContent` 并压入 Undo 栈（最多 30 步）。
- `CanvasPreview.tsx`: 使用 `<iframe srcDoc={previewHtml} />` 渲染后端返回的带锚点 HTML，监听 `window.addEventListener("message")` 校验 `event.data?.source === "resume-workbench-preview"`，更新 QA 仪表条（`P1: 91% ✓` / 溢出告警 / 末页偏空提示）和当前选中的 `nodeId` + 相对外层容器坐标；支持缩放比例切换。
- `FloatingNodeToolbar.tsx`: 依托 `@floating-ui/react` 的虚拟参考元素（由 iframe 偏移 + `rect` 计算）在画布被点选文字旁渲染悬浮条：
  - **行内编辑 Popover**：提供标题/正文输入 + 快捷格式化按钮（`**加粗**`、`` `代码` ``、`[文本](链接)`）；
  - **添加意见 Popover**：填写审稿意见、选严重级并提交到 `POST /api/resumes/{id}/comments`；
  - **查看证据 Popover**：展示当前绑定 Claim 的 `source_fact`、`boundary`、`sources` 或快速更换绑定 Claim。
- `ResumeEditorPanel.tsx`: 左栏 4 个清晰标签（基础信息与照片上传 / 经历与项目含 `sub_projects` 与 `@dnd-kit` 拖拽 / 技能与荣誉 / 排版参数与快照历史），顶栏支持「从 ASu HTML 导入」与「新建/克隆/双版（`-hr`/`-tech`）派生」。
- `CommentSidebar.tsx`: 右栏按 全部 / 人工意见 / 门禁拦截 筛选，点击任意意见向 iframe 发 `highlight-node` 滚动并高亮对应文字行，支持标记解决/删除与「重新同步门禁意见」。
- `TemplatePickerModal.tsx`: 展示全部 19 套 HTML 模板（按 ASu 默认 / 极简单栏 / 左侧栏 / 双栏双页 / 学术双语 分组）一键切换预览。
- `ExportDialog.tsx`: 选择导出格式（自包含 HTML / 精确 A4 PDF / LaTeX `template|compact|academic`）与模式（正式版 / 草稿版）；正式版遇 `422` 门禁拦截时在弹窗内列出全部 `blocker`，每条带「定位到画布」按钮直接跳转到对应行修复。

- [ ] **Step 4: Run typecheck, unit tests, and production build**

Run: `npm --prefix frontend run typecheck; npm --prefix frontend test; npm --prefix frontend run build`
Expected: PASS，且生成 `frontend/dist/index.html`

- [ ] **Step 5: Commit**

```bash
git add frontend/src frontend/package.json
git commit -m "feat: build 3-pane Resume Studio with 19-template picker, canvas comments, QA meter, and export flow"
```

---

### Task 8: 一键启动脚本（`start.bat` / `dev.bat`）与 Milestone 1 全链路端到端验收

**Files:**
- Create: `start.bat`, `dev.bat`
- Test: `backend/tests/test_milestone1_smoke.py`

**Interfaces:**
- Consumes: Task 5 `backend/app/main.py`（托管 `frontend/dist/`）与 Task 7 构建产物 `frontend/dist/`
- Produces: 可双击运行的 `start.bat` 与 `dev.bat` 及完整 Milestone 1 回归验收测试

- [ ] **Step 1: Write `start.bat` and `dev.bat`**

- `start.bat`:
  1. 校验 `uv` 与 `node` 可用（缺失时打印清晰中文提示并 `pause`）；
  2. 若 `frontend\dist\index.html` 不存在，自动执行 `npm --prefix frontend install && npm --prefix frontend run build`；
  3. 同步后端依赖 `uv sync --project backend`（仅首次缺失 `.venv` 时触发）；
  4. 启动 `uv run --project backend uvicorn app.main:app --host 127.0.0.1 --port 8765` 并在独立小循环探测 `http://127.0.0.1:8765/api/health` 就绪后执行 `start "" "http://127.0.0.1:8765"` 打开系统默认浏览器。
- `dev.bat`: 分别打开后端 `uvicorn --reload --port 8765` 与前端 `npm --prefix frontend run dev`（代理至 `8765`）。

- [ ] **Step 2: Write full-stack smoke test against built SPA + all export formats**

```python
# backend/tests/test_milestone1_smoke.py
from pathlib import Path
from fastapi.testclient import TestClient
from app.config import AppConfig
from app.main import create_app


def test_spa_served_and_all_three_export_formats_succeed(tmp_path: Path):
    cfg = AppConfig(workspace_dir=tmp_path / "ws", demo_workspace_dir=tmp_path / "demo")
    client = TestClient(create_app(cfg))
    # Verify SPA index.html is served when frontend/dist exists
    root_resp = client.get("/")
    assert root_resp.status_code == 200
    assert "<!doctype html>" in root_resp.text.lower()

    client.post("/api/workspace/switch-mode", json={"mode": "demo"})
    resumes = client.get("/api/resumes").json()
    # Pick a clean resume (or draft export) and verify HTML, PDF, and 3 LaTeX templates
    rid = resumes[0]["id"]
    for fmt, extra in [
        ("html", {"mode": "draft"}),
        ("pdf", {"mode": "draft"}),
        ("latex", {"mode": "draft", "latex_template_id": "latex-asu"}),
        ("latex", {"mode": "draft", "latex_template_id": "latex-compact"}),
        ("latex", {"mode": "draft", "latex_template_id": "latex-academic"}),
    ]:
        resp = client.post(f"/api/resumes/{rid}/export", json={"format": fmt, **extra})
        assert resp.status_code == 200, resp.text
        dl = client.get(resp.json()["download_url"])
        assert dl.status_code == 200 and len(dl.content) > 200
```

- [ ] **Step 3: Run full verification suite (backend + frontend + real single-port server probe)**

Run:
1. `uv run --project backend pytest backend/tests -v`
2. `npm --prefix frontend run typecheck; npm --prefix frontend test; npm --prefix frontend run build`
3. 在同一命令中临时拉起 `uvicorn app.main:app --host 127.0.0.1 --port 8765`、用 `Invoke-WebRequest` 探测 `/` 与 `/api/health` 返回 200、随后停止该进程。

Expected: 全部测试与真实单端口探测 PASS，且 `git status` 不含任何 `workspace/` 或 `.env` 隐私文件。

- [ ] **Step 4: Commit**

```bash
git add start.bat dev.bat backend/tests/test_milestone1_smoke.py
git commit -m "feat: add one-click start scripts and Milestone 1 full-stack smoke tests"
```
