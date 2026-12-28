import sqlite3
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.config import AppConfig, get_config
from app.db.connection import DatabaseManager
from app.schemas.claims import (
    ClaimLedgerDocument,
    ClaimRecord,
    ClaimSource,
    InterviewDetails,
)
from app.schemas.comments import (
    CommentCreateRequest,
    CommentUpdateRequest,
    ExportRequest,
    ExportResult,
    GateIssue,
    GateReport,
    ResumeCommentRecord,
)
from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    EducationItem,
    ExperienceItem,
    FitSettings,
    ProfileInfo,
    ProjectItem,
    ResumeRecord,
    SchoolItem,
    SelfEvaluationItem,
    SkillItem,
    SubProjectItem,
    TemplateSettings,
)


def test_sqlite_init_enables_wal_fk_and_creates_all_tables(tmp_path: Path):
    ws = tmp_path / "ws"
    db = DatabaseManager(ws)
    db.init_db()

    assert db.db_path == ws / "workbench.db"
    assert db.db_path.exists()
    assert db.media_dir == ws / "media"
    assert db.exports_dir == ws / "exports"
    assert db.media_dir.is_dir()
    assert db.exports_dir.is_dir()

    with db.connect() as conn:
        mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        fk = conn.execute("PRAGMA foreign_keys;").fetchone()[0]
        tables = {
            row["name"]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        resume_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(resumes)").fetchall()
        }
        snapshot_cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(resume_snapshots)").fetchall()
        }
        migration_versions = {
            row["version"]
            for row in conn.execute("SELECT version FROM schema_migrations").fetchall()
        }

    assert mode.lower() == "wal"
    assert fk == 1
    expected_tables = {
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
    assert expected_tables.issubset(tables)
    assert {"audience", "paired_resume_id"}.issubset(resume_cols)
    assert {"content_hash", "artifact_format", "primary_artifact_path"}.issubset(
        snapshot_cols
    )
    assert 1 in migration_versions


def test_sqlite_connect_enforces_fk_and_rolls_back_on_error(tmp_path: Path):
    db = DatabaseManager(tmp_path / "ws")
    db.init_db()

    with pytest.raises(sqlite3.IntegrityError):
        with db.connect() as conn:
            conn.execute(
                """
                INSERT INTO resume_comments (
                    id, resume_id, node_id, author_type, severity, body, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                ("cm-1", "missing-resume", "projects.p1", "user", "info", "hi", "2026-01-01", "2026-01-01"),
            )

    with pytest.raises(RuntimeError, match="boom"):
        with db.connect() as conn:
            conn.execute(
                "INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)",
                ("k1", '"v1"', "2026-01-01"),
            )
            raise RuntimeError("boom")

    with db.connect() as conn:
        row = conn.execute("SELECT value_json FROM app_settings WHERE key = 'k1'").fetchone()
    assert row is None


def test_canonical_resume_supports_nested_sub_projects_and_all_section_claim_ids():
    content = CanonicalResumeContent(
        profile=ProfileInfo(name="林知远", target_role="AI 工程师"),
        template=TemplateSettings(fit=FitSettings()),
        education=[
            EducationItem(
                id="edu-1",
                school="示例大学",
                major_degree="软件工程 · 硕士",
                dates="2024.09 - 2027.06",
                bullets=[BulletItem(id="eb-1", text="研究方向", claim_id="c-edu")],
            )
        ],
        experience=[
            ExperienceItem(
                id="exp-1",
                organization="示例科技",
                role="研发实习生",
                dates="2025.07 - 2025.11",
                bullets=[BulletItem(id="exb-1", text="主导核心链路", claim_id="c-exp")],
                sub_projects=[
                    SubProjectItem(
                        id="sub-1",
                        name="Agent Engine",
                        bullets=[
                            BulletItem(id="sb-1", label="架构：", text="实现工具路由", level=0, claim_id="c-sub-1"),
                            BulletItem(id="sb-2", label="细节：", text="补齐重试", level=2, claim_id="c-sub-2"),
                        ],
                    )
                ],
            )
        ],
        projects=[
            ProjectItem(
                id="proj-1",
                name="示例检索平台",
                dates="2025.01 - 2025.06",
                bullets=[BulletItem(id="pb-1", text="示例问答链路", claim_id="c-proj")],
            )
        ],
        skills=[SkillItem(id="sk-1", label="语言：", text="Python", claim_id="c-sk")],
        school=[SchoolItem(id="sc-1", text="优秀研究生", claim_id="c-sc")],
        self_evaluation=[SelfEvaluationItem(id="se-1", text="重视可验证交付", claim_id="c-se")],
    )

    assert content.education[0].bullets[0].claim_id == "c-edu"
    assert content.experience[0].bullets[0].claim_id == "c-exp"
    assert content.experience[0].sub_projects[0].bullets[1].level == 2
    assert content.experience[0].sub_projects[0].bullets[1].claim_id == "c-sub-2"
    assert content.projects[0].bullets[0].claim_id == "c-proj"
    assert content.skills[0].claim_id == "c-sk"
    assert content.school[0].claim_id == "c-sc"
    assert content.self_evaluation[0].claim_id == "c-se"
    assert content.template.page_break_before == []

    record = ResumeRecord(
        id="r-1",
        title="主简历",
        target_role="AI 工程师",
        audience="general",
        template_family="asu",
        template_id="asu-default",
        content=content,
    )
    assert record.paired_resume_id is None

    with pytest.raises(ValidationError):
        BulletItem(id="bad-1", text="层级越界", level=3)

    with pytest.raises(ValidationError):
        BulletItem(id="bad-2", text="负数层级", level=-1)


def test_claim_record_enforces_status_and_responsibility_enums():
    claim = ClaimRecord(
        id="claim-001",
        source_fact="补充环境变量说明并合并 PR。",
        candidate_wording="完善快速开始流程，PR 已合并。",
        sources=[ClaimSource(type="pull_request", location="https://example.com/pr/1", public=True)],
        responsibility_level="负责模块",
        verification_status="已确认",
        allowed_uses=["简历"],
        interview_details=InterviewDetails(verification=["空目录复现"], result="已合并"),
        boundary="仅负责文档。",
        risk_notes=[],
        last_verified="2026-12-01",
    )
    doc = ClaimLedgerDocument(claims=[claim])
    assert doc.schema_version == 1

    for valid_status in ("已确认", "待确认", "已过期", "不采用"):
        ClaimRecord(**claim.model_dump(exclude={"verification_status"}), verification_status=valid_status)

    for valid_level in ("参与", "负责模块", "主导方案或交付", "项目负责人"):
        ClaimRecord(**claim.model_dump(exclude={"responsibility_level"}), responsibility_level=valid_level)

    with pytest.raises(ValidationError):
        ClaimRecord(**claim.model_dump(exclude={"verification_status"}), verification_status="未核验")

    with pytest.raises(ValidationError):
        ClaimRecord(**claim.model_dump(exclude={"responsibility_level"}), responsibility_level="总负责")


def test_comment_gate_and_export_models_match_contract():
    comment = ResumeCommentRecord(
        id="cm-1",
        resume_id="r-1",
        node_id="projects.p1.bullets.b1",
        author_type="user",
        severity="info",
        body="补充指标口径",
    )
    create_req = CommentCreateRequest(node_id="projects.p1.bullets.b1", body="补指标")
    update_req = CommentUpdateRequest(status="resolved")
    issue = GateIssue(
        code="UNCONFIRMED_CLAIM",
        severity="blocker",
        node_id="projects.p1.bullets.b1",
        message="绑定的 Claim 尚未确认",
    )
    report = GateReport(can_export_final=False, blocker_count=1, warning_count=0, issues=[issue])
    export_req = ExportRequest(format="pdf")
    export_res = ExportResult(
        snapshot_id="snap-1",
        format="pdf",
        mode="final",
        filename="resume.pdf",
        export_dir="exports/snap-1",
        html_path="exports/snap-1/resume.html",
        pdf_path="exports/snap-1/resume.pdf",
        latex_path=None,
        download_url="/api/snapshots/snap-1/download",
        gate_report=report,
    )

    assert comment.status == "open"
    assert create_req.severity == "info"
    assert update_req.status == "resolved"
    assert export_req.mode == "final"
    assert export_req.latex_template_id == "latex-asu"
    assert export_res.gate_report.can_export_final is False

    with pytest.raises(ValidationError):
        ExportRequest(format="docx")


def test_config_resolves_default_asu_paths_and_temp_fallback(tmp_path: Path):
    preferred_temp = tmp_path / "temp"
    cfg = AppConfig(
        workspace_dir=tmp_path / "workspace",
        demo_workspace_dir=tmp_path / "workspace_demo",
        preferred_temp_dir=preferred_temp,
    )
    assert cfg.asu_assets_dir.name == "assets"
    resolved_temp = cfg.resolve_temp_dir()
    assert resolved_temp.is_dir()
    assert resolved_temp == preferred_temp

    # Passing an existing regular file forces mkdir to fail and triggers system temp fallback.
    blocker_file = tmp_path / "not_a_dir"
    blocker_file.write_text("x", encoding="utf-8")
    fallback_cfg = AppConfig(
        workspace_dir=tmp_path / "workspace",
        demo_workspace_dir=tmp_path / "workspace_demo",
        preferred_temp_dir=blocker_file / "nested",
    )
    fallback_temp = fallback_cfg.resolve_temp_dir()
    assert fallback_temp.is_dir()
    assert fallback_temp != blocker_file / "nested"

    browser = cfg.detect_browser_path()
    assert browser is None or isinstance(browser, Path)
    assert isinstance(get_config(), AppConfig)
