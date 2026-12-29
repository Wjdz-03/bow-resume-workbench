from __future__ import annotations

from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.config import AppConfig
from app.db.repositories.resumes import ResumeRepository
from app.main import create_app
from app.schemas.resume import BulletItem, CanonicalResumeContent, ProfileInfo, ProjectItem, ResumeRecord


def _make_config(tmp_path: Path) -> AppConfig:
    return AppConfig(
        workspace_dir=tmp_path / "workspace",
        demo_workspace_dir=tmp_path / "workspace_demo",
        env_file=tmp_path / ".env",
    )


def _seed_resume(app, resume_id: str = "res-app-1") -> ResumeRecord:
    db = app.state.workspace.active_db()
    return ResumeRepository(db).create(
        ResumeRecord(
            id=resume_id,
            title="投递测试简历 v1",
            target_role="AI 全栈工程师",
            audience="tech",
            content=CanonicalResumeContent(
                profile=ProfileInfo(name="林测试", target_role="AI 全栈工程师"),
                projects=[
                    ProjectItem(
                        id="p1",
                        name="原始项目甲",
                        bullets=[
                            BulletItem(
                                id="b1",
                                label="核心结果：",
                                text="投递时刻冻结的原始版本文案 ALPHA-2026。",
                            )
                        ],
                    )
                ],
            ),
        )
    )


def test_application_crud_and_immutable_snapshot_freeze(tmp_path: Path) -> None:
    app = create_app(config=_make_config(tmp_path))
    resume = _seed_resume(app)
    client = TestClient(app)

    # 1. Create application linked to resume -> auto-freezes immutable snapshot
    create_resp = client.post(
        "/api/applications",
        json={
            "company": "星云科技",
            "role": "AI 应用开发实习生",
            "applied_date": "2026-12-20",
            "status": "面试",
            "resume_id": resume.id,
            "evidence_note": "收到 HR 一面邮件邀请",
            "next_step": "准备周四下午技术一面",
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["company"] == "星云科技"
    assert created["status"] == "面试"
    assert created["snapshot_id"] is not None
    snap_id = created["snapshot_id"]

    # 2. Heavily mutate live resume AFTER applying
    mutated = resume.content.model_copy(deep=True)
    mutated.projects[0].bullets[0].text = "后来大幅改写的新文案 BETA-9999。"
    put_res = client.put(
        f"/api/resumes/{resume.id}",
        json={"content": mutated.model_dump(mode="json")},
    )
    assert put_res.status_code == 200

    # 3. Preview frozen snapshot -> must still show ALPHA-2026, NEVER BETA-9999!
    prev_resp = client.get(f"/api/resumes/{resume.id}/snapshots/{snap_id}/preview")
    assert prev_resp.status_code == 200
    prev_data = prev_resp.json()
    assert "ALPHA-2026" in prev_data["html"]
    assert "BETA-9999" not in prev_data["html"]

    # 4. List & filter & funnel counts
    list_resp = client.get("/api/applications")
    assert list_resp.status_code == 200
    body = list_resp.json()
    assert len(body["items"]) == 1
    assert body["funnel_counts"]["面试"] == 1
    assert body["funnel_counts"]["Offer"] == 0

    filtered = client.get("/api/applications", params={"status": "面试", "q": "星云"})
    assert filtered.status_code == 200
    assert len(filtered.json()["items"]) == 1

    # 5. Update status to Offer with structured offer_details (without losing frozen snapshot)
    upd = client.put(
        f"/api/applications/{created['id']}",
        json={
            "status": "Offer",
            "evidence_note": "收到正式电子 Offer 邮件",
            "offer_details": {
                "city": "杭州",
                "deadline": "2027-01-05",
                "compensation_summary": "月薪 24k × 15 薪，公积金 12%",
            },
        },
    )
    assert upd.status_code == 200
    assert upd.json()["status"] == "Offer"
    assert upd.json()["snapshot_id"] == snap_id
    assert upd.json()["offer_details"]["city"] == "杭州"

    # 6. Delete
    del_resp = client.delete(f"/api/applications/{created['id']}")
    assert del_resp.status_code == 200
    assert del_resp.json()["deleted"] is True


def test_offer_comparator_excludes_missing_dimensions_and_detects_tradeoffs(
    tmp_path: Path,
) -> None:
    app = create_app(config=_make_config(tmp_path))
    client = TestClient(app)

    offer_a = client.post(
        "/api/applications",
        json={
            "company": "星云科技",
            "role": "AI 全栈工程师",
            "status": "Offer",
            "offer_details": {
                "city": "杭州",
                "deadline": "2027-01-05",
                "compensation_summary": "25k × 15，签字费 2w",
                "uncertainties": ["新业务线盈利周期尚未公开"],
                "negotiation_points": ["可谈签字费与入职时间"],
                "dimensions": {
                    "compensation": {
                        "fact": "总包较高，现金占比高",
                        "score": 5,
                        "evidence": "Offer 邮件正文",
                    },
                    "growth": {
                        "fact": "核心 AI 平台团队，直属架构师带教",
                        "score": 4,
                        "evidence": "二面主管交流记录",
                    },
                    "team": {
                        "fact": "工程氛围好但迭代节奏快",
                        "score": 3,
                        "evidence": "团队成员沟通",
                    },
                    "stability": {
                        "fact": "",
                        "score": None,
                        "evidence": "",
                        "pending_question": "向 HR 确认该产品线今年预算与编制",
                    },
                    "personal_cost": {
                        "fact": "通勤 45 分钟，房租中等",
                        "score": 3,
                        "evidence": "个人测算",
                    },
                },
            },
        },
    ).json()

    offer_b = client.post(
        "/api/applications",
        json={
            "company": "青禾数科",
            "role": "金融科技研发工程师",
            "status": "Offer",
            "offer_details": {
                "city": "上海",
                "deadline": "2027-01-08",
                "compensation_summary": "20k × 14，补充公积金与餐补",
                "uncertainties": ["具体分配部门需入职后双选"],
                "negotiation_points": ["薪资定级空间小，可谈入职前实习衔接"],
                "dimensions": {
                    "compensation": {
                        "fact": "现金略低但五险一金顶格",
                        "score": 3,
                        "evidence": "HR 书面说明",
                    },
                    "growth": {
                        "fact": "规范化培训完善，但业务偏传统",
                        "score": 3,
                        "evidence": "HR 宣讲资料",
                    },
                    "team": {
                        "fact": "作息规律，965 稳定节奏",
                        "score": 4,
                        "evidence": "学长内部反馈",
                    },
                    "stability": {
                        "fact": "国企控股数科子公司，抗周期强",
                        "score": 5,
                        "evidence": "公司年报与股权结构",
                    },
                    "personal_cost": {
                        "fact": "离家较近且有宿舍过渡",
                        "score": 4,
                        "evidence": "个人核实",
                    },
                },
            },
        },
    ).json()

    # Compare with equal weights (20 each = 100)
    cmp_resp = client.post(
        "/api/applications/compare-offers",
        json={
            "application_ids": [offer_a["id"], offer_b["id"]],
            "weights": {
                "compensation": 30,
                "growth": 25,
                "team": 15,
                "stability": 15,
                "personal_cost": 15,
            },
        },
    )
    assert cmp_resp.status_code == 200
    res = cmp_resp.json()

    by_id = {entry["application_id"]: entry for entry in res["offers"]}
    a_entry = by_id[offer_a["id"]]
    b_entry = by_id[offer_b["id"]]

    # Offer A omits stability (weight 15): denominator MUST be 85 (NOT 100 with 0 score!)
    # Expected A weighted score = (30*5 + 25*4 + 15*3 + 15*3) / 85 = 340 / 85 = 4.00
    assert a_entry["covered_weight_pct"] == pytest.approx(85.0, abs=0.1)
    assert a_entry["weighted_score"] == pytest.approx(4.0, abs=0.01)
    assert "stability" in a_entry["missing_dimensions"]

    # Expected B weighted score = (30*3 + 25*3 + 15*4 + 15*5 + 15*4) / 100 = 360 / 100 = 3.60
    assert b_entry["covered_weight_pct"] == pytest.approx(100.0, abs=0.1)
    assert b_entry["weighted_score"] == pytest.approx(3.6, abs=0.01)

    # Pending confirmations must explicitly list Offer A's missing stability dimension
    assert any(
        p["application_id"] == offer_a["id"] and p["dimension"] == "stability"
        for p in res["pending_confirmations"]
    )
    # Tradeoffs ("选 A 放弃什么 / 选 B 放弃什么") must capture each competitor's higher-scoring dimensions
    assert len(res["tradeoffs"]) == 2
    a_tradeoff = next(t for t in res["tradeoffs"] if t["chosen_id"] == offer_a["id"])
    assert any("稳定性与风险" in g for g in a_tradeoff["given_up"])
    b_tradeoff = next(t for t in res["tradeoffs"] if t["chosen_id"] == offer_b["id"])
    assert any("薪资结构" in g for g in b_tradeoff["given_up"])

    # Reject comparing fewer than 2 offers
    bad = client.post(
        "/api/applications/compare-offers",
        json={"application_ids": [offer_a["id"]]},
    )
    assert bad.status_code == 422


def test_demo_workspace_seeds_applications_and_offers(tmp_path: Path) -> None:
    app = create_app(config=_make_config(tmp_path))
    client = TestClient(app)

    assert client.post("/api/workspace/switch-mode", json={"mode": "demo"}).status_code == 200
    resp = client.get("/api/applications")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["items"]) >= 4
    offers = [item for item in data["items"] if item["status"] == "Offer"]
    assert len(offers) >= 2
    assert all(item["snapshot_id"] for item in offers)
