from __future__ import annotations

from io import BytesIO
from pathlib import Path
import re
from typing import Optional

from bs4 import BeautifulSoup
from docx import Document
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table
from docx.text.paragraph import Paragraph
from pydantic import BaseModel
from pypdf import PdfReader

MAX_RESUME_UPLOAD_BYTES = 5 * 1024 * 1024
MIN_RESUME_NON_WS_CHARS = 20
MIN_PDF_NON_WS_CHARS = 30
SUPPORTED_RESUME_EXTENSIONS = {
    ".pdf",
    ".docx",
    ".html",
    ".htm",
    ".md",
    ".markdown",
    ".txt",
}

_MULTI_SPACE_RE = re.compile(r"[ \t\u00a0]+")
_MULTI_BLANK_RE = re.compile(r"\n{3,}")


class ResumeExtractError(Exception):
    def __init__(self, message: str, *, code: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


class ExtractedResumeText(BaseModel):
    source_format: str
    source_label: str
    text: str
    char_count: int
    page_count: Optional[int] = None
    truncated: bool = False


def _decode_text_bytes(raw_bytes: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "gb18030"):
        try:
            return raw_bytes.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw_bytes.decode("utf-8", errors="replace")


def _normalize_text(raw: str) -> str:
    lines: list[str] = []
    for line in raw.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        cleaned = _MULTI_SPACE_RE.sub(" ", line).strip()
        lines.append(cleaned)
    joined = "\n".join(lines).strip()
    return _MULTI_BLANK_RE.sub("\n\n", joined)


def _count_non_ws(text: str) -> int:
    return sum(1 for ch in text if not ch.isspace())


def _extract_pdf(raw_bytes: bytes) -> tuple[str, int]:
    try:
        reader = PdfReader(BytesIO(raw_bytes))
    except Exception as exc:
        raise ResumeExtractError(
            "PDF 文件无法读取或已损坏，请确认文件完整后重试。",
            code="CORRUPTED_FILE",
            status_code=422,
        ) from exc

    if reader.is_encrypted:
        try:
            decrypted = reader.decrypt("")
        except Exception:
            decrypted = 0
        if not decrypted:
            raise ResumeExtractError(
                "该 PDF 已加密保护，请先解除密码后再上传，或复制全文粘贴导入。",
                code="ENCRYPTED_PDF",
                status_code=422,
            )

    page_texts: list[str] = []
    for page in reader.pages:
        try:
            extracted = page.extract_text() or ""
        except Exception:
            extracted = ""
        if extracted.strip():
            page_texts.append(extracted)

    combined = _normalize_text("\n\n".join(page_texts))
    if _count_non_ws(combined) < MIN_PDF_NON_WS_CHARS:
        raise ResumeExtractError(
            "该 PDF 未检测到可选文字层（可能是纯图片扫描件），当前不支持 OCR。请改用可复制文字版 PDF，或复制简历全文后直接粘贴导入。",
            code="SCANNED_PDF_UNSUPPORTED",
            status_code=422,
        )
    return combined, len(reader.pages)


def _extract_docx_table(table: Table, doc: Document) -> list[str]:
    blocks: list[str] = []
    seen_tcs: set[object] = set()
    for row in table.rows:
        row_cells: list[str] = []
        for cell in row.cells:
            # Keep lxml element object reference itself alive in set; never store id()
            if cell._tc in seen_tcs:
                continue
            seen_tcs.add(cell._tc)
            cell_parts = _extract_docx_container(cell._tc, doc)
            cell_text = " / ".join(part for part in cell_parts if part)
            if cell_text:
                row_cells.append(cell_text)
        if row_cells:
            blocks.append(" | ".join(row_cells))
    return blocks


def _extract_docx_container(parent_elm: object, doc: Document) -> list[str]:
    blocks: list[str] = []
    for child in parent_elm.iterchildren():  # type: ignore[attr-defined]
        if isinstance(child, CT_P):
            para = Paragraph(child, doc)
            text = _MULTI_SPACE_RE.sub(" ", para.text).strip()
            if text:
                blocks.append(text)
        elif isinstance(child, CT_Tbl):
            blocks.extend(_extract_docx_table(Table(child, doc), doc))
    return blocks


def _extract_docx(raw_bytes: bytes) -> str:
    try:
        doc = Document(BytesIO(raw_bytes))
    except Exception as exc:
        raise ResumeExtractError(
            "Word (.docx) 文件无法解析或已损坏，请确认是标准 .docx 格式（暂不支持旧版 .doc）。",
            code="CORRUPTED_FILE",
            status_code=422,
        ) from exc

    blocks = _extract_docx_container(doc.element.body, doc)
    return _normalize_text("\n".join(blocks))


def _extract_html(raw_bytes: bytes) -> str:
    decoded = _decode_text_bytes(raw_bytes)
    soup = BeautifulSoup(decoded, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "template"]):
        tag.decompose()
    return _normalize_text(soup.get_text(separator="\n"))


def extract_resume_text(
    *,
    filename: Optional[str] = None,
    raw_bytes: Optional[bytes] = None,
    pasted_text: Optional[str] = None,
    max_chars: int = 16000,
) -> ExtractedResumeText:
    """Extract normalized plain text from an uploaded resume file or pasted string."""
    has_file = raw_bytes is not None and len(raw_bytes) > 0
    has_paste = pasted_text is not None and bool(pasted_text.strip())

    if not has_file and not has_paste:
        raise ResumeExtractError(
            "请上传简历文件（PDF / Word / HTML / Markdown / TXT）或粘贴简历全文。",
            code="EMPTY_INPUT",
            status_code=422,
        )

    page_count: Optional[int] = None
    if has_file:
        assert raw_bytes is not None
        if len(raw_bytes) > MAX_RESUME_UPLOAD_BYTES:
            raise ResumeExtractError(
                "上传文件不能超过 5 MB，请压缩文件体积或改为复制文本粘贴导入。",
                code="FILE_TOO_LARGE",
                status_code=422,
            )

        safe_name = Path(filename or "resume.txt").name.strip() or "resume.txt"
        ext = Path(safe_name).suffix.lower()
        if ext not in SUPPORTED_RESUME_EXTENSIONS:
            raise ResumeExtractError(
                f"暂不支持 {ext or '未知'} 格式，请上传 .pdf、.docx、.html、.md 或 .txt 文件。",
                code="UNSUPPORTED_FORMAT",
                status_code=422,
            )

        source_label = safe_name
        if ext == ".pdf":
            source_format = "pdf"
            text, page_count = _extract_pdf(raw_bytes)
        elif ext == ".docx":
            source_format = "docx"
            text = _extract_docx(raw_bytes)
        elif ext in (".html", ".htm"):
            source_format = "html"
            text = _extract_html(raw_bytes)
        elif ext in (".md", ".markdown"):
            source_format = "markdown"
            text = _normalize_text(_decode_text_bytes(raw_bytes))
        else:
            source_format = "txt"
            text = _normalize_text(_decode_text_bytes(raw_bytes))
    else:
        source_format = "text"
        source_label = "直接粘贴文本"
        text = _normalize_text(pasted_text or "")

    if _count_non_ws(text) < MIN_RESUME_NON_WS_CHARS:
        raise ResumeExtractError(
            "提取到的简历有效内容过少（少于 20 字），请提供完整简历文本后再试。",
            code="TEXT_TOO_SHORT",
            status_code=422,
        )

    truncated = False
    if max_chars > 0 and len(text) > max_chars:
        text = text[:max_chars].rstrip()
        truncated = True

    return ExtractedResumeText(
        source_format=source_format,
        source_label=source_label,
        text=text,
        char_count=len(text),
        page_count=page_count,
        truncated=truncated,
    )
