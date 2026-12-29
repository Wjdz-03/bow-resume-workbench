from io import BytesIO
import pytest
from docx import Document
from pypdf import PdfWriter

from app.services.resume_text_extractor import (
    MAX_RESUME_UPLOAD_BYTES,
    ResumeExtractError,
    extract_resume_text,
)


def _build_minimal_text_pdf(text: str) -> bytes:
    """Build a valid single-page PDF with selectable ASCII text using standard Type1 Helvetica."""
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 50 750 Td ({escaped}) Tj ET".encode("latin-1")
    objects: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("latin-1")
            + stream
            + b"\nendstream\nendobj\n"
        ),
    ]
    buf = BytesIO()
    buf.write(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for obj in objects:
        offsets.append(buf.tell())
        buf.write(obj)
    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objects) + 1}\n".encode("latin-1"))
    buf.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode("latin-1"))
    buf.write(
        (
            f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n"
        ).encode("latin-1")
    )
    return buf.getvalue()


def _build_blank_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _build_table_docx() -> bytes:
    doc = Document()
    doc.add_paragraph("林知远 · AI 全栈工程师")
    table = doc.add_table(rows=2, cols=3)
    # Merge first row columns 0..2 so python-docx repeats the cell reference
    merged = table.cell(0, 0).merge(table.cell(0, 2))
    merged.text = "2024.06 - 2026.06 某科技公司 后端实习生"
    table.cell(1, 0).text = "核心项目"
    table.cell(1, 1).text = "FastAPI + LangGraph RAG 系统"
    table.cell(1, 2).text = "检索延迟降低 35%"
    doc.add_paragraph("技能清单：Python / TypeScript / SQLite")
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_extract_pasted_text_and_reject_too_short():
    result = extract_resume_text(
        pasted_text="王测试\nAI 工程师\n负责基于 FastAPI 与 LangGraph 的私有知识库系统搭建。"
    )
    assert result.source_format == "text"
    assert result.source_label == "直接粘贴文本"
    assert "FastAPI" in result.text
    assert result.truncated is False

    with pytest.raises(ResumeExtractError) as exc_info:
        extract_resume_text(pasted_text="太短了")
    assert exc_info.value.status_code == 422
    assert exc_info.value.code == "TEXT_TOO_SHORT"


def test_extract_docx_preserves_paragraphs_and_table_order_without_merged_cell_duplicates():
    raw = _build_table_docx()
    result = extract_resume_text(filename="林知远简历.docx", raw_bytes=raw)

    assert result.source_format == "docx"
    assert result.source_label == "林知远简历.docx"
    assert result.text.count("2024.06 - 2026.06 某科技公司 后端实习生") == 1
    assert result.text.index("林知远") < result.text.index("核心项目") < result.text.index("技能清单")
    assert "检索延迟降低 35%" in result.text


def test_extract_html_strips_scripts_and_preserves_blocks():
    html = """
    <html>
      <head><style>.a { color: red; }</style><script>alert('xss')</script></head>
      <body>
        <h1>张三</h1>
        <p>目标岗位：后端开发工程师</p>
        <ul><li>主导订单服务重构，接口 P99 从 240ms 降至 95ms</li></ul>
      </body>
    </html>
    """.encode("utf-8")
    result = extract_resume_text(filename="resume.html", raw_bytes=html)

    assert result.source_format == "html"
    assert "alert" not in result.text
    assert "color: red" not in result.text
    assert "张三" in result.text
    assert "240ms" in result.text


def test_extract_txt_handles_gb18030_and_truncation():
    body = "李四 硕士 计算机科学与技术 负责分布式调度与缓存优化。" * 10
    result = extract_resume_text(
        filename="旧简历.txt",
        raw_bytes=body.encode("gb18030"),
        max_chars=80,
    )
    assert result.source_format == "txt"
    assert "李四" in result.text
    assert result.truncated is True
    assert len(result.text) <= 80


def test_extract_pdf_text_and_reject_scanned_image_only_pdf():
    good_pdf = _build_minimal_text_pdf(
        "Zhang San AI Engineer Built FastAPI RAG Pipeline Reducing Latency 40 percent"
    )
    result = extract_resume_text(filename="cv.pdf", raw_bytes=good_pdf)
    assert result.source_format == "pdf"
    assert result.page_count == 1
    assert "FastAPI RAG Pipeline" in result.text

    blank_pdf = _build_blank_pdf()
    with pytest.raises(ResumeExtractError) as exc_info:
        extract_resume_text(filename="scan.pdf", raw_bytes=blank_pdf)
    assert exc_info.value.status_code == 422
    assert exc_info.value.code == "SCANNED_PDF_UNSUPPORTED"
    assert "OCR" in exc_info.value.message


def test_reject_oversized_and_unsupported_extension():
    with pytest.raises(ResumeExtractError) as size_exc:
        extract_resume_text(
            filename="huge.txt",
            raw_bytes=b"a" * (MAX_RESUME_UPLOAD_BYTES + 1),
        )
    assert size_exc.value.status_code == 422
    assert size_exc.value.code == "FILE_TOO_LARGE"

    with pytest.raises(ResumeExtractError) as ext_exc:
        extract_resume_text(filename="photo.png", raw_bytes=b"\x89PNG\r\n\x1a\n1234567890")
    assert ext_exc.value.status_code == 422
    assert ext_exc.value.code == "UNSUPPORTED_FORMAT"


def test_extract_docx_handles_vertical_merges_large_tables_and_nested_tables():
    doc = Document()
    # 20x3 table with 10 vertical merges (exposes id(cell._tc) proxy GC reuse bug)
    tbl = doc.add_table(rows=20, cols=3)
    for row_idx in range(0, 20, 2):
        merged = tbl.cell(row_idx, 0).merge(tbl.cell(row_idx + 1, 0))
        merged.text = f"VM_{row_idx}"
        tbl.cell(row_idx, 1).text = f"R{row_idx}C1"
        tbl.cell(row_idx, 2).text = f"R{row_idx}C2"
        tbl.cell(row_idx + 1, 1).text = f"R{row_idx + 1}C1"
        tbl.cell(row_idx + 1, 2).text = f"R{row_idx + 1}C2"

    # Outer table with a nested table inside cell (0, 1)
    outer = doc.add_table(rows=1, cols=2)
    outer.cell(0, 0).text = "OUTER_LEFT"
    nested = outer.cell(0, 1).add_table(rows=1, cols=2)
    nested.cell(0, 0).text = "NESTED_A"
    nested.cell(0, 1).text = "NESTED_B"

    buf = BytesIO()
    doc.save(buf)

    result = extract_resume_text(filename="complex_table.docx", raw_bytes=buf.getvalue())
    for row_idx in range(0, 20, 2):
        assert result.text.count(f"VM_{row_idx}") == 1
        assert f"R{row_idx}C1" in result.text
        assert f"R{row_idx + 1}C1" in result.text
        assert f"R{row_idx + 1}C2" in result.text
    assert "OUTER_LEFT" in result.text
    assert "NESTED_A" in result.text
    assert "NESTED_B" in result.text


def test_reject_encrypted_pdf_corrupted_docx_and_exe():
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    writer.encrypt("secret-pass")
    enc_buf = BytesIO()
    writer.write(enc_buf)

    with pytest.raises(ResumeExtractError) as enc_exc:
        extract_resume_text(filename="locked.pdf", raw_bytes=enc_buf.getvalue())
    assert enc_exc.value.status_code == 422
    assert enc_exc.value.code == "ENCRYPTED_PDF"

    with pytest.raises(ResumeExtractError) as bad_docx:
        extract_resume_text(filename="broken.docx", raw_bytes=b"not-a-valid-zip-docx-content")
    assert bad_docx.value.status_code == 422
    assert bad_docx.value.code == "CORRUPTED_FILE"

    with pytest.raises(ResumeExtractError) as exe_exc:
        extract_resume_text(filename="malware.exe", raw_bytes=b"MZ\x90\x00" * 20)
    assert exe_exc.value.status_code == 422
    assert exe_exc.value.code == "UNSUPPORTED_FORMAT"
