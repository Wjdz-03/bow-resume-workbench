from io import BytesIO
import json
from pathlib import Path
from typing import Any

from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfWriter

from app.config import AppConfig
from app.main import create_app


def _make_app(tmp_path: Path, *, configured: bool = True):
    cfg = AppConfig(
        workspace_dir=tmp_path / "workspace_real",
        demo_workspace_dir=tmp_path / "workspace_demo",
        preferred_temp_dir=tmp_path / "temp",
        env_file=tmp_path / ".env",
        llm_base_url="http://127.0.0.1:3425/v1" if configured else "",
        llm_api_key="test-key" if configured else "",
        llm_model="gpt-4o-mini" if configured else "",
        llm_redact_pii=True,
    )
    return create_app(cfg)


def _parse_sse_text(raw: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in raw.split("\n\n"):
        block = block.strip()
        if not block:
            continue
        ev_name = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                ev_name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((ev_name, json.loads("\n".join(data_lines))))
    return events


def _sample_docx_bytes() -> bytes:
    doc = Document()
    doc.add_paragraph("林知远 | 13800138000 | lin@example.com")
    doc.add_paragraph("目标岗位：AI 全栈应用开发工程师")
    doc.add_paragraph("项目经历：DocFlow 私有知识库，基于 FastAPI + Milvus，检索延迟降低 40%。")
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _blank_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    buf = BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_parse_endpoint_blocks_when_llm_not_configured(tmp_path: Path):
    client = TestClient(_make_app(tmp_path, configured=False))
    resp = client.post(
        "/api/ai/resume-import/parse",
        data={"pasted_text": "林知远 后端开发工程师 负责基于 FastAPI 与 Redis 的分布式任务调度系统。"},
    )
    assert resp.status_code == 400
    body = resp.json()
    assert body["code"] == "LLM_NOT_CONFIGURED"
    assert "设置" in body["detail"]


def test_parse_endpoint_rejects_scanned_pdf_and_missing_input_with_422(tmp_path: Path):
    client = TestClient(_make_app(tmp_path, configured=True))

    empty_resp = client.post("/api/ai/resume-import/parse", data={})
    assert empty_resp.status_code == 422
    assert empty_resp.json()["code"] == "EMPTY_INPUT"

    scan_resp = client.post(
        "/api/ai/resume-import/parse",
        files={"file": ("scan.pdf", _blank_pdf_bytes(), "application/pdf")},
    )
    assert scan_resp.status_code == 422
    assert scan_resp.json()["code"] == "SCANNED_PDF_UNSUPPORTED"


def test_parse_endpoint_streams_sse_events_from_uploaded_docx_and_pasted_text(
    tmp_path: Path, monkeypatch
):
    async def fake_chat(cfg, messages, **kwargs):
        return json.dumps(
            {
                "suggested_title": "林知远 · AI 全栈应用开发工程师",
                "suggested_target_role": "AI 全栈应用开发工程师",
                "profile": {
                    "name": "林知远",
                    "target_role": "AI 全栈应用开发工程师",
                    "phone": "[手机号_1]",
                    "email": "[邮箱_1]",
                },
                "claims": [
                    {
                        "temp_id": "imp-1",
                        "category": "项目",
                        "tags": ["FastAPI", "Milvus"],
                        "source_fact": "DocFlow 私有知识库，基于 FastAPI + Milvus，检索延迟降低 40%。",
                        "candidate_wording": "基于 FastAPI 与 Milvus 构建 DocFlow 私有知识库，检索延迟降低 40%。",
                        "responsibility_level": "负责模块",
                        "boundary": "负责检索与 API 服务",
                        "risk_notes": [],
                    }
                ],
                "resume_draft": {
                    "projects": [
                        {
                            "name": "DocFlow 私有知识库",
                            "dates": "2025.03 - 2025.11",
                            "bullets": [
                                {
                                    "label": "检索优化：",
                                    "text": "基于 FastAPI 与 Milvus 构建 DocFlow 私有知识库，检索延迟降低 40%。",
                                    "claim_id": "imp-1",
                                }
                            ],
                        }
                    ]
                },
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr("app.services.resume_importer.chat_completion", fake_chat)
    client = TestClient(_make_app(tmp_path, configured=True))

    resp = client.post(
        "/api/ai/resume-import/parse",
        files={
            "file": (
                "lin.docx",
                _sample_docx_bytes(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers["content-type"]

    events = _parse_sse_text(resp.text)
    finals = [data for ev, data in events if ev == "final"]
    assert len(finals) == 1
    preview = finals[0]
    assert preview["source_format"] == "docx"
    assert preview["profile"]["phone"] == "13800138000"
    assert preview["profile"]["email"] == "lin@example.com"
    assert len(preview["claims"]) == 1
    assert preview["claims"][0]["verification_status"] == "待确认"

    # Also verify zero DB side effects occurred during parse!
    assert client.get("/api/claims").json() == []
    assert client.get("/api/resumes").json() == []


def test_commit_endpoint_supports_ledger_only_and_ledger_and_resume_modes(
    tmp_path: Path,
):
    client = TestClient(_make_app(tmp_path, configured=True))

    # 1) ledger_only mode
    resp_only = client.post(
        "/api/ai/resume-import/commit",
        json={
            "mode": "ledger_only",
            "source_label": "old.txt",
            "claims": [
                {
                    "temp_id": "imp-1",
                    "selected": True,
                    "category": "实习",
                    "tags": ["Python"],
                    "source_fact": "负责接口性能优化与监控埋点",
                    "candidate_wording": "负责核心接口性能优化与 Prometheus 监控埋点",
                    "responsibility_level": "负责模块",
                    "verification_status": "待确认",
                    "boundary": "接口优化模块",
                    "duplicate_action": "create",
                }
            ],
        },
    )
    assert resp_only.status_code == 201
    data_only = resp_only.json()
    assert data_only["created_claims_count"] == 1
    assert data_only["resume"] is None
    assert len(client.get("/api/claims").json()) == 1
    assert len(client.get("/api/resumes").json()) == 0

    # 2) ledger_and_resume mode
    resp_both = client.post(
        "/api/ai/resume-import/commit",
        json={
            "mode": "ledger_and_resume",
            "source_label": "lin.docx",
            "resume_title": "林知远 · AI 全栈主简历",
            "target_role": "AI 全栈开发工程师",
            "template_id": "asu-default",
            "claims": [
                {
                    "temp_id": "imp-2",
                    "selected": True,
                    "category": "项目",
                    "tags": ["FastAPI", "RAG"],
                    "source_fact": "搭建混合检索知识库",
                    "candidate_wording": "基于 FastAPI 与 Milvus 搭建混合检索知识库",
                    "responsibility_level": "主导方案或交付",
                    "verification_status": "待确认",
                    "boundary": "整体检索架构与实现",
                    "duplicate_action": "create",
                }
            ],
            "resume_draft": {
                "profile": {"name": "林知远", "target_role": "AI 全栈开发工程师"},
                "projects": [
                    {
                        "id": "proj-1",
                        "name": "DocFlow",
                        "dates": "2025.03 - 2025.11",
                        "bullets": [
                            {
                                "id": "proj-1-b1",
                                "label": "检索链路：",
                                "text": "基于 FastAPI 与 Milvus 搭建混合检索知识库",
                                "claim_id": "imp-2",
                            }
                        ],
                    }
                ],
            },
        },
    )
    assert resp_both.status_code == 201
    data_both = resp_both.json()
    assert data_both["created_claims_count"] == 1
    assert data_both["bound_nodes_count"] == 1
    resume = data_both["resume"]
    assert resume is not None
    assert resume["title"] == "林知远 · AI 全栈主简历"

    created_claim_id = data_both["claims"][0]["id"]
    assert (
        resume["content"]["projects"][0]["bullets"][0]["claim_id"] == created_claim_id
    )

    snaps = client.get(f"/api/resumes/{resume['id']}/snapshots").json()
    assert len(snaps) == 1
    assert snaps[0]["label"] == "AI 导入初始版本"
