# AI 导入既有简历并拆解入库（方案 A）设计文档

- **日期**：2026-12-29
- **分支**：`feat/ai-resume-import`（基于 `main`）
- **产品名称**：`Resume_Workbench`
- **参考规范**：`apple-design-skill`（`generative-ai.md`、`modality.md`、`loading.md`、`entering-data.md`、`tokens.md`）

---

## 1. 目标与背景

绝大多数用户启用 `Resume_Workbench` 时，手里已经有一份现成简历（PDF / Word / HTML / Markdown / 纯文本）。此前：
- 事实账本（`/ledger`）仅支持手工逐条录入或导入 ASu 专属 `claim-ledger.json`；
- 简历工作室（`/studio`）的「从 ASu HTML 导入」只认 ASu 特定 DOM，不会拆解生成 `Claim`，也不会建立 `bullet ↔ claim_id` 关联。

本特性落地**「通用流式 AI 简历导入弹窗（方案 A）」**：让用户从事实账本或简历工作室一键上传/粘贴既有简历，由已配置的大模型拆解为结构化事实卡片与简历草稿，经预览核校与确定性校验后，由用户自主选择落库模式。

---

## 2. 边界与约束（Goals / Non-Goals / Anti-Goals）

### Goals
1. **双入口复用同一弹窗**：在 `/ledger` 顶部工具栏与 `/studio` 管理菜单（及空工作区引导卡）提供 **「AI 导入简历」**；工作室保留既有「从 ASu HTML 导入」作为零 API 无损入口。
2. **多格式文本提取**：支持 `.pdf`（可选文字层）、`.docx`（段落与表格按阅读顺序提取并合并单元格去重）、`.html`/`.htm`、`.md`/`.markdown`、`.txt`（UTF-8 / GB18030）与直接粘贴全文；单文件上限 `5 MB`。
3. **强前置 API 门禁**：必须先配置大模型 API（`base_url` 与 `model` 非空）；未配置时前端弹窗内联阻止并提供一键跳转 `/settings`，后端接口同样返回 `LLM_NOT_CONFIGURED` 拦截。
4. **隐私透明与可逆脱敏**：遵循 `redact_pii` 设置；开启时发送大模型前将手机号与邮箱替换为 `[手机号_N]` / `[邮箱_N]`，返回预览前在本地无损还原，且弹窗明确说明数据流向与模型名。
5. **流式进度反馈与可取消**：通过 SSE 分阶段上报 `extract → redact → parse → audit → final`，支持 `AbortController` 随时取消，取消不产生任何数据库脏写入。
6. **确定性防幻觉与去重守门**：
   - 默认所有拆出 Claim 的 `verification_status` 均为 **`待确认`**（绝不静默标为 `已确认`）；
   - 通过既有 `_extract_metrics` 对照原文检测数字漂移，发现原文未出现的新数字时自动触发最多 1 次大模型纠偏重试；若仍存在则标出 `drifted_metrics` 与 `risk_notes` 警示；
   - 合法化全部 `responsibility_level` 枚举，为 `resume_draft` 分配确定性唯一节点 ID，剔除悬空 `claim_id`；
   - 对比当前工作区现有 Claim 计算相似度（阈值 `>= 0.72`），标记疑似重复项并默认 `duplicate_action = "skip"`（若同步生成简历，对应 bullet 自动复用已有 `duplicate_of_claim_id`）。
7. **用户自主选择落库模式**：预览确认底部提供清晰双选框：
   - **`ledger_only`（仅拆入事实账本）**
   - **`ledger_and_resume`（拆入事实账本 + 在工作室生成一份已自动绑定 `claim_id` 的主简历）**，同步写入初始 `"auto"` 快照（`AI 导入初始版本`）。

### Non-Goals
- 不引入重型本地 OCR 引擎或多模态视觉转帧；纯图片扫描件 PDF 明确返回 HTTP `422`（`SCANNED_PDF_UNSUPPORTED`）引导改用文字版或粘贴文本。
- 不新增独立顶栏导航页或破坏现有 6 页布局。
- 不自动把导入结果设为已确认或绕过既有导出门禁。

### Anti-Goals
- 绝不在用户点击「确认落库」之前写入 SQLite；
- 绝不向大模型发送未脱敏手机号/邮箱（当 `redact_pii=true` 时）；
- 绝不出现 `< 11px` 小字、对比度 `< 4.5:1` 或单视图超过 2 个实心主按钮（严格沿用 Apple HIG 双主题体系）。

---

## 3. 备选方案对比（已由用户确认采用方案 A）

| 方案 | 核心做法 | 取舍 | 结论 |
| :--- | :--- | :--- | :--- |
| **方案 A（采用）** | 事实账本 & 工作室双入口复用通用流式导入弹窗 + `pypdf`/`python-docx` 轻量纯文本提取 + 两步同屏预览确认与双模式落库 | 不新增顶栏路由、依赖轻量启动快；仅不支持无文字层扫描件 PDF | **采用**（贴合高频冷启动与 Apple HIG `modality.md` 原则） |
| 方案 B | 独立全页 `/import` 四步向导 | 适合批量导入多份简历，但破坏极简导航结构、单份简历导入链路偏重 | 弃用 |
| 方案 C | 本地 OCR / 视觉模型多模态解析扫描件 | 强依赖多模态 API 或百兆级 OCR 运行时，稳定性与启动速度受损 | 留作二期可选增强 |

---

## 4. 接口与数据契约

### 4.1 后端新增依赖（`backend/pyproject.toml`）
- `pypdf>=5.0`
- `python-docx>=1.1`

### 4.2 后端 API
1. **`POST /api/ai/resume-import/parse`**（`multipart/form-data`，SSE `text/event-stream`）
   - 表单字段：`file: Optional[UploadFile]`、`pasted_text: Optional[str]`
   - 前置校验（同步 422 / 400）：
     - 未配置 LLM API → `400` + `{"code": "LLM_NOT_CONFIGURED", "detail": "请先前往「设置」页配置大模型 API（Base URL 与模型）后再使用 AI 简历导入。"}`
     - 文件与粘贴文本均为空 / 文本过短（`< 20` 字）/ 文件 `> 5 MB` / 不支持扩展名 / 加密或纯扫描 PDF → `422` + 明确中文 `detail` 与 `code`
   - SSE 事件流：
     - `event: stage` → `{"stage": "extract" | "redact" | "parse" | "audit", "message": "..."}`
     - `event: delta` → `{"text": "..."}`
     - `event: final` → `ResumeImportPreview`
     - `event: error` → `{"code": "...", "message": "..."}`
2. **`POST /api/ai/resume-import/commit`**（`application/json`，返回 `201`）
   - 请求体：`ResumeImportCommitRequest`（`mode`, `source_label`, `claims`, `resume_title`, `target_role`, `template_id`, `resume_draft`）
   - 响应体：`ResumeImportCommitResponse`（`mode`, `created_claims_count`, `updated_claims_count`, `skipped_claims_count`, `claims`, `resume`, `bound_nodes_count`）

### 4.3 核心数据模型（`backend/app/schemas/resume_import.py` & `frontend/src/types/api.ts`）
- `ImportedClaimDraft`：`temp_id`, `selected`, `category`, `tags`, `source_fact`, `candidate_wording`, `responsibility_level`, `verification_status`（默认 `"待确认"`）, `boundary`, `risk_notes`, `drifted_metrics`, `duplicate_of_claim_id`, `duplicate_similarity`, `duplicate_action`（`"create" | "skip" | "overwrite"`）
- `ResumeImportPreview`：`source_format`, `source_label`, `char_count`, `page_count`, `truncated`, `model`, `redacted_pii`, `retries_used`, `warnings`, `suggested_title`, `suggested_target_role`, `profile`, `claims`, `resume_draft`
- `ResumeImportCommitRequest` / `ResumeImportCommitResponse`

---

## 5. 前端交互与 Apple HIG 规范约束

- 复用不透明 `Dialog`（`max-w-4xl max-h-[88vh]`），按 `modality.md` 提供清晰标题、副标题与随时可退出的关闭动作。
- **阶段 1（前置检测与输入）**：未配置 API 展示内联提示与「前往设置配置 API」实心按钮；已配置时以 `SegmentedControl` 切换「上传文件」与「粘贴文本」，透明披露目标模型、脱敏状态与扫描 PDF 限制。
- **阶段 2（流式进度）**：展示 4 阶段确定进度步骤条与可点击的「取消解析」按钮。
- **阶段 3（同屏预览审校与模式选择）**：
  - 顶部汇总条展示提取到的基本信息、经历/项目数、疑似重复数与数字警示数；
  - Claim 卡片列表支持勾选、行内修改（分类、责任级别、核验状态、候选口径、源事实、边界）与重复项策略切换；
  - 底部以键盘可达的 `radiogroup` 显式二选一：「仅拆入事实账本」vs「拆入事实账本 + 生成已关联主简历」（选中后者时展开简历标题、目标岗位与模板选择），并保持页脚仅 1 个实心主提交按钮。
- 严格遵循 `apple-clarity` 与 `warm-paper` 双主题语义令牌、WCAG ≥ 4.5:1、`>= 11px` 字号底线。
