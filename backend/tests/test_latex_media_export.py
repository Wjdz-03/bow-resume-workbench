import hashlib
import os
from pathlib import Path
import sqlite3
import subprocess
import zipfile

import pytest

from app.config import AppConfig
from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.resumes import ResumeRepository
from app.db.repositories.snapshots import SnapshotRepository
from app.schemas.claims import ClaimRecord, ClaimSource, InterviewDetails
from app.schemas.comments import ExportRequest
from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    EducationItem,
    ExperienceItem,
    ProfileInfo,
    ProjectItem,
    ResumeRecord,
    SchoolItem,
    SelfEvaluationItem,
    SkillItem,
    SubProjectItem,
    TemplateSettings,
)
from app.services.export_runner import ExportBlockedError, ExportRunner
from app.services.latex_builder import (
    build_latex_bundle,
    escape_latex,
    escape_latex_url,
)
from app.services.media_service import MAX_MEDIA_BYTES, MediaService

_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc`\x00\x00\x00"
    b"\x02\x00\x01H\xaf\xa4q\x00\x00\x00\x00IEND\xaeB`\x82"
)

_FAKE_PREAMBLE = """% @@TEMPLATE-ONLY-START@@
% maintainer comment in preamble
% @@TEMPLATE-ONLY-END@@
\\newlength{\\asuphotowidth}
\\newlength{\\asuheadtextwidth}
\\newcommand{\\asuphoto}[1]{\\includegraphics{#1}}
"""

_FAKE_TEX_TEMPLATE = """% !TEX program = xelatex
% @@TEMPLATE-ONLY-START@@
% maintainer comment for {variant}
% @@TEMPLATE-ONLY-END@@
% variant: {variant}
\\documentclass[a4paper,10pt]{{ctexart}}
% @PREAMBLE
\\newcommand{{\\asuname}}[1]{{{{\\LARGE\\bfseries #1}}\\par}}
\\newcommand{{\\asumeta}}[1]{{{{\\small #1}}\\par}}
\\newcommand{{\\asuentry}}[2]{{\\textbf{{#1}}\\hfill{{\\small #2}}\\par}}
\\begin{{document}}
% @PHOTOWIDTH
\\begin{{minipage}}{{\\asuheadtextwidth}}
% @NAME
% @CONTACT
% @HEADLINE
\\end{{minipage}}%
% @PHOTO
% @EDUCATION
% @EXPERIENCE
% @PROJECTS
% @SCHOOL
% @SKILLS
% @SELF_EVALUATION
\\end{{document}}
"""

_STUB_ASU_BUILD_MJS = """import fs from 'node:fs';
const [shellPath, outPath] = process.argv.slice(2);
const html = fs.readFileSync(shellPath, 'utf8');
if (!html.includes('<!-- @ASU_TOOLBAR -->') || !html.includes('<!-- @ASU_EDITOR -->')) {
  console.error('missing ASu markers');
  process.exit(2);
}
const built = html
  .replace('  <base href="../">\\n', '')
  .replace('  <link rel="stylesheet" href="frame/asu/base.css">', '  <style>body{margin:0}</style>')
  .replace('  <!-- @ASU_TOOLBAR -->', '<div class="toolbar">stub</div>')
  .replace('  <!-- @ASU_EDITOR -->', '<script>// stub</script>');
fs.writeFileSync(outPath, built, 'utf8');
"""

_STUB_CLASSIC_INLINE_MJS = """import fs from 'node:fs';
const [shellPath, outPath] = process.argv.slice(2);
const html = fs.readFileSync(shellPath, 'utf8');
if (!html.includes('../frame/base.css') || !html.includes(' design-preview')) {
  console.error('not a classic shell');
  process.exit(2);
}
const built = html
  .replace(' design-preview', '')
  .replace('<link rel="stylesheet" href="../frame/base.css">', '<style>body{margin:0}</style>');
fs.writeFileSync(outPath, built, 'utf8');
"""

_STUB_PDF_MJS = """import fs from 'node:fs';
const args = process.argv.slice(2);
const htmlPath = args[0];
const outIdx = args.indexOf('--out');
const browserIdx = args.indexOf('--browser');
const outPath = args[outIdx + 1];
const browser = browserIdx >= 0 ? args[browserIdx + 1] : '';
if (!fs.existsSync(htmlPath)) process.exit(3);
const payload = `%PDF-1.4\\n% stub browser=${browser} src=${htmlPath}\\n%%EOF\\n`;
fs.writeFileSync(outPath, payload, 'utf8');
"""


def _write_fake_latex_assets(assets_dir: Path) -> None:
    latex_dir = assets_dir / "latex-resume"
    frame_dir = latex_dir / "frame"
    frame_dir.mkdir(parents=True, exist_ok=True)
    (frame_dir / "preamble.tex").write_text(_FAKE_PREAMBLE, encoding="utf-8")
    (latex_dir / "template.tex").write_text(
        _FAKE_TEX_TEMPLATE.format(variant="asu"), encoding="utf-8"
    )
    (latex_dir / "compact.tex").write_text(
        _FAKE_TEX_TEMPLATE.format(variant="compact"), encoding="utf-8"
    )
    (latex_dir / "academic.tex").write_text(
        _FAKE_TEX_TEMPLATE.format(variant="academic"), encoding="utf-8"
    )
    (assets_dir / "fictional-resume-photo.png").write_bytes(_TINY_PNG)
    icons_dir = assets_dir / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)
    for icon_name in ("phone.svg", "envelope.svg", "user.svg", "wechat.svg"):
        (icons_dir / icon_name).write_text("<svg></svg>", encoding="utf-8")
    logos_dir = assets_dir / "logos"
    logos_dir.mkdir(parents=True, exist_ok=True)
    (logos_dir / "github.svg").write_text("<svg></svg>", encoding="utf-8")
    (logos_dir / "demo.svg").write_text("<svg></svg>", encoding="utf-8")


def _write_stub_node_scripts(skills_dir: Path) -> None:
    scripts_dir = skills_dir / "make-resume" / "scripts"
    scripts_dir.mkdir(parents=True, exist_ok=True)
    (scripts_dir / "build-asu-resume.mjs").write_text(
        _STUB_ASU_BUILD_MJS, encoding="utf-8"
    )
    (scripts_dir / "inline-template.mjs").write_text(
        _STUB_CLASSIC_INLINE_MJS, encoding="utf-8"
    )
    (scripts_dir / "export-resume-pdf.mjs").write_text(_STUB_PDF_MJS, encoding="utf-8")


def _confirmed_claim(claim_id: str, wording: str = "示例延迟降为 45ms，吞吐提升 30%。") -> ClaimRecord:
    return ClaimRecord(
        id=claim_id,
        category="project",
        source_fact=wording,
        candidate_wording=wording,
        sources=[ClaimSource(type="repo", location="example/repo#L10", public=True)],
        responsibility_level="主导方案或交付",
        verification_status="已确认",
        allowed_uses=["resume"],
        interview_details=InterviewDetails(
            decisions=["采用双层索引"],
            difficulties=["长文档切分"],
            verification=["基准压测"],
            result="延迟 45ms",
        ),
        boundary="仅负责检索模块",
        risk_notes=[],
        last_verified="2026-11-01",
    )


def _unconfirmed_claim(claim_id: str) -> ClaimRecord:
    return ClaimRecord(
        id=claim_id,
        category="project",
        source_fact="待核验事实",
        candidate_wording="待确认表述",
        sources=[],
        responsibility_level="参与",
        verification_status="待确认",
        allowed_uses=["resume"],
        interview_details=InterviewDetails(),
        boundary="待补",
        risk_notes=[],
        last_verified=None,
    )


def _fictional_content(
    *,
    photo: str = "",
    include_self_eval: bool = True,
    claim_id: str | None = "claim-1",
    template_id: str = "asu-default",
    template_family: str = "asu",
) -> CanonicalResumeContent:
    hidden = [] if include_self_eval else ["self_evaluation"]
    return CanonicalResumeContent(
        template=TemplateSettings(
            family=template_family,
            template_id=template_id,
            section_order=[
                "education",
                "experience",
                "projects",
                "skills",
                "school",
                "self_evaluation",
            ],
            hidden_sections=hidden,
        ),
        profile=ProfileInfo(
            name="林知远",
            target_role="全栈应用开发工程师",
            headline_items=["2028 届", "Python & Java"],
            city="杭州市",
            birth_date="2003.05",
            political_status="共青团员",
            language="CET-6",
            phone="188-0000-1234",
            email="zhiyuan.lin@example.com",
            wechat_or_portfolio="https://github.com/example/zhiyuan-demo",
            photo=photo,
        ),
        education=[
            EducationItem(
                id="edu-1",
                school="星澜示例大学",
                major_degree="软件工程 · 硕士",
                dates="2026.09 - 2029.06",
                bullets=[BulletItem(id="eb-1", label="方向：", text="检索增强与分布式系统")],
            )
        ],
        experience=[
            ExperienceItem(
                id="exp-1",
                organization="星航示例科技",
                logo="logos/demo.svg",
                role="后端开发实习生",
                dates="2026.03 - 2026.06",
                bullets=[
                    BulletItem(
                        id="exb-1",
                        label="核心：",
                        text="掌握 **C++** 与 `snake_case` 接口，成本降 30%。",
                        claim_id=claim_id,
                    )
                ],
                sub_projects=[
                    SubProjectItem(
                        id="sp-1",
                        name="示例检索子引擎",
                        subtitle="A&B 协同 · #1 队列",
                        url="https://github.com/example/sub-engine",
                        bullets=[
                            BulletItem(
                                id="spb-1",
                                label="指标：",
                                text="节省 $100 资源，防注入 \\section{x} 与 [GitHub](https://github.com/a/b)。",
                                level=1,
                                claim_id=claim_id,
                            )
                        ],
                    )
                ],
            )
        ],
        projects=[
            ProjectItem(
                id="proj-1",
                organization="示例开源组",
                name="示例检索平台",
                subtitle="多阶段召回与重排",
                dates="2026.01 - 2026.05",
                url="https://example.com/search?a=1&b=2#top",
                bullets=[
                    BulletItem(
                        id="pb-1",
                        label="实现：",
                        text="纯文本含裸链接 https://example.com/docs?k=1#sec 与 ^ ~ _ 符号。",
                        claim_id=claim_id,
                    )
                ],
            )
        ],
        skills=[
            SkillItem(
                id="sk-1",
                label="语言：",
                text="**C++** / Python / `snake_case` 工具链",
            )
        ],
        school=[
            SchoolItem(
                id="sc-1",
                label="竞赛：",
                text="示例程序设计竞赛二等奖（#1 团队）",
            )
        ],
        self_evaluation=[
            SelfEvaluationItem(
                id="se-1",
                label="特点：",
                text="重视工程边界与可复现测试（30% 覆盖增量）。",
            )
        ],
    )


def _setup_workspace_db(base_dir: Path) -> DatabaseManager:
    db = DatabaseManager(base_dir)
    db.init_db()
    return db


def _persist_resume(db: DatabaseManager, resume: ResumeRecord) -> ResumeRecord:
    return ResumeRepository(db).create(resume)


def test_escape_latex_all_ten_special_chars_single_pass() -> None:
    raw = r"\{}$&#^_~%"
    escaped = escape_latex(raw)
    assert escaped == (
        r"\textbackslash{}\{\}\$\&\#\textasciicircum{}\_\textasciitilde{}\%"
    )
    assert r"\textbackslash\{\}" not in escaped
    assert escape_latex(r"\section{x}") == r"\textbackslash{}section\{x\}"
    assert escape_latex_url(r"https://example.com/a?x=1&y=2#top%20\p") == (
        r"https://example.com/a?x=1&y=2\#top\%20\%5Cp"
    )
    tricky = r"https://example.com/{id}/path\to#frag%20end"
    escaped_url = escape_latex_url(tricky)
    assert escaped_url == r"https://example.com/\%7Bid\%7D/path\%5Cto\#frag\%20end"
    assert r"\\" not in escaped_url
    assert "{" not in escaped_url and "}" not in escaped_url

    from app.services.latex_builder import _render_inline_latex

    rendered_link = _render_inline_latex(f"[文档]({tricky})")
    assert (
        rendered_link
        == r"\href{https://example.com/\%7Bid\%7D/path\%5Cto\#frag\%20end}{文档}"
    )
    assert rendered_link.count("{") == rendered_link.count("}")
    rendered_bare = _render_inline_latex(tricky)
    assert rendered_bare.count("{") == rendered_bare.count("}")
    assert r"\\" not in rendered_bare
    assert r"\#frag\%20end" in rendered_bare

    tricky_url_plain = r"https://example.com/{a}/b\c#d%20e"
    assert escape_latex_url(tricky_url_plain) == (
        r"https://example.com/\%7Ba\%7D/b\%5Cc\#d\%20e"
    )


@pytest.mark.parametrize("template_id", ["latex-asu", "latex-compact", "latex-academic"])
def test_build_latex_bundle_all_three_templates_and_escaping(
    tmp_path: Path, template_id: str
) -> None:
    assets_dir = tmp_path / "assets"
    media_dir = tmp_path / "media"
    out_dir = tmp_path / "out"
    media_dir.mkdir()
    _write_fake_latex_assets(assets_dir)

    content = _fictional_content(photo="")
    artifact = build_latex_bundle(
        content=content,
        latex_template_id=template_id,
        assets_dir=assets_dir,
        media_dir=media_dir,
        out_dir=out_dir,
        filename_stem="sample-resume",
    )

    assert artifact.is_zip is False
    assert artifact.bundle_path == artifact.tex_path
    assert artifact.tex_path.exists()
    assert artifact.included_files == ["sample-resume.tex"]

    tex = artifact.tex_path.read_text(encoding="utf-8")
    assert "@@TEMPLATE-ONLY-START@@" not in tex
    assert "@@TEMPLATE-ONLY-END@@" not in tex
    for marker in (
        "% @PREAMBLE",
        "% @PHOTOWIDTH",
        "% @NAME",
        "% @CONTACT",
        "% @HEADLINE",
        "% @PHOTO",
        "% @EDUCATION",
        "% @EXPERIENCE",
        "% @PROJECTS",
        "% @SCHOOL",
        "% @SKILLS",
        "% @SELF_EVALUATION",
    ):
        assert marker not in tex

    assert r"\setlength{\asuphotowidth}{0pt}" in tex
    assert r"\textbf{C++}" in tex
    assert r"\texttt{snake\_case}" in tex
    assert r"30\%" in tex
    assert r"\#1" in tex
    assert r"\$100" in tex
    assert r"A\&B" in tex
    assert r"\textbackslash{}section\{x\}" in tex
    assert r"\href{https://github.com/a/b}{GitHub}" in tex
    assert r"\url{https://example.com/docs?k=1\#sec}" in tex
    assert r"\url{https://github.com/example/sub-engine}" in tex
    assert r"示例检索子引擎" in tex
    assert r"\textasciicircum{}" in tex
    assert r"\textasciitilde{}" in tex
    assert r"自我评价" in tex
    assert r"\begin{itemize}" in tex


def test_build_latex_bundle_omits_empty_and_hidden_sections(tmp_path: Path) -> None:
    assets_dir = tmp_path / "assets"
    media_dir = tmp_path / "media"
    out_dir = tmp_path / "out"
    media_dir.mkdir()
    _write_fake_latex_assets(assets_dir)

    content = CanonicalResumeContent(
        template=TemplateSettings(hidden_sections=["self_evaluation"]),
        profile=ProfileInfo(name="林知远", target_role="示例工程师"),
        self_evaluation=[SelfEvaluationItem(id="se-1", label="隐藏：", text="不应输出")],
    )
    artifact = build_latex_bundle(
        content, "latex-asu", assets_dir, media_dir, out_dir, "minimal"
    )
    tex = artifact.tex_path.read_text(encoding="utf-8")
    for title in ("教育经历", "实习与工作经历", "项目经历", "校园经历", "专业技能", "自我评价"):
        assert f"\\section*{{{title}}}" not in tex


def test_build_latex_bundle_photo_zip_for_media_and_default_asset(tmp_path: Path) -> None:
    assets_dir = tmp_path / "assets"
    media_dir = tmp_path / "media"
    _write_fake_latex_assets(assets_dir)

    asset = MediaService(media_dir).save_upload("avatar.png", _TINY_PNG)
    for photo_ref, expected_name, stem in (
        (asset.rel_path, asset.filename, "with-media"),
        ("fictional-resume-photo.png", "fictional-resume-photo.png", "with-default"),
        ("../fictional-resume-photo.png", "fictional-resume-photo.png", "with-alias"),
    ):
        out_dir = tmp_path / f"out-{stem}"
        artifact = build_latex_bundle(
            _fictional_content(photo=photo_ref),
            "latex-asu",
            assets_dir,
            media_dir,
            out_dir,
            stem,
        )
        assert artifact.is_zip is True
        assert artifact.bundle_path.suffix == ".zip"
        assert artifact.bundle_path.exists()
        assert expected_name in artifact.included_files
        assert "README-Overleaf.txt" in artifact.included_files
        assert f"{stem}.tex" in artifact.included_files

        tex = artifact.tex_path.read_text(encoding="utf-8")
        assert r"\setlength{\asuphotowidth}{30mm}" in tex
        assert rf"\asuphoto{{{expected_name}}}" in tex

        with zipfile.ZipFile(artifact.bundle_path, "r") as zf:
            names = set(zf.namelist())
            assert names == {f"{stem}.tex", expected_name, "README-Overleaf.txt"}
            readme = zf.read("README-Overleaf.txt").decode("utf-8")
            assert "XeLaTeX" in readme
            assert "1." in readme and "2." in readme and "3." in readme


@pytest.mark.parametrize(
    "bad_photo",
    [
        "../workbench.db",
        "media/../secret.png",
        "/etc/passwd",
        "sub/photo.png",
        "bad name.png",
        "evil{1}.png",
        "C:\\temp\\a.png",
    ],
)
def test_build_latex_bundle_rejects_unsafe_photo_paths(
    tmp_path: Path, bad_photo: str
) -> None:
    assets_dir = tmp_path / "assets"
    media_dir = tmp_path / "media"
    media_dir.mkdir()
    _write_fake_latex_assets(assets_dir)

    with pytest.raises(ValueError):
        build_latex_bundle(
            _fictional_content(photo=bad_photo),
            "latex-asu",
            assets_dir,
            media_dir,
            tmp_path / "out",
            "bad-photo",
        )


def test_build_latex_bundle_rejects_missing_marker_and_non_latex_template(
    tmp_path: Path,
) -> None:
    assets_dir = tmp_path / "assets"
    media_dir = tmp_path / "media"
    media_dir.mkdir()
    _write_fake_latex_assets(assets_dir)

    with pytest.raises(ValueError):
        build_latex_bundle(
            _fictional_content(),
            "asu-default",
            assets_dir,
            media_dir,
            tmp_path / "out",
            "wrong-family",
        )

    broken = (assets_dir / "latex-resume" / "template.tex").read_text(encoding="utf-8")
    (assets_dir / "latex-resume" / "template.tex").write_text(
        broken.replace("% @SKILLS", ""), encoding="utf-8"
    )
    with pytest.raises(ValueError, match="@SKILLS"):
        build_latex_bundle(
            _fictional_content(),
            "latex-asu",
            assets_dir,
            media_dir,
            tmp_path / "out2",
            "missing-marker",
        )


def test_media_service_dedup_immutable_and_security(tmp_path: Path) -> None:
    media_dir = tmp_path / "media"
    svc = MediaService(media_dir)

    first = svc.save_upload(r"..\..\nested\Avatar.PNG", _TINY_PNG)
    expected_sha = hashlib.sha256(_TINY_PNG).hexdigest()
    assert first.sha256 == expected_sha
    assert first.filename == f"{expected_sha[:12]}.png"
    assert first.rel_path == f"media/{expected_sha[:12]}.png"
    assert first.abs_path.exists()
    assert first.size_bytes == len(_TINY_PNG)

    stat_before = first.abs_path.stat()
    second = svc.save_upload("renamed.png", _TINY_PNG)
    assert second.filename == first.filename
    assert first.abs_path.stat().st_mtime_ns == stat_before.st_mtime_ns
    assert first.abs_path.stat().st_ino == stat_before.st_ino

    for ext, data in (
        (".jpg", b"jpgdata"),
        (".jpeg", b"jpegdata"),
        (".webp", b"webpdata"),
        (".svg", b"<svg/>"),
    ):
        saved = svc.save_upload(f"img{ext}", data)
        assert saved.filename.endswith(ext)
        assert svc.resolve_safe_path(saved.rel_path) == saved.abs_path
        assert svc.resolve_safe_path(saved.filename) == saved.abs_path

    for bad_name, bad_data in (
        ("payload.exe", b"mz"),
        ("noext", b"abc"),
        ("empty.png", b""),
        ("huge.png", b"a" * (MAX_MEDIA_BYTES + 1)),
    ):
        with pytest.raises(ValueError):
            svc.save_upload(bad_name, bad_data)

    for bad_path in (
        "",
        "   ",
        ".",
        "..",
        "../workbench.db",
        "media/../workbench.db",
        "media/sub/file.png",
        "sub/file.png",
        "a\\b.png",
        "/etc/passwd",
        "C:evil.png",
        "media//file.png",
        "file\x00.png",
    ):
        with pytest.raises(ValueError):
            svc.resolve_safe_path(bad_path)

    outside = tmp_path / "secret.png"
    outside.write_bytes(_TINY_PNG)
    link_path = media_dir / "escape.png"
    try:
        link_path.symlink_to(outside)
    except OSError:
        pass
    else:
        with pytest.raises(ValueError):
            svc.resolve_safe_path("escape.png")


def test_export_runner_gate_block_and_draft_and_audience_suffix(tmp_path: Path) -> None:
    assets_dir = tmp_path / "assets"
    skills_dir = tmp_path / "skills"
    _write_fake_latex_assets(assets_dir)
    _write_stub_node_scripts(skills_dir)

    db = _setup_workspace_db(tmp_path / "中文 工作区")
    cfg = AppConfig(
        asu_assets_dir=assets_dir,
        asu_skills_dir=skills_dir,
        asu_scripts_dir=tmp_path / "scripts",
        workspace_dir=db.base_dir,
        preferred_temp_dir=tmp_path / "temp_cache",
    )

    claim = _unconfirmed_claim("claim-unconf")
    ClaimRepository(db).upsert(claim)
    resume = _persist_resume(
        db,
        ResumeRecord(
            id="res-1",
            title='林知远: "AI/研发*?" <版>',
            target_role="全栈应用开发工程师",
            audience="hr",
            template_family="asu",
            template_id="asu-default",
            content=_fictional_content(claim_id="claim-unconf"),
        ),
    )

    runner = ExportRunner(cfg, db)
    with pytest.raises(ExportBlockedError) as exc_info:
        runner.export_resume(
            resume,
            ExportRequest(format="latex", mode="final"),
            {"claim-unconf": claim},
        )
    assert exc_info.value.gate_report.can_export_final is False
    assert exc_info.value.gate_report.blocker_count >= 1
    assert SnapshotRepository(db).list_by_resume(resume.id) == []

    draft_res = runner.export_resume(
        resume,
        ExportRequest(format="latex", mode="draft", latex_template_id="latex-compact"),
        {"claim-unconf": claim},
    )
    assert draft_res.filename.endswith("-hr-DRAFT.tex")
    assert all(ch not in draft_res.filename for ch in '<>:"/\\|?*')
    assert draft_res.download_url == f"/api/exports/{draft_res.snapshot_id}/download"
    assert draft_res.gate_report.can_export_final is False
    snap = SnapshotRepository(db).get(draft_res.snapshot_id)
    assert snap is not None
    assert snap["artifact_format"] == "latex"
    assert snap["primary_artifact_path"] == draft_res.latex_path

    confirmed = _confirmed_claim("claim-1", "掌握 C++ 与 snake_case 接口，成本降 30%，节省 $100。")
    ClaimRepository(db).upsert(confirmed)
    tech_resume = _persist_resume(
        db,
        ResumeRecord(
            id="res-tech",
            title="CON",
            target_role="后端工程师",
            audience="tech",
            template_family="asu",
            template_id="asu-default",
            content=_fictional_content(photo="fictional-resume-photo.png", claim_id="claim-1"),
        ),
    )
    tech_res = runner.export_resume(
        tech_resume,
        ExportRequest(format="latex", mode="final", latex_template_id="latex-academic"),
        {"claim-1": confirmed},
    )
    assert tech_res.filename == "resume-tech.zip"
    assert tech_res.latex_path is not None and Path(tech_res.latex_path).exists()


def test_export_runner_html_and_pdf_with_stub_node_scripts(tmp_path: Path) -> None:
    assets_dir = tmp_path / "assets"
    skills_dir = tmp_path / "skills"
    temp_dir = tmp_path / "temp_cache"
    _write_fake_latex_assets(assets_dir)
    _write_stub_node_scripts(skills_dir)

    db = _setup_workspace_db(tmp_path / "中文 工作区")
    fake_browser = tmp_path / "fake-edge.exe"
    fake_browser.write_bytes(b"stub")
    cfg = AppConfig(
        asu_assets_dir=assets_dir,
        asu_skills_dir=skills_dir,
        asu_scripts_dir=tmp_path / "scripts",
        workspace_dir=db.base_dir,
        preferred_temp_dir=temp_dir,
        browser_path=fake_browser,
    )

    media_asset = MediaService(db.media_dir).save_upload("headshot.png", _TINY_PNG)
    claim = _confirmed_claim("claim-1", "掌握 C++ 与 snake_case 接口，成本降 30%，节省 $100。")
    ClaimRepository(db).upsert(claim)

    for tpl_family, tpl_id, res_id in (
        ("asu", "asu-default", "res-asu"),
        ("classic-18", "classic-01", "res-classic"),
    ):
        resume = _persist_resume(
            db,
            ResumeRecord(
                id=res_id,
                title="林知远 & 示例",
                target_role="全栈应用开发工程师",
                audience="hr",
                template_family=tpl_family,
                template_id=tpl_id,
                content=_fictional_content(
                    photo=media_asset.rel_path,
                    claim_id="claim-1",
                    template_id=tpl_id,
                    template_family=tpl_family,
                ),
            ),
        )
        runner = ExportRunner(cfg, db)
        html_res = runner.export_resume(
            resume,
            ExportRequest(format="html", mode="final"),
            {"claim-1": claim},
        )
        assert html_res.filename == "林知远 & 示例-hr.html"
        assert html_res.html_path is not None and Path(html_res.html_path).is_file()
        assert (Path(html_res.export_dir) / "media" / media_asset.filename).is_file()
        if tpl_family == "asu":
            assert (Path(html_res.export_dir) / "icons" / "phone.svg").is_file()
            assert (Path(html_res.export_dir) / "logos" / "demo.svg").is_file()

        pdf_res = runner.export_resume(
            resume,
            ExportRequest(format="pdf", mode="final"),
            {"claim-1": claim},
        )
        assert pdf_res.filename == "林知远 & 示例-hr.pdf"
        assert pdf_res.pdf_path is not None
        pdf_bytes = Path(pdf_res.pdf_path).read_bytes()
        assert pdf_bytes.startswith(b"%PDF-")
        assert f"browser={fake_browser}".encode("utf-8") in pdf_bytes
        snap = SnapshotRepository(db).get(pdf_res.snapshot_id)
        assert snap is not None
        assert snap["artifact_format"] == "pdf"
        assert snap["primary_artifact_path"] == pdf_res.pdf_path
        assert snap["pdf_path"] == pdf_res.pdf_path

    # Ensure temporary shell files are always cleaned up in finally
    assert list(temp_dir.glob("wb-shell-*.html")) == []


def test_export_runner_content_hash_determinism(tmp_path: Path) -> None:
    assets_dir = tmp_path / "assets"
    skills_dir = tmp_path / "skills"
    _write_fake_latex_assets(assets_dir)
    _write_stub_node_scripts(skills_dir)

    db = _setup_workspace_db(tmp_path / "hash_ws")
    cfg = AppConfig(
        asu_assets_dir=assets_dir,
        asu_skills_dir=skills_dir,
        asu_scripts_dir=tmp_path / "scripts",
        workspace_dir=db.base_dir,
        preferred_temp_dir=tmp_path / "tmp",
    )
    claim = _confirmed_claim("claim-1", "掌握 C++ 与 snake_case 接口，成本降 30%，节省 $100。")
    ClaimRepository(db).upsert(claim)
    base_content = _fictional_content(claim_id="claim-1")
    r_hr = _persist_resume(
        db,
        ResumeRecord(
            id="res-h1",
            title="hash-test",
            audience="hr",
            template_family="asu",
            template_id="asu-default",
            content=base_content,
        ),
    )
    r_tech = _persist_resume(
        db,
        ResumeRecord(
            id="res-h2",
            title="hash-test",
            audience="tech",
            template_family="asu",
            template_id="asu-default",
            content=base_content,
        ),
    )
    runner = ExportRunner(cfg, db)
    e1 = runner.export_resume(r_hr, ExportRequest(format="latex", mode="final"), {"claim-1": claim})
    e2 = runner.export_resume(r_hr, ExportRequest(format="latex", mode="final"), {"claim-1": claim})
    e3 = runner.export_resume(r_tech, ExportRequest(format="latex", mode="final"), {"claim-1": claim})

    s1 = SnapshotRepository(db).get(e1.snapshot_id)
    s2 = SnapshotRepository(db).get(e2.snapshot_id)
    s3 = SnapshotRepository(db).get(e3.snapshot_id)
    assert s1 is not None and s2 is not None and s3 is not None
    assert s1["content_hash"] == s2["content_hash"]
    assert s1["content_hash"] != s3["content_hash"]


def _snapshot_tree_mtimes(root: Path) -> dict[str, tuple[int, int]]:
    snapshot: dict[str, tuple[int, int]] = {}
    for dirpath, _, filenames in os.walk(root):
        for name in filenames:
            full = Path(dirpath) / name
            st = full.stat()
            snapshot[str(full.relative_to(root))] = (st.st_mtime_ns, st.st_size)
    return snapshot


def test_live_asu_node_html_edge_cdp_pdf_and_zero_asset_mutation(tmp_path: Path) -> None:
    cfg = AppConfig()
    scripts_dir = cfg.asu_skills_dir / "make-resume" / "scripts"
    try:
        if not cfg.asu_assets_dir.is_dir() or not (scripts_dir / "export-resume-pdf.mjs").is_file():
            pytest.skip("ASu read-only assets/scripts not available in this environment")
        browser = cfg.detect_browser_path()
        if browser is None:
            pytest.skip("Edge/Chrome not available for live CDP PDF export")
        before_snapshot = _snapshot_tree_mtimes(cfg.asu_assets_dir)
        # Probe read permission on build script
        (scripts_dir / "build-asu-resume.mjs").read_bytes()
    except PermissionError as exc:
        pytest.skip(f"Sandbox blocked access to read-only ASu assets: {exc}")

    db = _setup_workspace_db(tmp_path / "中文 工作区")
    media_asset = MediaService(db.media_dir).save_upload("portrait.png", _TINY_PNG)
    claim = _confirmed_claim("claim-1", "掌握 C++ 与 snake_case 接口，成本降 30%，节省 $100。")
    ClaimRepository(db).upsert(claim)
    resume = _persist_resume(
        db,
        ResumeRecord(
            id="res-live",
            title="林知远 示例简历",
            target_role="全栈应用开发工程师",
            audience="hr",
            template_family="asu",
            template_id="asu-default",
            content=_fictional_content(photo=media_asset.rel_path, claim_id="claim-1"),
        ),
    )

    runner = ExportRunner(cfg, db)
    try:
        result = runner.export_resume(
            resume,
            ExportRequest(format="pdf", mode="final"),
            {"claim-1": claim},
        )
    except PermissionError as exc:
        pytest.skip(f"Sandbox blocked live ASu/Edge execution: {exc}")
    except subprocess.CalledProcessError as exc:
        detail = f"{exc.stdout}\n{exc.stderr}"
        if any(
            marker in detail
            for marker in ("EPERM", "EACCES", "Access is denied", "浏览器调试端口未就绪")
        ):
            pytest.skip(f"Sandbox blocked live Edge CDP launch: {detail.strip()}")
        raise

    assert result.filename.endswith("-hr.pdf")
    assert result.pdf_path is not None
    pdf_path = Path(result.pdf_path)
    assert pdf_path.is_file()
    assert pdf_path.read_bytes().startswith(b"%PDF-")

    export_dir = Path(result.export_dir)
    assert (export_dir / "media" / media_asset.filename).is_file()
    assert (export_dir / "icons" / "phone.svg").is_file()

    snap = SnapshotRepository(db).get(result.snapshot_id)
    assert snap is not None
    assert snap["primary_artifact_path"] == result.pdf_path
    assert snap["pdf_path"] == result.pdf_path

    # Verify zero mutation across every file in read-only ASu assets dir
    after_snapshot = _snapshot_tree_mtimes(cfg.asu_assets_dir)
    assert after_snapshot == before_snapshot

    # Sanity-check DB file exists and is valid SQLite
    with sqlite3.connect(db.db_path) as conn:
        count = conn.execute("SELECT COUNT(*) FROM resume_snapshots").fetchone()[0]
    assert count == 1


@pytest.mark.parametrize("template_id", ["latex-asu", "latex-compact", "latex-academic"])
def test_live_latex_builder_all_three_real_asu_templates(
    tmp_path: Path, template_id: str
) -> None:
    cfg = AppConfig()
    try:
        preamble = cfg.asu_assets_dir / "latex-resume" / "frame" / "preamble.tex"
        if not preamble.is_file():
            pytest.skip("ASu read-only LaTeX assets not available")
        preamble.read_text(encoding="utf-8")
        before_snapshot = _snapshot_tree_mtimes(cfg.asu_assets_dir)
    except PermissionError as exc:
        pytest.skip(f"Sandbox blocked access to read-only ASu LaTeX assets: {exc}")

    media_dir = tmp_path / "media"
    asset = MediaService(media_dir).save_upload("portrait.png", _TINY_PNG)
    try:
        artifact = build_latex_bundle(
            content=_fictional_content(photo=asset.rel_path),
            latex_template_id=template_id,
            assets_dir=cfg.asu_assets_dir,
            media_dir=media_dir,
            out_dir=tmp_path / f"out-{template_id}",
            filename_stem=f"live-{template_id}",
        )
    except PermissionError as exc:
        pytest.skip(f"Sandbox blocked reading ASu LaTeX template: {exc}")

    assert artifact.is_zip is True
    tex = artifact.tex_path.read_text(encoding="utf-8")
    assert "@@TEMPLATE-ONLY-START@@" not in tex
    assert "% @PREAMBLE" not in tex
    assert "% @SELF_EVALUATION" not in tex
    assert r"\newlength{\asuphotowidth}" in tex
    assert _snapshot_tree_mtimes(cfg.asu_assets_dir) == before_snapshot


@pytest.mark.parametrize(
    "bad_stem",
    [
        "",
        "   ",
        ".",
        "..",
        "../escape",
        "a..b",
        "sub/name",
        "sub\\name",
        "C:evil",
        "bad\x00name",
    ],
)
def test_build_latex_bundle_rejects_unsafe_filename_stem(
    tmp_path: Path, bad_stem: str
) -> None:
    assets_dir = tmp_path / "assets"
    media_dir = tmp_path / "media"
    out_dir = tmp_path / "out"
    media_dir.mkdir()
    _write_fake_latex_assets(assets_dir)

    with pytest.raises(ValueError):
        build_latex_bundle(
            _fictional_content(photo=""),
            "latex-asu",
            assets_dir,
            media_dir,
            out_dir,
            bad_stem,
        )

    assert not (tmp_path / "escape.tex").exists()
    assert not (tmp_path / "escape.zip").exists()
    assert not out_dir.exists()


def test_export_runner_passes_bounded_timeouts_and_skips_snapshot_on_timeout(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assets_dir = tmp_path / "assets"
    skills_dir = tmp_path / "skills"
    temp_dir = tmp_path / "temp_cache"
    _write_fake_latex_assets(assets_dir)
    _write_stub_node_scripts(skills_dir)

    db = _setup_workspace_db(tmp_path / "timeout_ws")
    cfg = AppConfig(
        asu_assets_dir=assets_dir,
        asu_skills_dir=skills_dir,
        asu_scripts_dir=tmp_path / "scripts",
        workspace_dir=db.base_dir,
        preferred_temp_dir=temp_dir,
    )
    claim = _confirmed_claim("claim-1", "掌握 C++ 与 snake_case 接口，成本降 30%，节省 $100。")
    ClaimRepository(db).upsert(claim)
    resume = _persist_resume(
        db,
        ResumeRecord(
            id="res-to",
            title="timeout-check",
            audience="hr",
            template_family="asu",
            template_id="asu-default",
            content=_fictional_content(claim_id="claim-1"),
        ),
    )

    real_run = subprocess.run
    recorded_timeouts: list[tuple[str, object]] = []

    def _spy_run(cmd, *args, **kwargs):
        recorded_timeouts.append((Path(cmd[1]).name, kwargs.get("timeout")))
        return real_run(cmd, *args, **kwargs)

    monkeypatch.setattr(subprocess, "run", _spy_run)
    runner = ExportRunner(cfg, db)
    result = runner.export_resume(
        resume, ExportRequest(format="pdf", mode="final"), {"claim-1": claim}
    )
    assert result.pdf_path is not None
    assert recorded_timeouts == [
        ("build-asu-resume.mjs", 30),
        ("export-resume-pdf.mjs", 60),
    ]

    def _timeout_run(cmd, *args, **kwargs):
        raise subprocess.TimeoutExpired(cmd=cmd, timeout=kwargs["timeout"])

    monkeypatch.setattr(subprocess, "run", _timeout_run)
    before_count = len(SnapshotRepository(db).list_by_resume(resume.id))
    with pytest.raises(subprocess.TimeoutExpired):
        runner.export_resume(
            resume, ExportRequest(format="html", mode="final"), {"claim-1": claim}
        )
    assert len(SnapshotRepository(db).list_by_resume(resume.id)) == before_count
    assert list(temp_dir.glob("wb-shell-*.html")) == []


def test_export_runner_collapses_double_dots_and_cleans_up_on_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assets_dir = tmp_path / "assets"
    skills_dir = tmp_path / "skills"
    temp_dir = tmp_path / "temp_cache"
    _write_fake_latex_assets(assets_dir)
    _write_stub_node_scripts(skills_dir)

    db = _setup_workspace_db(tmp_path / "dots_ws")
    cfg = AppConfig(
        asu_assets_dir=assets_dir,
        asu_skills_dir=skills_dir,
        asu_scripts_dir=tmp_path / "scripts",
        workspace_dir=db.base_dir,
        preferred_temp_dir=temp_dir,
    )
    claim = _confirmed_claim("claim-1", "示例校验事实。")
    ClaimRepository(db).upsert(claim)
    resume = _persist_resume(
        db,
        ResumeRecord(
            id="res-dots",
            title="简历..初稿",
            audience="hr",
            template_family="asu",
            template_id="asu-default",
            content=_fictional_content(photo="", claim_id="claim-1"),
        ),
    )
    runner = ExportRunner(cfg, db)
    for fmt, ext in (("html", ".html"), ("pdf", ".pdf"), ("latex", ".tex")):
        res = runner.export_resume(
            resume,
            ExportRequest(format=fmt, mode="final", latex_template_id="latex-asu"),
            {"claim-1": claim},
        )
        assert ".." not in res.filename
        assert res.filename.startswith("简历.初稿-hr")
        assert res.filename.endswith(ext)

    existing_dirs = set(db.exports_dir.iterdir())

    def _boom_run(cmd, *args, **kwargs):
        raise RuntimeError("simulated export failure")

    monkeypatch.setattr(subprocess, "run", _boom_run)
    with pytest.raises(RuntimeError, match="simulated export failure"):
        runner.export_resume(
            resume, ExportRequest(format="html", mode="final"), {"claim-1": claim}
        )
    assert set(db.exports_dir.iterdir()) == existing_dirs


def test_latex_auto_appends_colon_to_labels_without_doubling(tmp_path: Path) -> None:
    assets_dir = tmp_path / "assets"
    _write_fake_latex_assets(assets_dir)
    content = _fictional_content(photo="")
    content.projects[0].bullets[0].label = "项目简介"
    content.skills[0].label = "AI 与大模型"

    artifact = build_latex_bundle(
        content=content,
        latex_template_id="latex-asu",
        assets_dir=assets_dir,
        media_dir=tmp_path / "media",
        out_dir=tmp_path / "out",
        filename_stem="label-colon-check",
    )
    tex = artifact.tex_path.read_text(encoding="utf-8")
    assert r"\textbf{项目简介：}" in tex
    assert r"\textbf{AI 与大模型：}" in tex
    assert r"\textbf{核心：}" in tex
    assert r"\textbf{核心：：}" not in tex
