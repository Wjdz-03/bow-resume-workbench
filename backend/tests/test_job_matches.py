import asyncio
import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
import httpx

from app.config import AppConfig
from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.matches import JobMatchRepository
from app.db.repositories.resumes import ResumeRepository
from app.main import create_app
from app.schemas.matches import (
    DeriveResumeRequest,
    HardRequirementItem,
    JobMatchRecord,
    MatchMatrixItem,
)
from app.schemas.resume import BulletItem, ProjectItem
from app.services.demo_seeder import seed_demo_workspace
from app.services.env_store import LlmRuntimeConfig
from app.services.job_match_ai import (
    stream_job_match_analysis,
    validate_and_normalize_match_payload,
)
from app.services.resume_deriver import derive_resumes_from_match


def _cfg(tmp_path: Path) -> AppConfig:
    return AppConfig(
        workspace_dir=tmp_path / "workspace_real",
        demo_workspace_dir=tmp_path / "workspace_demo",
        preferred_temp_dir=tmp_path / "temp",
        env_file=tmp_path / ".env",
        llm_base_url="",
        llm_api_key="",
        llm_model="",
    )


def _parse_sse(chunks: list[str]) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in "".join(chunks).split("\n\n"):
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


def test_validate_and_normalize_match_payload_strips_hallucinated_claims_and_downgrades_unconfirmed(
    tmp_path: Path,
) -> None:
    db = DatabaseManager(tmp_path / "demo")
    db.init_db()
    seed_demo_workspace(db)
    claims_by_id = {c.id: c for c in ClaimRepository(db).list_all()}

    raw = {
        "verdict": "建议投递",
        "hard_requirements": [
            {
                "requirement": "计算机硕士",
                "status": "已满足",
                "evidence": "示例大学软件工程硕士",
                "note": "综合评分：92%",
            }
        ],
        "matrix": [
            {
                "requirement": "RAG 检索性能优化",
                "importance": "核心必备",
                "status": "已匹配",
                "claim_ids": ["demo-claim-001", "fake-claim-999"],
                "evidence": "P95 降至 650ms",
                "risk_or_next_step": "重点展示",
            },
            {
                "requirement": "多级缓存灰度优化",
                "importance": "重要加分",
                "status": "已匹配",
                "claim_ids": ["demo-claim-005"],  # 待确认!
                "evidence": "灰度命中率提升",
                "risk_or_next_step": "补齐压测口径",
            },
        ],
    }

    verdict, hard, matrix, notes = validate_and_normalize_match_payload(
        raw, claims_by_id=claims_by_id
    )
    assert verdict == "建议投递"
    assert len(hard) == 1
    assert "92%" not in hard[0].note

    assert matrix[0].claim_ids == ["demo-claim-001"]
    assert matrix[0].status == "已匹配"
    # Row 2 only bound unconfirmed demo-claim-005 -> must be downgraded deterministically!
    assert matrix[1].status == "证据不足"
    assert any("fake-claim-999" in n for n in notes)
    assert any("降级为「证据不足」" in n for n in notes)


def test_stream_job_match_analysis_persists_and_redacts_pii(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "demo")
    db.init_db()
    seed_demo_workspace(db)

    claims = ClaimRepository(db).list_all()
    source_resume = ResumeRepository(db).get("demo-res-main")
    repo = JobMatchRepository(db)

    sent_payloads: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent_payloads.append(json.loads(request.content.decode("utf-8")))
        reply = json.dumps(
            {
                "verdict": "补充材料后投递",
                "hard_requirements": [
                    {
                        "requirement": "硕士学历",
                        "status": "已满足",
                        "evidence": "软件工程硕士在读",
                        "note": "",
                    }
                ],
                "matrix": [
                    {
                        "requirement": "异步任务调度可靠性",
                        "importance": "核心必备",
                        "status": "表达缺口",
                        "claim_ids": ["demo-claim-002", "ghost-claim-01"],
                        "evidence": "3 次指数退避与 12 组故障注入",
                        "risk_or_next_step": "突出长耗时任务重试治理",
                    }
                ],
            },
            ensure_ascii=False,
        )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"role": "assistant", "content": reply}}]},
        )

    llm_cfg = LlmRuntimeConfig(
        base_url="http://127.0.0.1:3425/v1",
        api_key="",
        model="gpt-4o-mini",
        redact_pii=True,
    )

    async def run() -> list[str]:
        out: list[str] = []
        async for chunk in stream_job_match_analysis(
            llm_config=llm_cfg,
            repo=repo,
            claims=claims,
            source_resume=source_resume,
            match_id=None,
            company="星辰示例云",
            role="AI 后端工程师",
            jd_text="要求：林知远背景匹配检查，熟悉异步任务调度与 RAG。",
            transport=httpx.MockTransport(handler),
        ):
            out.append(chunk)
        return out

    events = _parse_sse(asyncio.run(run()))
    assert "林知远" not in json.dumps(sent_payloads[0], ensure_ascii=False)
    assert any(ev == "warning" and "ghost-claim-01" in d["message"] for ev, d in events)

    res_events = [d for ev, d in events if ev == "result"]
    assert len(res_events) == 1
    saved = res_events[0]["match"]
    assert saved["company"] == "星辰示例云"
    assert saved["verdict"] == "补充材料后投递"
    assert saved["matrix"][0]["claim_ids"] == ["demo-claim-002"]
    assert repo.get(saved["id"]) is not None


def test_derive_dual_resumes_reorders_projects_attaches_gap_comments_and_computes_pool(
    tmp_path: Path,
) -> None:
    db = DatabaseManager(tmp_path / "demo")
    db.init_db()
    seed_demo_workspace(db)

    resumes_repo = ResumeRepository(db)
    claims_repo = ClaimRepository(db)
    comments_repo = CommentRepository(db)
    matches_repo = JobMatchRepository(db)

    # Add a 2nd lower-priority project first on demo-res-main so we verify reordering!
    mother = resumes_repo.get("demo-res-main")
    assert mother is not None
    unrelated_proj = ProjectItem(
        id="proj-unrelated",
        organization="课程实践",
        name="校园课表小工具",
        subtitle="基础表单",
        dates="2024.03 - 2024.06",
        bullets=[BulletItem(id="ub-1", label="功能：", text="实现基础查询。")],
    )
    # Remove demo-claim-004 from school so we also verify recommended_claim_ids pool!
    updated_content = mother.content.model_copy(deep=True)
    updated_content.projects = [unrelated_proj, *updated_content.projects]
    updated_content.school = []
    mother = resumes_repo.update(mother.model_copy(update={"content": updated_content}))

    match = matches_repo.create(
        JobMatchRecord(
            id="match-derive-test",
            company="星海示例科技",
            role="RAG 工程实习生",
            jd_text="负责 RAG 检索与异步调度。",
            verdict="补充材料后投递",
            hard_requirements=[
                HardRequirementItem(
                    requirement="硕士在读", status="已满足", evidence="示例大学"
                )
            ],
            matrix=[
                MatchMatrixItem(
                    requirement="混合检索与延迟优化",
                    importance="核心必备",
                    status="已匹配",
                    claim_ids=["demo-claim-001"],
                    evidence="P95 降至 650ms",
                    risk_or_next_step="置顶项目",
                ),
                MatchMatrixItem(
                    requirement="异步任务幂等重试",
                    importance="核心必备",
                    status="表达缺口",
                    claim_ids=["demo-claim-002"],
                    evidence="状态机与 3 次退避",
                    risk_or_next_step="补充业务吞吐背景",
                ),
                MatchMatrixItem(
                    requirement="技术分享与实践文档沉淀",
                    importance="重要加分",
                    status="已匹配",
                    claim_ids=["demo-claim-004"],  # Confirmed & NOT in mother resume!
                    evidence="组织 2 次分享",
                    risk_or_next_step="补入校园/项目板块",
                ),
            ],
        )
    )

    result = derive_resumes_from_match(
        match=match,
        req=DeriveResumeRequest(
            source_resume_id=mother.id,
            edition="dual",
            attach_gap_comments=True,
        ),
        resumes_repo=resumes_repo,
        claims_repo=claims_repo,
        comments_repo=comments_repo,
    )

    assert len(result.created_resumes) == 2
    hr_res, tech_res = result.created_resumes
    assert hr_res.audience == "hr"
    assert tech_res.audience == "tech"
    assert hr_res.paired_resume_id == tech_res.id
    assert tech_res.paired_resume_id == hr_res.id
    assert hr_res.match_id == match.id
    assert tech_res.match_id == match.id

    # Project with demo-claim-001 must have moved BEFORE proj-unrelated!
    assert result.reordered_projects is True
    assert hr_res.content.projects[0].id == "proj-1"
    assert hr_res.content.projects[1].id == "proj-unrelated"
    # Mother resume must NOT be mutated!
    mother_after = resumes_repo.get(mother.id)
    assert mother_after is not None
    assert mother_after.content.projects[0].id == "proj-unrelated"

    # Expressive gap row must have attached ai_match warning comment on BOTH derived resumes!
    assert result.attached_comment_count == 2
    hr_comments = comments_repo.list_by_resume(hr_res.id, author_type="ai_match")
    assert len(hr_comments) == 1
    assert hr_comments[0].claim_id == "demo-claim-002"
    assert hr_comments[0].severity == "warning"
    assert "JD 表达缺口" in hr_comments[0].body

    # Confirmed demo-claim-004 not in mother resume must appear in recommended pool!
    assert result.recommended_claim_ids == ["demo-claim-004"]


def test_matches_rest_api_crud_and_demo_seed_e2e(tmp_path: Path) -> None:
    cfg = _cfg(tmp_path)
    app = create_app(config=cfg)
    with TestClient(app) as client:
        # Switch to demo mode -> demo-match-001 should be pre-seeded!
        assert client.post("/api/workspace/switch-mode", json={"mode": "demo"}).status_code == 200
        demo_list = client.get("/api/matches")
        assert demo_list.status_code == 200
        items = demo_list.json()
        assert len(items) == 1
        assert items[0]["id"] == "demo-match-001"
        assert items[0]["verdict"] == "补充材料后投递"

        # Derive single HR resume from demo-match-001 via API
        derived = client.post(
            "/api/matches/demo-match-001/derive-resume",
            json={
                "source_resume_id": "demo-res-main",
                "edition": "hr",
                "attach_gap_comments": True,
            },
        )
        assert derived.status_code == 201
        d_body = derived.json()
        assert len(d_body["created_resumes"]) == 1
        new_id = d_body["created_resumes"][0]["id"]
        assert d_body["created_resumes"][0]["match_id"] == "demo-match-001"
        assert d_body["attached_comment_count"] == 2  # mx-2 & mx-3 are 表达缺口!

        # Verify comments exist on derived resume
        cms = client.get(f"/api/resumes/{new_id}/comments?author_type=ai_match").json()
        assert len(cms) == 2

        # Create, update, delete a custom match
        created = client.post(
            "/api/matches",
            json={"company": "新测试公司", "role": "全栈工程师", "jd_text": "React + FastAPI"},
        )
        assert created.status_code == 201
        cid = created.json()["id"]

        updated = client.put(
            f"/api/matches/{cid}",
            json={"verdict": "建议投递"},
        )
        assert updated.status_code == 200
        assert updated.json()["verdict"] == "建议投递"

        deleted = client.delete(f"/api/matches/{cid}")
        assert deleted.status_code == 200
        assert client.get(f"/api/matches/{cid}").status_code == 404
