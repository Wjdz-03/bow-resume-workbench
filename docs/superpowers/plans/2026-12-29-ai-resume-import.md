# AI 导入既有简历并拆解入库（方案 A）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an LLM-powered streaming resume import flow (PDF / DOCX / HTML / Markdown / TXT / pasted text) accessible from both Ledger and Studio, with deterministic PII redaction, anti-hallucination metric checks, duplicate detection, inline review, and explicit two-mode commit (`ledger_only` vs `ledger_and_resume` with bound `claim_id`s).

**Architecture:** Split backend cleanly into pure text extraction (`resume_text_extractor.py`), schemas (`schemas/resume_import.py`), streaming LLM parser + deterministic sanitizer/commit engine (`resume_importer.py`), and HTTP/SSE endpoints in `api/ai.py`. On the frontend, build one reusable Apple HIG dialog (`ResumeImportDialog.tsx`) backed by `api.ts` SSE + commit methods and wire it into `LedgerPage.tsx` and `StudioPage.tsx`.

**Tech Stack:** Python 3.11+, FastAPI, Pydantic v2, `pypdf>=5.0`, `python-docx>=1.1`, BeautifulSoup4, httpx, SQLite; React 19, TypeScript, Tailwind v4, Radix UI (`Dialog`, `SegmentedControl`), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-29-ai-resume-import-design.md`

## Global Constraints

- **API prerequisite gate**: Both backend (`400 LLM_NOT_CONFIGURED`) and frontend (inline gate + `/settings` CTA) MUST block AI resume import when `base_url` or `model` is not configured.
- **Verification discipline**: Every newly extracted claim MUST default to `verification_status = "待确认"`; zero SQLite writes may occur before explicit `/commit`.
- **Upload bounds & no OCR**: Max upload size `5 * 1024 * 1024` bytes (`5 MB`); text shorter than 20 non-whitespace chars rejected (`422`); scanned image-only PDFs (< 30 extracted chars) rejected with `422 SCANNED_PDF_UNSUPPORTED`.
- **PII & metric safety**: Reversible regex redaction of phone & email when `redact_pii=true`, restored locally before returning preview; `_extract_metrics` drift audit against source resume text with up to 1 retry and explicit `drifted_metrics` warnings.
- **Apple HIG dual-theme discipline**: Zero `text-[10px]`, zero hardcoded hex colors, zero `bg-brand` paired with `text-brand` on light surfaces (use `text-accent-text`), ≤ 2 prominent solid buttons visible at once, zero modifications to `~/.agents/assets/`.
- **App display name**: `Resume_Workbench`.

## Review Focus

1. **Scanned / encrypted / oversized / unsupported uploads**: Uploading an image-only PDF, corrupted DOCX, `.exe`, or > 5 MB file must return HTTP 422 with clear Chinese guidance without invoking the LLM.
2. **Table-heavy Chinese `.docx` resumes with merged cells**: Extracting a `.docx` whose education/experience live inside tables with horizontally/vertically merged cells must preserve reading order and avoid duplicating merged cell text.
3. **LLM hallucinated metrics, invalid enums, and dangling `claim_id`s**: When the LLM returns a fabricated number (e.g. `99%` absent from source text), an invalid `responsibility_level`, or a bullet pointing to a non-existent `temp_id`, deterministic post-processing must retry once, flag `drifted_metrics`, clamp enums, and strip dangling links.
4. **Duplicate detection & `skip` reuse on `ledger_and_resume`**: When an imported claim matches an existing workspace claim (`similarity >= 0.72`) and the user keeps `duplicate_action="skip"` while committing `ledger_and_resume`, no duplicate claim is inserted and the new resume bullet binds to the existing `duplicate_of_claim_id`.
5. **Mid-stream cancellation & unconfigured API**: Aborting SSE parsing mid-flight via `AbortController` or opening the modal without an API configured leaves SQLite untouched and never puts the dialog in a stuck loading state.

---

### Task 1: Backend Dependencies & Multi-Format Resume Text Extractor

**Files:**
- Modify: `backend/pyproject.toml`
- Create: `backend/app/services/resume_text_extractor.py`
- Create: `backend/tests/test_resume_text_extractor.py`

**Interfaces:**
- Consumes: `pypdf.PdfReader`, `docx.Document`, `bs4.BeautifulSoup`
- Produces:
  - `MAX_RESUME_UPLOAD_BYTES = 5 * 1024 * 1024`
  - `SUPPORTED_RESUME_EXTENSIONS = {".pdf", ".docx", ".html", ".htm", ".md", ".markdown", ".txt"}`
  - `class ResumeExtractError(Exception)` with `.message: str`, `.code: str`, `.status_code: int`
  - `class ExtractedResumeText(BaseModel)` with `source_format: str`, `source_label: str`, `text: str`, `char_count: int`, `page_count: Optional[int]`, `truncated: bool`
  - `extract_resume_text(*, filename: Optional[str] = None, raw_bytes: Optional[bytes] = None, pasted_text: Optional[str] = None, max_chars: int = 16000) -> ExtractedResumeText`

- [ ] **Step 1: Add `pypdf>=5.0` and `python-docx>=1.1` to `backend/pyproject.toml` and sync `.venv`**

Run: `uv sync --project backend`
Expected: Exit 0 with `pypdf` and `python-docx` importable in `backend/.venv/Scripts/python.exe`.

- [ ] **Step 2: Write failing unit tests in `backend/tests/test_resume_text_extractor.py`**

Tests to write (constructing in-memory valid PDF via `pypdf.PdfWriter` / minimal PDF stream, scanned blank PDF, table-with-merged-cells `.docx` via `docx.Document`, `.html`, `.md`, GB18030 `.txt`, pasted text, >5MB rejection, unsupported extension `.png`, and `<20` chars rejection):
- `test_extract_pasted_text_and_reject_too_short`
- `test_extract_docx_preserves_paragraphs_and_table_order_without_merged_cell_duplicates`
- `test_extract_html_strips_scripts_and_preserves_blocks`
- `test_extract_txt_handles_gb18030_and_truncation`
- `test_extract_pdf_text_and_reject_scanned_image_only_pdf`
- `test_reject_oversized_and_unsupported_extension`

- [ ] **Step 3: Run tests to verify they fail**

Run: `cd backend && .\.venv\Scripts\python.exe -m pytest tests/test_resume_text_extractor.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'app.services.resume_text_extractor'`.

- [ ] **Step 4: Implement `backend/app/services/resume_text_extractor.py`**

Implement `extract_resume_text`:
- Validate size `<= MAX_RESUME_UPLOAD_BYTES` (`422 FILE_TOO_LARGE`) and supported extension (`422 UNSUPPORTED_FORMAT`).
- `.pdf`: use `PdfReader(BytesIO(raw_bytes))`; handle encrypted PDF (`422 ENCRYPTED_PDF`) and corrupted bytes (`422 CORRUPTED_FILE`); if extracted non-whitespace length `< 30`, raise `ResumeExtractError(..., code="SCANNED_PDF_UNSUPPORTED", status_code=422)`.
- `.docx`: traverse `doc.element.body` children in order (`CT_P` → paragraph text, `CT_Tbl` → rows with adjacent identical cell XML element deduplication so merged cells appear once per row).
- `.html`/`.htm`: `BeautifulSoup` removing `script`/`style`/`noscript`, extracting block lines cleanly.
- `.md`/`.markdown`/`.txt`: decode trying `utf-8-sig`, `utf-8`, `gb18030` with `errors="replace"` fallback.
- Normalize whitespace, reject `< 20` non-whitespace chars (`422 TEXT_TOO_SHORT`), truncate cleanly at `max_chars` setting `truncated=True`.

- [ ] **Step 5: Run tests to verify pass and commit**

Run: `cd backend && .\.venv\Scripts\python.exe -m pytest tests/test_resume_text_extractor.py -v`
Expected: 6 passed.
Commit: `feat(import): add pypdf/python-docx deps and multi-format resume text extractor`

---

### Task 2: Resume Import Schemas, Streaming LLM Parser, Anti-Hallucination & Commit Engine

**Files:**
- Create: `backend/app/schemas/resume_import.py`
- Create: `backend/app/services/resume_importer.py`
- Create: `backend/tests/test_resume_importer.py`

**Interfaces:**
- Consumes:
  - `extract_resume_text`, `ExtractedResumeText`, `ResumeExtractError` from `app.services.resume_text_extractor`
  - `chat_completion`, `LlmClientError` from `app.services.llm_client`
  - `_extract_metrics` from `app.services.gate_validator`
  - `ClaimRepository`, `ResumeRepository`, `SnapshotRepository`, `serialize_content_and_hash`, `get_template_meta`
- Produces:
  - Schemas in `app/schemas/resume_import.py`: `DuplicateAction`, `ImportCommitMode`, `ImportedClaimDraft`, `ResumeImportPreview`, `ImportedClaimCommitItem`, `ResumeImportCommitRequest`, `ResumeImportCommitResponse`
  - Functions in `app/services/resume_importer.py`:
    - `redact_raw_resume_text(text: str) -> tuple[str, list[tuple[str, str]]]`
    - `restore_redacted_text(text: str, pairs: list[tuple[str, str]]) -> str`
    - `stream_resume_import_parse(*, llm_config: LlmRuntimeConfig, extracted: ExtractedResumeText, existing_claims: list[ClaimRecord]) -> AsyncIterator[str]`
    - `commit_resume_import(*, db: DatabaseManager, req: ResumeImportCommitRequest) -> ResumeImportCommitResponse`

- [ ] **Step 1: Write failing unit tests in `backend/tests/test_resume_importer.py`**

Tests covering:
- `test_redact_and_restore_phone_and_email_reversibly`
- `test_stream_parse_emits_stages_restores_pii_assigns_node_ids_and_defaults_unverified` (mocks `chat_completion` to verify prompt received `[手机号_1]`/`[邮箱_1]` instead of raw phone/email, final preview restores real phone/email, clamps invalid `responsibility_level` to `"负责模块"`, strips dangling `claim_id`, forces `verification_status="待确认"`)
- `test_stream_parse_retries_once_on_drifted_metrics_and_flags_unresolved_drift` (mocks `chat_completion` returning hallucinated `99.9%`, asserts 1 repair call and `drifted_metrics` + `risk_notes` populated)
- `test_stream_parse_detects_duplicates_against_existing_claims` (existing claim in repo with high similarity yields `duplicate_of_claim_id` and `duplicate_action="skip"`)
- `test_commit_ledger_only_creates_claims_without_creating_resume`
- `test_commit_ledger_and_resume_binds_created_updated_and_skipped_claims_and_creates_snapshot` (verifies `"create"` allocates new ID, `"skip"` binds bullet to existing `duplicate_of_claim_id` without modifying it, `"overwrite"` updates existing claim, `selected=False` clears `claim_id`, and an `"auto"` snapshot `"AI 导入初始版本"` is created)

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && .\.venv\Scripts\python.exe -m pytest tests/test_resume_importer.py -v`
Expected: FAIL with `ModuleNotFoundError`.

- [ ] **Step 3: Implement `backend/app/schemas/resume_import.py` and `backend/app/services/resume_importer.py`**

Key implementation details:
- `redact_raw_resume_text` replaces mobile numbers (`_MOBILE_RE`) with `[手机号_1]`, `[手机号_2]` and emails (`_EMAIL_RE`) with `[邮箱_1]`, `[邮箱_2]`, returning `(redacted, pairs)` for exact local restoration across `profile`, `claims`, and `resume_draft`.
- System prompt instructs the LLM to output strict JSON with `suggested_title`, `suggested_target_role`, `profile`, `claims` (with `temp_id: "imp-1"...`), and `resume_draft` (`education`, `experience`, `projects`, `skills`, `school`, `self_evaluation` referencing `temp_id` in `claim_id`), explicitly forbidding invented metrics or inflated roles.
- Deterministic post-processor:
  - Restores PII tokens across all string fields;
  - Normalizes `responsibility_level` (fallback `"负责模块"`), forces `verification_status="待确认"`, sets default `allowed_uses=["简历", "面试"]`;
  - Assigns stable deterministic node IDs (`edu-1`, `exp-1`, `exp-1-b1`, `proj-1`, `proj-1-b1`, `skill-1`, `school-1`, `self-1`) across `resume_draft`;
  - Runs `_extract_metrics` against source text (excluding pure years via `_PURE_YEAR_RE` / `_DATE_STRIP_RE`); retries LLM once if drifted metrics appear; attaches remaining `drifted_metrics` + `risk_notes`;
  - Runs normalized `SequenceMatcher` duplicate detection (`>= 0.72` threshold on `source_fact`/`candidate_wording`) against `existing_claims`;
  - Strips any `claim_id` on `resume_draft` not present in parsed `temp_id`s.
- `commit_resume_import`: persists claims via `ClaimRepository`, builds `temp_id -> persisted_claim_id` map (honoring `selected`, `create`, `skip`, `overwrite`), attaches `ClaimSource(type="resume_import", location=req.source_label, public=False, note="AI 导入既有简历拆解")`; when `mode == "ledger_and_resume"`, rewrites all node `claim_id`s, counts `bound_nodes_count`, persists `ResumeRecord` via `ResumeRepository`, and creates an initial `"auto"` snapshot (`label="AI 导入初始版本"`).

- [ ] **Step 4: Run tests to verify pass and commit**

Run: `cd backend && .\.venv\Scripts\python.exe -m pytest tests/test_resume_importer.py -v`
Expected: 6 passed.
Commit: `feat(import): add AI resume import schemas, streaming parser, anti-hallucination guard, and commit engine`

---

### Task 3: FastAPI Endpoints for Streaming Parse & Two-Mode Commit

**Files:**
- Modify: `backend/app/api/ai.py`
- Create: `backend/tests/test_ai_resume_import_api.py`

**Interfaces:**
- Consumes: `extract_resume_text`, `ResumeExtractError`, `stream_resume_import_parse`, `commit_resume_import`, `ResumeImportCommitRequest`, `ResumeImportCommitResponse`, `load_llm_config`
- Produces:
  - `POST /api/ai/resume-import/parse` (multipart form `file` / `pasted_text` → SSE stream or 400 `LLM_NOT_CONFIGURED` / 422 extraction error)
  - `POST /api/ai/resume-import/commit` (JSON `ResumeImportCommitRequest` → `201` `ResumeImportCommitResponse`)

- [ ] **Step 1: Write failing API integration tests in `backend/tests/test_ai_resume_import_api.py`**

Tests covering:
- `test_parse_endpoint_blocks_when_llm_not_configured` (returns 400 with `code="LLM_NOT_CONFIGURED"` and actionable Chinese message)
- `test_parse_endpoint_rejects_scanned_pdf_and_missing_input_with_422`
- `test_parse_endpoint_streams_sse_events_from_uploaded_docx_and_pasted_text` (mocks `chat_completion`, asserts `text/event-stream`, `stage` events, and `final` payload containing `claims` and `resume_draft`)
- `test_commit_endpoint_supports_ledger_only_and_ledger_and_resume_modes` (verifies HTTP 201, DB persistence in `GET /api/claims` and `GET /api/resumes`, bound `claim_id` on bullets, and `GET /api/resumes/{id}/snapshots` contains `"AI 导入初始版本"`)

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && .\.venv\Scripts\python.exe -m pytest tests/test_ai_resume_import_api.py -v`
Expected: FAIL with 404 Not Found.

- [ ] **Step 3: Wire `/api/ai/resume-import/parse` and `/api/ai/resume-import/commit` into `backend/app/api/ai.py`**

- Check `llm_cfg.base_url.strip()` and `llm_cfg.model.strip()` before reading/parsing; if unconfigured return `JSONResponse(status_code=400, content={"code": "LLM_NOT_CONFIGURED", "detail": "请先前往「设置」页配置大模型 API（Base URL 与模型）后再使用 AI 简历导入。"})`.
- Extract text via `extract_resume_text`, converting `ResumeExtractError` into `JSONResponse(status_code=exc.status_code, content={"code": exc.code, "detail": exc.message})`.
- Return `StreamingResponse(stream_resume_import_parse(...), media_type="text/event-stream", headers={...})`.
- Wire `POST /api/ai/resume-import/commit` returning `ResumeImportCommitResponse` with status `201`.

- [ ] **Step 4: Run backend test suite and commit**

Run: `cd backend && .\.venv\Scripts\python.exe -m pytest -q`
Expected: All backend tests pass (144+ passed, 0 failed).
Commit: `feat(api): expose streaming resume import parse and two-mode commit endpoints`

---

### Task 4: Frontend API Client, Types & Reusable Apple HIG `ResumeImportDialog`

**Files:**
- Modify: `frontend/src/types/api.ts`
- Modify: `frontend/src/lib/api.ts`
- Create: `frontend/src/components/import/ResumeImportDialog.tsx`
- Create: `frontend/src/__tests__/resume_import.test.tsx`

**Interfaces:**
- Consumes:
  - `POST /api/ai/resume-import/parse`, `POST /api/ai/resume-import/commit`, `GET /api/ai/config`, `GET /api/templates`
  - Shared Apple HIG primitives: `Dialog`, `Button`, `Badge`, `SegmentedControl`, `Input`, `Textarea`, `Select`
- Produces:
  - Types in `frontend/src/types/api.ts`: `DuplicateAction`, `ImportCommitMode`, `ImportedClaimDraft`, `ResumeImportPreview`, `AiResumeImportSseEvent`, `ResumeImportCommitRequest`, `ResumeImportCommitResponse`
  - API methods in `frontend/src/lib/api.ts`:
    - `api.streamResumeImportParse(input: { file?: File | null; pastedText?: string }, onEvent: (evt: AiResumeImportSseEvent) => void, signal?: AbortSignal): Promise<void>`
    - `api.commitResumeImport(req: ResumeImportCommitRequest): Promise<ResumeImportCommitResponse>`
  - Component in `frontend/src/components/import/ResumeImportDialog.tsx`:
    - `export function ResumeImportDialog({ open, onOpenChange, defaultMode, onCompleted }: ResumeImportDialogProps)`

- [ ] **Step 1: Write failing Vitest tests in `frontend/src/__tests__/resume_import.test.tsx`**

Tests covering:
- `shows LLM API prerequisite gate with settings navigation when AI config is unconfigured`
- `streams resume parse stages, supports AbortController cancel without stuck loading state`
- `renders preview with drifted metric warning, duplicate skip badge, inline editing, and lets user toggle between ledger_only and ledger_and_resume before committing`
- `enforces Apple HIG dialog rules (zero text-[10px], accessible radiogroup for commit mode, <= 2 solid prominent buttons)`

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd frontend && npx vitest run src/__tests__/resume_import.test.tsx`
Expected: FAIL with module not found.

- [ ] **Step 3: Add TypeScript types to `frontend/src/types/api.ts` and API methods to `frontend/src/lib/api.ts`**

- Implement `streamResumeImportParse` using `FormData` (`file` and/or `pasted_text`) and standard SSE block parsing matching `streamJobMatchAnalysis`.
- Implement `commitResumeImport` posting JSON to `/api/ai/resume-import/commit`.

- [ ] **Step 4: Implement `frontend/src/components/import/ResumeImportDialog.tsx`**

Implement all 3 states cleanly in an opaque Apple HIG `Dialog`:
1. **Unconfigured API gate**: clear callout + single solid `前往设置配置 API` button navigating to `/settings`.
2. **Input & SSE streaming**: `SegmentedControl` (`上传文件` / `粘贴文本`), file input accepting `.pdf,.docx,.html,.htm,.md,.markdown,.txt` with `<= 5MB` client check, transparent model & PII privacy banner, 4-stage progress list during streaming, and `取消解析` abort button.
3. **Preview & explicit mode choice**:
   - Summary card (extracted profile + counts) and drift/truncation warning banner;
   - Editable list of claim cards (checkbox, category, responsibility level, verification status defaulting to `待确认`, candidate wording, source fact, boundary, duplicate badge & action select);
   - Accessible `role="radiogroup"` (`aria-label="选择入库方式"`) with explicit two options: **`仅拆入事实账本`** vs **`拆入事实账本 + 生成已关联主简历`** (expanding title, target role, template selector when chosen);
   - Single prominent confirm CTA calling `api.commitResumeImport` and invoking `onCompleted(result)`.

- [ ] **Step 5: Run tests and typecheck, then commit**

Run: `cd frontend && npm run typecheck && npx vitest run src/__tests__/resume_import.test.tsx`
Expected: 0 TS errors, all tests in `resume_import.test.tsx` pass.
Commit: `feat(ui): add Apple HIG ResumeImportDialog with streaming preview and two-mode commit`

---

### Task 5: Wire Dual Entry Points (`LedgerPage` & `StudioPage`), Full Verification & Docs Update

**Files:**
- Modify: `frontend/src/pages/LedgerPage.tsx`
- Modify: `frontend/src/pages/StudioPage.tsx`
- Modify: `frontend/src/__tests__/resume_import.test.tsx`
- Modify: `frontend/src/__tests__/theme_system.test.tsx` (include `ResumeImportDialog.tsx` in the whole-app zero-`text-[10px]` / HIG audit)
- Modify: `docs/PROJECT-PROGRESS.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: `ResumeImportDialog` (`defaultMode="ledger_only"` in `LedgerPage`, `defaultMode="ledger_and_resume"` in `StudioPage`)
- Produces: Dual user entry points wired to refresh Ledger/Studio state and navigate cleanly to `/studio` when a new resume is created from `/ledger`

- [ ] **Step 1: Add integration tests for Ledger & Studio entry points in `frontend/src/__tests__/resume_import.test.tsx` and expand `theme_system.test.tsx` HIG scan**

Tests covering:
- `LedgerPage renders "AI 导入简历" button, defaults commit mode to ledger_only, and refreshes claims after commit`
- `StudioPage renders "AI 导入简历" inside Manage popover (and empty workspace state), defaults commit mode to ledger_and_resume, and selects the newly created resume after commit`
- `theme_system.test.tsx` static HIG audit covers `src/components/import/ResumeImportDialog.tsx`

- [ ] **Step 2: Run targeted tests to verify they fail**

Run: `cd frontend && npx vitest run src/__tests__/resume_import.test.tsx`
Expected: FAIL because `AI 导入简历` trigger buttons are not yet wired into `LedgerPage` / `StudioPage`.

- [ ] **Step 3: Wire `ResumeImportDialog` into `LedgerPage.tsx` and `StudioPage.tsx`, update `docs/PROJECT-PROGRESS.md` & `README.md`**

- `LedgerPage.tsx`: add secondary `variant="tinted"` button `AI 导入简历` next to JSON import/export in header; on commit refresh claims (`loadClaims()`) and show a calm feedback banner with quick jump link to `/studio` if a resume was also created.
- `StudioPage.tsx`: add `AI 导入简历` entry inside the Manage popover (above `从 ASu HTML 导入`) AND in the `resumes.length === 0` empty-state card; on commit refresh claims & resumes and switch active resume to `result.resume.id` when `result.resume` is present.
- Update `docs/PROJECT-PROGRESS.md` and `README.md` with the new AI resume import capability and verified test counts.

- [ ] **Step 4: Run FULL verification suite (frontend + backend + production build)**

Run:
- `cd frontend && npm run typecheck && npm test && npm run build`
- `cd backend && .\.venv\Scripts\python.exe -m pytest -q`
Expected: `tsc` 0 errors, all Vitest files pass, `vite build` succeeds, all Pytest tests pass.

- [ ] **Step 5: Commit**

Commit: `feat(ui): wire AI resume import into Ledger and Studio and update docs`
