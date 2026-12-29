from pathlib import Path

from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.resumes import ResumeRepository
from app.db.repositories.settings import SettingsRepository
from app.db.repositories.snapshots import SnapshotRepository
from app.schemas.claims import ClaimRecord, ClaimSource, InterviewDetails
from app.schemas.comments import CommentCreateRequest, CommentUpdateRequest, GateIssue
from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    ExperienceItem,
    ProfileInfo,
    ProjectItem,
    ResumeRecord,
    SkillItem,
    SubProjectItem,
)
from app.services.asu_io import export_ledger_json, import_asu_html, import_ledger_json
from app.services.demo_seeder import seed_demo_workspace
from app.services.gate_validator import validate_claim_ledger_dict


def _make_claim(claim_id: str, status: str = "已确认", category: str = "项目") -> ClaimRecord:
    return ClaimRecord(
        id=claim_id,
        category=category,
        tags=["python", "rag"],
        source_fact="完成检索服务设计与单元验证。",
        candidate_wording="负责检索服务设计与验证。",
        sources=[ClaimSource(type="repo", location="https://example.com/repo", public=True)],
        responsibility_level="负责模块",
        verification_status=status,
        allowed_uses=["简历"],
        interview_details=InterviewDetails(
            decisions=["拆分检索与生成"],
            difficulties=["召回排序"],
            verification=["回归样例"],
            result="通过验证",
        ),
        boundary="仅负责检索链路。",
        risk_notes=[],
        last_verified="2026-12-01" if status == "已确认" else None,
    )


def _make_resume(resume_id: str = "res-1", title: str = "主简历") -> ResumeRecord:
    return ResumeRecord(
        id=resume_id,
        title=title,
        target_role="AI 应用开发工程师",
        content=CanonicalResumeContent(
            profile=ProfileInfo(name="林知远", target_role="AI 应用开发工程师"),
            experience=[
                ExperienceItem(
                    id="exp-1",
                    organization="示例科技",
                    role="研发实习生",
                    dates="2025.07 - 2025.11",
                    sub_projects=[
                        SubProjectItem(
                            id="sub-1",
                            name="示例子项目",
                            bullets=[
                                BulletItem(
                                    id="sb-1",
                                    label="工程：",
                                    text="实现检索重排链路。",
                                    claim_id="claim-001",
                                )
                            ],
                        )
                    ],
                )
            ],
            projects=[
                ProjectItem(
                    id="proj-1",
                    name="示例智能检索平台",
                    dates="2025.01 - 2025.06",
                    bullets=[
                        BulletItem(
                            id="pb-1",
                            text="支持文档切片和引用溯源。",
                            claim_id="claim-001",
                        )
                    ],
                )
            ],
            skills=[SkillItem(id="sk-1", label="语言：", text="Python", claim_id="claim-001")],
        ),
    )


def test_claim_repository_crud_filters_and_find_references(tmp_path: Path):
    db = DatabaseManager(tmp_path / "ws")
    db.init_db()
    claims_repo = ClaimRepository(db)
    resumes_repo = ResumeRepository(db)

    c1 = claims_repo.upsert(_make_claim("claim-001", status="已确认", category="项目"))
    claims_repo.upsert(_make_claim("claim-002", status="待确认", category="实习"))
    assert claims_repo.get("claim-001") is not None
    assert len(claims_repo.list_all()) == 2
    assert [c.id for c in claims_repo.list_all(category="实习")] == ["claim-002"]
    assert [c.id for c in claims_repo.list_all(status="已确认")] == ["claim-001"]
    assert [c.id for c in claims_repo.list_all(query="检索")] == ["claim-001", "claim-002"]

    c1.candidate_wording = "更新后的表述。"
    updated = claims_repo.upsert(c1)
    assert updated.candidate_wording == "更新后的表述。"

    resumes_repo.create(_make_resume())
    refs = claims_repo.find_references("claim-001")
    node_ids = {ref["node_id"] for ref in refs}
    assert node_ids == {
        "experience.exp-1.sub_projects.sub-1.bullets.sb-1",
        "projects.proj-1.bullets.pb-1",
        "skills.sk-1",
    }
    assert all(ref["resume_id"] == "res-1" and ref["resume_title"] == "主简历" for ref in refs)

    assert claims_repo.delete("claim-002") is True
    assert claims_repo.delete("claim-missing") is False


def test_resume_snapshot_comment_and_settings_repositories(tmp_path: Path):
    db = DatabaseManager(tmp_path / "ws")
    db.init_db()
    resumes = ResumeRepository(db)
    snaps = SnapshotRepository(db)
    comments = CommentRepository(db)
    settings = SettingsRepository(db)

    created = resumes.create(_make_resume("res-a", "原始简历"))
    cloned = resumes.clone(
        "res-a",
        "HR 版简历",
        audience="hr",
        paired_resume_id="res-a",
    )
    assert cloned.id != created.id
    assert cloned.title == "HR 版简历"
    assert cloned.audience == "hr"
    assert cloned.paired_resume_id == "res-a"
    assert len(resumes.list_all()) == 2

    cloned.title = "HR 版（已更新）"
    assert resumes.update(cloned).title == "HR 版（已更新）"

    s1 = snaps.create(
        resume_id="res-a",
        trigger_type="export",
        label="PDF 导出",
        content_json='{"ok": true}',
        content_hash="abc123",
        export_dir="exports/s1",
        pdf_path="exports/s1/resume.pdf",
        artifact_format="pdf",
        primary_artifact_path="exports/s1/resume.pdf",
    )
    assert snaps.get(s1["id"]) is not None
    assert len(snaps.list_by_resume("res-a")) == 1
    assert snaps.find_by_content_hash("res-a", "abc123", format_filter="pdf")["id"] == s1["id"]
    assert snaps.find_by_content_hash("res-a", "abc123", format_filter="latex") is None

    user_cm = comments.create(
        "res-a",
        CommentCreateRequest(node_id="projects.proj-1", body="用户批注", author_type="user"),
    )
    updated_cm = comments.update(user_cm.id, CommentUpdateRequest(severity="warning", status="open"))
    assert updated_cm is not None and updated_cm.severity == "warning"

    synced1 = comments.sync_gate_comments(
        "res-a",
        [
            GateIssue(
                code="UNBOUND_BULLET",
                severity="warning",
                node_id="projects.proj-1.bullets.pb-1",
                message="该要点未绑定 Claim",
            )
        ],
    )
    assert len(synced1) == 1
    assert comments.get(user_cm.id) is not None

    synced2 = comments.sync_gate_comments(
        "res-a",
        [
            GateIssue(
                code="PLACEHOLDER_TEXT",
                severity="blocker",
                node_id="experience.exp-1",
                message="存在占位符",
            )
        ],
    )
    assert len(synced2) == 1
    assert synced2[0].severity == "blocker"
    assert comments.get(user_cm.id) is not None
    assert comments.get(synced1[0].id) is None

    assert comments.delete(user_cm.id) is True
    assert resumes.delete(cloned.id) is True

    settings.set("strict_evidence", True)
    settings.set("default_template", "asu-default")
    assert settings.get("strict_evidence") is True
    assert settings.get("missing", "fallback") == "fallback"
    assert settings.get_all()["default_template"] == "asu-default"


def test_seed_demo_workspace_is_idempotent_and_creates_paired_resumes(tmp_path: Path):
    db = DatabaseManager(tmp_path / "demo")
    db.init_db()

    seed_demo_workspace(db)
    claims_repo = ClaimRepository(db)
    resumes_repo = ResumeRepository(db)
    comments_repo = CommentRepository(db)

    claims = claims_repo.list_all()
    resumes = resumes_repo.list_all()
    assert len(claims) == 6
    statuses = {c.verification_status for c in claims}
    assert {"已确认", "待确认", "已过期"}.issubset(statuses)

    assert len(resumes) == 3
    hr = next(r for r in resumes if r.audience == "hr")
    tech = next(r for r in resumes if r.audience == "tech")
    assert hr.paired_resume_id == tech.id
    assert tech.paired_resume_id == hr.id

    all_comments = [
        cm for r in resumes for cm in comments_repo.list_by_resume(r.id, status="open")
    ]
    assert len(all_comments) == 3
    assert {"user", "gate"}.issubset({cm.author_type for cm in all_comments})

    # Re-running must be a no-op
    seed_demo_workspace(db)
    assert len(claims_repo.list_all()) == 6
    assert len(resumes_repo.list_all()) == 3

    # Verify demo ledger exports cleanly under ASu schema v1
    ledger = export_ledger_json(claims, profile={"candidate_id": "demo-lin", "target_roles": ["AI 应用开发工程师"], "updated_at": "2026-12-01"})
    assert validate_claim_ledger_dict(ledger) == []

    # Verify demo resumes have zero spurious warnings and expected gate outcomes
    from app.services.gate_validator import evaluate_resume_gates

    claims_by_id = {c.id: c for c in claims}
    main_res = next(r for r in resumes if r.audience == "general")
    main_gate = evaluate_resume_gates(main_res, claims_by_id)
    assert main_gate.can_export_final is True
    assert main_gate.blocker_count == 0
    assert main_gate.warning_count == 0

    tech_gate = evaluate_resume_gates(tech, claims_by_id, paired_resume=hr)
    assert tech_gate.can_export_final is True
    assert tech_gate.blocker_count == 0
    assert tech_gate.warning_count == 0

    hr_gate = evaluate_resume_gates(hr, claims_by_id, paired_resume=tech)
    assert hr_gate.can_export_final is False
    assert hr_gate.blocker_count == 1
    assert hr_gate.warning_count == 0
    assert hr_gate.issues[0].code == "UNCONFIRMED_CLAIM"
    assert hr_gate.issues[0].claim_id == "demo-claim-005"


def test_ledger_export_validate_and_import_roundtrip():
    original = [_make_claim("claim-101"), _make_claim("claim-102", status="待确认")]
    payload = export_ledger_json(
        original,
        profile={
            "candidate_id": "cand-demo",
            "target_roles": ["后端工程师"],
            "updated_at": "2026-12-01",
        },
    )
    assert validate_claim_ledger_dict(payload) == []

    imported, errors = import_ledger_json(payload)
    assert errors == []
    assert [c.id for c in imported] == ["claim-101", "claim-102"]
    assert imported[0].candidate_wording == original[0].candidate_wording

    bad_claims, bad_errors = import_ledger_json({"schema_version": 99, "claims": []})
    assert bad_claims == []
    assert len(bad_errors) > 0


import pytest


def test_import_asu_html_parses_asu_multisheet_and_classic_18_fixtures():
    asu_fixture = """<!doctype html>
    <html lang="zh-CN"><body>
      <main class="sheet">
        <header class="header-grid">
          <div>
            <h1>林知远</h1>
            <div class="meta-row">
              <img class="meta-icon" src="icons/phone.svg" alt="电话图标"><span>138-0000-0001</span>
              <span class="separator">|</span>
              <img class="meta-icon" src="icons/envelope.svg" alt="邮箱图标"><span>lin@example.com</span>
              <span class="separator">|</span>
              <img class="meta-icon" src="icons/wechat.svg" alt="微信图标"><span>lin-demo</span>
            </div>
            <div class="meta-row"><strong>2027 届 · AI 工程 · 检索增强</strong></div>
          </div>
          <div class="profile-photo-slot"><img src="media/avatar.png" alt="photo"></div>
        </header>
        <section class="section">
          <h2 class="section-title">教育经历</h2>
          <div class="company">
            <div class="company-name education-name">示例大学<span class="education-major">· 软件工程 · 硕士</span></div>
            <div class="company-meta">2024.09 - 2027.06</div>
          </div>
        </section>
        <section class="section"><h2 class="section-title">实习经历</h2></section>
        <section class="section">
          <div class="company">
            <img class="company-logo" src="logos/demo.svg" alt="Logo">
            <div class="company-name">示例科技 · AI 实习生</div>
            <div class="company-meta">2025.07 - 2025.11</div>
          </div>
          <article class="project">
            <div class="project-title">检索服务　|　混合召回与重排</div>
            <ul>
              <li><strong>目标：</strong>提升文档问答准确率。</li>
              <li class="nested"><strong>实现：</strong>通过 <span class="code">run_pipeline</span> 串联流程，参见 <a href="https://example.com/repo">示例仓库</a>。</li>
              <li class="nested-deep"><strong>兜底：</strong>补充超时降级。</li>
            </ul>
          </article>
        </section>
        <section class="section">
          <h2 class="section-title">项目经历</h2>
          <div class="company">
            <div class="company-name">示例个人项目 · 工作流平台</div>
            <div class="company-meta">2025.01 - 2025.06</div>
          </div>
          <article class="project">
            <div class="project-title">示例智能检索平台　|　RAG 与流式交互</div>
            <ul>
              <li><strong>职责：</strong>负责检索链路与评测脚本。</li>
            </ul>
          </article>
        </section>
      </main>
      <main class="sheet page-break">
        <section class="section">
          <article class="project">
            <div class="project-title">示例协作工具　|　任务编排</div>
            <ul><li><strong>亮点：</strong>支持断点续跑。</li></ul>
          </article>
        </section>
        <section class="section">
          <h2 class="section-title">校园经历</h2>
          <article class="project">
            <div class="project-title">分享与荣誉</div>
            <ul>
              <li><strong>奖学金：</strong>示例学业奖学金。</li>
              <li><strong>分享：</strong>组织 2 次技术分享。</li>
            </ul>
          </article>
        </section>
        <section class="section">
          <h2 class="section-title">技能与其他</h2>
          <div contenteditable="true">
            <strong>编程语言：</strong>Python　·　SQL<br>
            <strong>AI 工程：</strong>RAG　·　MCP<br>
          </div>
        </section>
      </main>
    </body></html>"""

    asu_content = import_asu_html(asu_fixture)
    assert asu_content.template.family == "asu"
    assert asu_content.profile.name == "林知远"
    assert asu_content.profile.phone == "138-0000-0001"
    assert asu_content.profile.email == "lin@example.com"
    assert asu_content.profile.wechat_or_portfolio == "lin-demo"
    assert asu_content.profile.photo == "media/avatar.png"
    assert asu_content.profile.target_role == "AI 工程"
    assert len(asu_content.education) == 1
    assert asu_content.education[0].school == "示例大学"
    assert len(asu_content.experience) == 1
    bullets = asu_content.experience[0].sub_projects[0].bullets
    assert [b.level for b in bullets] == [0, 1, 2]
    assert "`run_pipeline`" in bullets[1].text
    assert "[示例仓库](https://example.com/repo)" in bullets[1].text
    assert len(asu_content.projects) == 2
    assert len(asu_content.school) == 2
    assert len(asu_content.skills) == 2
    assert asu_content.skills[0].label == "编程语言："

    classic_fixture = """<!doctype html>
    <html lang="zh-CN"><body>
      <main class="resume-page">
        <header class="resume-header">
          <div class="identity">
            <h1>林知远</h1>
            <p class="headline">AI 应用开发工程师</p>
            <div class="contact-grid">
              <span>杭州市 · 团员</span>
              <span>出生年月：2002.05</span>
              <span>电话：138-0000-0001</span>
              <span>邮箱：lin@example.com</span>
              <span>微信：lin-demo</span>
              <span>英语：CET-6</span>
            </div>
          </div>
          <figure class="photo-frame"><img src="media/demo.png" alt="photo"></figure>
        </header>
        <section class="resume-section"><h2 class="section-title"><span>教育背景</span></h2>
          <article class="entry"><div class="entry-head"><span class="date">2024.09–2027.06</span><strong class="org">示例大学</strong><strong class="role">软件工程 硕士</strong></div><ul class="bullet-list"><li>主修软件工程与信息检索。</li></ul></article>
        </section>
        <section class="resume-section"><h2 class="section-title"><span>实习经历</span></h2>
          <article class="entry"><div class="entry-head"><span class="date">2025.07–2025.11</span><strong class="org">示例科技</strong><strong class="role">后端实习生</strong></div><ul class="bullet-list"><li>详见 https://example.com/notes 完成接口联调。</li></ul></article>
        </section>
        <section class="resume-section"><h2 class="section-title"><span>项目经历</span></h2>
          <article class="entry"><div class="entry-head"><span class="date">2025.01–2025.06</span><strong class="org">示例智能检索平台</strong><strong class="role">项目负责人</strong></div><ul class="bullet-list"><li>完成检索流水线。</li></ul></article>
        </section>
        <section class="resume-section"><h2 class="section-title"><span>技能证书</span></h2>
          <ul class="bullet-list standalone"><li>编程：Python、SQL</li><li>工程：FastAPI、Vue 3</li></ul>
        </section>
        <section class="resume-section"><h2 class="section-title"><span>校园经历与荣誉</span></h2>
          <ul class="bullet-list standalone"><li>获示例学业奖学金。</li></ul>
        </section>
        <section class="resume-section"><h2 class="section-title"><span>自我评价</span></h2>
          <p class="section-copy">重视工程验证与可维护交付。</p>
        </section>
      </main>
    </body></html>"""

    classic_content = import_asu_html(classic_fixture)
    assert classic_content.template.family == "classic-18"
    assert classic_content.profile.name == "林知远"
    assert classic_content.profile.city == "杭州市"
    assert classic_content.profile.language == "CET-6"
    assert classic_content.experience[0].bullets[0].label == ""
    assert len(classic_content.education) == 1
    assert len(classic_content.experience) == 1
    assert len(classic_content.projects) == 1
    assert len(classic_content.skills) == 2
    assert len(classic_content.school) == 1
    assert len(classic_content.self_evaluation) == 1


def test_import_asu_html_parses_both_asu_and_classic_18_templates():
    assets_root = Path.home() / ".agents" / "assets"
    asu_path = assets_root / "asu-resume" / "template.html"
    classic_path = assets_root / "templates-html" / "01-大厂极简简历模板.html"
    try:
        if not asu_path.is_file() or not classic_path.is_file():
            pytest.skip("Read-only ASu assets not installed locally")
        asu_html = asu_path.read_text(encoding="utf-8")
        classic_html = classic_path.read_text(encoding="utf-8")
    except PermissionError as exc:
        pytest.skip(f"Read-only ASu asset blocked by sandbox: {exc}")

    asu_content = import_asu_html(asu_html)
    assert asu_content.template.family == "asu"
    assert asu_content.profile.name == "姓名"
    assert len(asu_content.education) == 2
    assert len(asu_content.experience) >= 3
    assert any(sp.bullets for exp in asu_content.experience for sp in exp.sub_projects)
    assert any(b.level == 1 for exp in asu_content.experience for sp in exp.sub_projects for b in sp.bullets)
    assert len(asu_content.projects) >= 2
    assert len(asu_content.school) >= 1
    assert len(asu_content.skills) >= 4

    classic_content = import_asu_html(classic_html)
    assert classic_content.template.family == "classic-18"
    assert classic_content.profile.name == "周予安"
    assert classic_content.profile.target_role != ""
    assert len(classic_content.education) == 2
    assert len(classic_content.experience) == 2
    assert len(classic_content.projects) == 2
    assert len(classic_content.skills) == 4
    assert len(classic_content.school) == 3
    assert len(classic_content.self_evaluation) == 1


def test_import_asu_html_classic_homepage_colon_split_and_skills_url_guard():
    classic_fixture = """<!doctype html>
    <html lang="zh-CN"><body>
      <main class="resume-page">
        <header class="resume-header">
          <div class="identity">
            <h1>林知远</h1>
            <p class="headline">AI 应用开发工程师</p>
            <div class="contact-grid">
              <span>出生年月：2002:05</span>
              <span>主页：https://example.com/portfolio</span>
            </div>
          </div>
        </header>
      </main>
    </body></html>"""

    classic_content = import_asu_html(classic_fixture)
    assert classic_content.profile.birth_date == "2002:05"
    assert classic_content.profile.wechat_or_portfolio == "https://example.com/portfolio"

    asu_skills_fixture = """<!doctype html>
    <html lang="zh-CN"><body>
      <main class="sheet">
        <header class="header-grid"><div><h1>林知远</h1></div></header>
        <section class="section">
          <h2 class="section-title">技能与其他</h2>
          <div class="entry">
            <div class="entry-body">
              https://example.com/docs<br>
              语言：Python、TypeScript
            </div>
          </div>
        </section>
      </main>
    </body></html>"""

    asu_content = import_asu_html(asu_skills_fixture)
    assert len(asu_content.skills) == 2
    assert asu_content.skills[0].label == ""
    assert asu_content.skills[0].text == "https://example.com/docs"
    assert asu_content.skills[1].label == "语言："
    assert asu_content.skills[1].text == "Python、TypeScript"
