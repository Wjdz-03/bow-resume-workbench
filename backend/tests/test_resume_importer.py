import asyncio
import json
from pathlib import Path
from typing import Any

from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.resumes import ResumeRepository
from app.db.repositories.snapshots import SnapshotRepository
from app.schemas.claims import ClaimRecord
from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    EducationItem,
    ExperienceItem,
    ProfileInfo,
    ProjectItem,
    SkillItem,
)
from app.schemas.resume_import import (
    ImportedClaimCommitItem,
    ResumeImportCommitRequest,
)
from app.services.env_store import LlmRuntimeConfig
from app.services.resume_importer import (
    commit_resume_import,
    redact_raw_resume_text,
    restore_redacted_text,
    stream_resume_import_parse,
)
from app.services.resume_text_extractor import ExtractedResumeText


def _parse_sse_chunks(chunks: list[str]) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for chunk in chunks:
        event_name = "message"
        data_lines: list[str] = []
        for line in chunk.strip().splitlines():
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


async def _collect_async(gen) -> list[str]:
    out: list[str] = []
    async for item in gen:
        out.append(item)
    return out


def _sample_llm_cfg(*, redact_pii: bool = True) -> LlmRuntimeConfig:
    return LlmRuntimeConfig(
        base_url="http://127.0.0.1:3425/v1",
        api_key="test-key",
        model="gpt-4o-mini",
        redact_pii=redact_pii,
    )


def test_redact_and_restore_phone_and_email_reversibly():
    raw = "张三\n手机：138-1234-5678\n邮箱：zhangsan@example.com\n备用：13900001111"
    redacted, pairs = redact_raw_resume_text(raw)

    assert "138-1234-5678" not in redacted
    assert "zhangsan@example.com" not in redacted
    assert "13900001111" not in redacted
    assert "[手机号_1]" in redacted
    assert "[邮箱_1]" in redacted

    restored = restore_redacted_text(redacted, pairs)
    assert restored == raw


def test_stream_parse_emits_stages_restores_pii_assigns_node_ids_and_defaults_unverified(
    monkeypatch,
):
    captured_prompts: list[list[dict[str, str]]] = []

    async def fake_chat(cfg, messages, **kwargs):
        captured_prompts.append(messages)
        return json.dumps(
            {
                "suggested_title": "张三 - AI 全栈开发工程师",
                "suggested_target_role": "AI 全栈开发工程师",
                "profile": {
                    "name": "张三",
                    "target_role": "AI 全栈开发工程师",
                    "phone": "[手机号_1]",
                    "email": "[邮箱_1]",
                    "city": "杭州",
                },
                "claims": [
                    {
                        "temp_id": "imp-1",
                        "category": "项目",
                        "tags": ["FastAPI", "RAG"],
                        "source_fact": "使用 FastAPI 与 LangGraph 构建知识库问答系统，检索耗时从 800ms 降至 320ms。",
                        "candidate_wording": "基于 FastAPI 与 LangGraph 搭建知识库问答系统，检索延迟从 800ms 降至 320ms。",
                        "responsibility_level": "核心大佬",  # invalid -> should clamp
                        "verification_status": "已确认",  # must be forced to 待确认
                        "boundary": "负责检索链路与后端接口",
                        "risk_notes": [],
                    }
                ],
                "resume_draft": {
                    "education": [
                        {
                            "school": "浙江某大学",
                            "major_degree": "软件工程 硕士",
                            "dates": "2024.09 - 2027.06",
                            "bullets": [],
                        }
                    ],
                    "projects": [
                        {
                            "name": "DocFlow 知识库",
                            "dates": "2025.03 - 2025.11",
                            "bullets": [
                                {
                                    "label": "检索优化：",
                                    "text": "基于 FastAPI 与 LangGraph 搭建知识库问答系统，检索延迟从 800ms 降至 320ms。",
                                    "claim_id": "imp-1",
                                },
                                {
                                    "label": "悬空引用：",
                                    "text": "完成基础 Docker 部署脚本编写。",
                                    "claim_id": "imp-999",  # dangling -> should strip to None
                                },
                            ],
                        }
                    ],
                },
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr("app.services.resume_importer.chat_completion", fake_chat)

    extracted = ExtractedResumeText(
        source_format="pdf",
        source_label="zhangsan.pdf",
        text=(
            "张三 | 杭州 | 13812345678 | zhangsan@example.com\n"
            "浙江某大学 软件工程 硕士 2024.09 - 2027.06\n"
            "DocFlow 知识库：使用 FastAPI 与 LangGraph 构建知识库问答系统，检索耗时从 800ms 降至 320ms。"
        ),
        char_count=120,
        page_count=1,
        truncated=False,
    )

    raw_chunks = asyncio.run(
        _collect_async(
            stream_resume_import_parse(
                llm_config=_sample_llm_cfg(redact_pii=True),
                extracted=extracted,
                existing_claims=[],
            )
        )
    )
    events = _parse_sse_chunks(raw_chunks)
    stages = [data["stage"] for ev, data in events if ev == "stage"]
    assert stages == ["extract", "redact", "parse", "audit"]

    # Ensure raw phone/email were NOT leaked to LLM
    joined_prompt = json.dumps(captured_prompts[0], ensure_ascii=False)
    assert "13812345678" not in joined_prompt
    assert "zhangsan@example.com" not in joined_prompt

    final_events = [data for ev, data in events if ev == "final"]
    assert len(final_events) == 1
    preview = final_events[0]

    assert preview["redacted_pii"] is True
    assert preview["profile"]["phone"] == "13812345678"
    assert preview["profile"]["email"] == "zhangsan@example.com"
    assert preview["claims"][0]["verification_status"] == "待确认"
    assert preview["claims"][0]["responsibility_level"] == "负责模块"
    assert preview["claims"][0]["drifted_metrics"] == []

    proj = preview["resume_draft"]["projects"][0]
    assert proj["id"] == "proj-1"
    assert proj["bullets"][0]["id"] == "proj-1-b1"
    assert proj["bullets"][0]["claim_id"] == "imp-1"
    assert proj["bullets"][1]["claim_id"] is None


def test_stream_parse_retries_once_on_drifted_metrics_and_flags_unresolved_drift(
    monkeypatch,
):
    call_count = 0

    async def fake_chat(cfg, messages, **kwargs):
        nonlocal call_count
        call_count += 1
        # Keep hallucinating 99.9% on both initial + repair retry
        return json.dumps(
            {
                "suggested_title": "测试简历",
                "suggested_target_role": "后端工程师",
                "profile": {"name": "李四"},
                "claims": [
                    {
                        "temp_id": "imp-1",
                        "category": "项目",
                        "tags": ["Redis"],
                        "source_fact": "优化缓存查询，可用性提升至 99.9%。",
                        "candidate_wording": "优化缓存查询，可用性提升至 99.9%。",
                        "responsibility_level": "负责模块",
                        "boundary": "负责缓存模块",
                        "risk_notes": [],
                    }
                ],
                "resume_draft": {},
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr("app.services.resume_importer.chat_completion", fake_chat)

    extracted = ExtractedResumeText(
        source_format="text",
        source_label="直接粘贴文本",
        text="李四 后端工程师 负责 Redis 缓存查询优化与接口稳定性治理。",
        char_count=32,
    )

    raw_chunks = asyncio.run(
        _collect_async(
            stream_resume_import_parse(
                llm_config=_sample_llm_cfg(redact_pii=False),
                extracted=extracted,
                existing_claims=[],
            )
        )
    )
    events = _parse_sse_chunks(raw_chunks)
    final_data = [data for ev, data in events if ev == "final"][0]

    assert call_count == 2  # initial + 1 repair retry
    assert final_data["retries_used"] == 1
    assert "99.9%" in final_data["claims"][0]["drifted_metrics"]
    assert any("99.9%" in note for note in final_data["claims"][0]["risk_notes"])
    assert any("99.9%" in warn for warn in final_data["warnings"])


def test_stream_parse_detects_duplicates_against_existing_claims(monkeypatch):
    async def fake_chat(cfg, messages, **kwargs):
        return json.dumps(
            {
                "suggested_title": "复导简历",
                "suggested_target_role": "后端工程师",
                "profile": {"name": "林知远"},
                "claims": [
                    {
                        "temp_id": "imp-1",
                        "category": "项目",
                        "tags": ["FastAPI"],
                        "source_fact": "负责 FastAPI 与 Milvus 检索链路重构，实现混合检索与重排。",
                        "candidate_wording": "重构 FastAPI + Milvus 检索链路，落地混合检索与重排。",
                        "responsibility_level": "负责模块",
                        "boundary": "负责检索模块",
                        "risk_notes": [],
                    }
                ],
                "resume_draft": {},
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr("app.services.resume_importer.chat_completion", fake_chat)

    existing = [
        ClaimRecord(
            id="claim-rag-01",
            category="项目",
            tags=["FastAPI"],
            source_fact="负责 FastAPI 与 Milvus 检索链路重构，实现混合检索与重排。",
            candidate_wording="重构 FastAPI + Milvus 检索链路，落地混合检索与重排。",
            sources=[],
            responsibility_level="负责模块",
            verification_status="已确认",
            allowed_uses=["简历", "面试"],
            boundary="负责检索模块",
        )
    ]

    extracted = ExtractedResumeText(
        source_format="text",
        source_label="直接粘贴文本",
        text="林知远 负责 FastAPI 与 Milvus 检索链路重构，实现混合检索与重排。",
        char_count=40,
    )

    raw_chunks = asyncio.run(
        _collect_async(
            stream_resume_import_parse(
                llm_config=_sample_llm_cfg(redact_pii=False),
                extracted=extracted,
                existing_claims=existing,
            )
        )
    )
    final_data = [data for ev, data in _parse_sse_chunks(raw_chunks) if ev == "final"][0]
    claim = final_data["claims"][0]
    assert claim["duplicate_of_claim_id"] == "claim-rag-01"
    assert claim["duplicate_similarity"] >= 0.72
    assert claim["duplicate_action"] == "skip"


def test_commit_ledger_only_creates_claims_without_creating_resume(tmp_path: Path):
    db = DatabaseManager(tmp_path / "ws")
    db.init_db()

    req = ResumeImportCommitRequest(
        mode="ledger_only",
        source_label="old_resume.pdf",
        claims=[
            ImportedClaimCommitItem(
                temp_id="imp-1",
                selected=True,
                category="项目",
                tags=["Python", "FastAPI"],
                source_fact="开发内部知识库服务",
                candidate_wording="基于 FastAPI 开发内部知识库问答服务",
                responsibility_level="负责模块",
                verification_status="待确认",
                boundary="后端接口与检索链路",
                duplicate_action="create",
            ),
            ImportedClaimCommitItem(
                temp_id="imp-2",
                selected=False,
                category="项目",
                source_fact="未勾选条目",
                candidate_wording="未勾选条目",
                responsibility_level="参与",
                verification_status="待确认",
                duplicate_action="create",
            ),
        ],
    )

    result = commit_resume_import(db=db, req=req)
    assert result.mode == "ledger_only"
    assert result.created_claims_count == 1
    assert result.updated_claims_count == 0
    assert result.skipped_claims_count == 0
    assert result.resume is None
    assert result.bound_nodes_count == 0

    stored_claims = ClaimRepository(db).list_all()
    assert len(stored_claims) == 1
    assert stored_claims[0].verification_status == "待确认"
    assert stored_claims[0].sources[0].type == "resume_import"
    assert stored_claims[0].sources[0].location == "old_resume.pdf"
    assert ResumeRepository(db).list_all() == []


def test_commit_ledger_and_resume_binds_created_updated_and_skipped_claims_and_creates_snapshot(
    tmp_path: Path,
):
    db = DatabaseManager(tmp_path / "ws")
    db.init_db()
    claim_repo = ClaimRepository(db)

    claim_repo.upsert(
        ClaimRecord(
            id="claim-keep-01",
            category="实习",
            source_fact="原已确认实习事实",
            candidate_wording="原已确认实习表述",
            responsibility_level="负责模块",
            verification_status="已确认",
            allowed_uses=["简历", "面试"],
        )
    )
    claim_repo.upsert(
        ClaimRecord(
            id="claim-overwrite-01",
            category="项目",
            source_fact="旧项目事实",
            candidate_wording="旧项目表述",
            responsibility_level="参与",
            verification_status="待确认",
            allowed_uses=["简历"],
        )
    )

    draft = CanonicalResumeContent(
        profile=ProfileInfo(name="林知远", target_role="AI 全栈工程师"),
        education=[
            EducationItem(
                id="edu-1", school="浙江某大学", major_degree="软件工程 硕士", dates="2024.09 - 2027.06"
            )
        ],
        experience=[
            ExperienceItem(
                id="exp-1",
                organization="星辰科技",
                role="AI 后端实习生",
                dates="2025.06 - 2025.09",
                bullets=[
                    BulletItem(id="exp-1-b1", text="原已确认实习表述", claim_id="imp-skip"),
                    BulletItem(id="exp-1-b2", text="未勾选经历不应绑定", claim_id="imp-unselected"),
                ],
            )
        ],
        projects=[
            ProjectItem(
                id="proj-1",
                name="智能平台",
                dates="2025.10 - 2026.02",
                bullets=[
                    BulletItem(id="proj-1-b1", text="新创建项目表述", claim_id="imp-new"),
                    BulletItem(id="proj-1-b2", text="覆盖后的项目表述", claim_id="imp-over"),
                ],
            )
        ],
        skills=[
            SkillItem(id="skill-1", label="后端：", text="Python / FastAPI", claim_id="imp-new")
        ],
    )

    req = ResumeImportCommitRequest(
        mode="ledger_and_resume",
        source_label="linzhiyuan.docx",
        resume_title="林知远 · AI 全栈主简历",
        target_role="AI 全栈工程师",
        template_id="asu-default",
        resume_draft=draft,
        claims=[
            ImportedClaimCommitItem(
                temp_id="imp-skip",
                selected=True,
                category="实习",
                source_fact="重复的实习事实",
                candidate_wording="重复的实习表述",
                responsibility_level="负责模块",
                verification_status="待确认",
                duplicate_of_claim_id="claim-keep-01",
                duplicate_action="skip",
            ),
            ImportedClaimCommitItem(
                temp_id="imp-over",
                selected=True,
                category="项目",
                source_fact="覆盖后的项目事实",
                candidate_wording="覆盖后的项目表述",
                responsibility_level="主导方案或交付",
                verification_status="待确认",
                duplicate_of_claim_id="claim-overwrite-01",
                duplicate_action="overwrite",
            ),
            ImportedClaimCommitItem(
                temp_id="imp-new",
                selected=True,
                category="项目",
                source_fact="全新拆出的项目事实",
                candidate_wording="新创建项目表述",
                responsibility_level="负责模块",
                verification_status="待确认",
                duplicate_action="create",
            ),
            ImportedClaimCommitItem(
                temp_id="imp-unselected",
                selected=False,
                category="实习",
                source_fact="不想导入的条目",
                candidate_wording="不想导入的表述",
                responsibility_level="参与",
                verification_status="待确认",
                duplicate_action="create",
            ),
        ],
    )

    result = commit_resume_import(db=db, req=req)
    assert result.mode == "ledger_and_resume"
    assert result.created_claims_count == 1
    assert result.updated_claims_count == 1
    assert result.skipped_claims_count == 1
    assert result.resume is not None
    assert result.bound_nodes_count == 4  # exp-1-b1, proj-1-b1, proj-1-b2, skill-1

    # Verify skipped claim was untouched
    kept = claim_repo.get("claim-keep-01")
    assert kept is not None and kept.candidate_wording == "原已确认实习表述"

    # Verify overwritten claim was updated
    overwritten = claim_repo.get("claim-overwrite-01")
    assert overwritten is not None and overwritten.candidate_wording == "覆盖后的项目表述"

    # Verify resume bullet bindings
    saved_resume = ResumeRepository(db).get(result.resume.id)
    assert saved_resume is not None
    assert saved_resume.content.experience[0].bullets[0].claim_id == "claim-keep-01"
    assert saved_resume.content.experience[0].bullets[1].claim_id is None
    new_claim_id = saved_resume.content.projects[0].bullets[0].claim_id
    assert new_claim_id is not None and new_claim_id.startswith("claim-imp-")
    assert saved_resume.content.projects[0].bullets[1].claim_id == "claim-overwrite-01"
    assert saved_resume.content.skills[0].claim_id == new_claim_id

    # Verify initial snapshot created
    snapshots = SnapshotRepository(db).list_by_resume(saved_resume.id)
    assert len(snapshots) == 1
    assert snapshots[0]["trigger_type"] == "auto"
    assert snapshots[0]["label"] == "AI 导入初始版本"
