import json
import subprocess
from pathlib import Path

from bs4 import BeautifulSoup
import pytest

from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    EducationItem,
    ExperienceItem,
    FitSettings,
    ProfileInfo,
    ProjectItem,
    SchoolItem,
    SelfEvaluationItem,
    SkillItem,
    SubProjectItem,
    TemplateSettings,
)
from app.services.html_renderer import RenderedHtml, render_resume_html
from app.services.template_registry import (
    get_template_meta,
    list_html_templates,
    list_latex_templates,
)


def _sample_content(
    *,
    photo: str = "fictional-resume-photo.png",
    spacing: str = "tight",
    line_height: str = "tight",
    scale: float = 0.95,
    page_break_before: list[str] | None = None,
    hidden_sections: list[str] | None = None,
    page_mode: str = "paged",
    layout: str = "one-page",
) -> CanonicalResumeContent:
    return CanonicalResumeContent(
        template=TemplateSettings(
            page_mode=page_mode,
            layout=layout,
            fit=FitSettings(spacing=spacing, line_height=line_height, scale=scale),
            section_order=[
                "education",
                "experience",
                "projects",
                "skills",
                "school",
                "self_evaluation",
            ],
            hidden_sections=hidden_sections if hidden_sections is not None else [],
            sidebar_sections=["education", "skills", "school"],
            page_break_before=(
                page_break_before if page_break_before is not None else ["exp-2", "skills"]
            ),
        ),
        profile=ProfileInfo(
            name="林星河",
            target_role="全栈应用开发工程师",
            headline_items=["硕士在读", "Python / TypeScript", "2027 届"],
            city="杭州市",
            birth_date="2002.04",
            political_status="共青团员",
            language="CET-6",
            phone="188-0000-0001",
            email="star.river@example.com",
            wechat_or_portfolio="https://github.com/example/star-river",
            photo=photo,
        ),
        education=[
            EducationItem(
                id="edu-1",
                school="星澜大学",
                major_degree="软件工程 · 硕士",
                dates="2025.09 - 2028.06",
                bullets=[
                    BulletItem(id="eb-1", label="研究方向：", text="分布式协作与检索系统。", level=0)
                ],
            )
        ],
        experience=[
            ExperienceItem(
                id="exp-1",
                organization="云帆示例科技 · 平台组",
                logo="logos/openai.svg",
                role="后端开发实习生",
                dates="2025.07 - 2025.10",
                bullets=[
                    BulletItem(
                        id="expb-1",
                        label="接口治理：",
                        text="完善 [服务文档](https://docs.example.com/api) 与告警追踪。",
                        level=0,
                        claim_id="claim-exp-1",
                    )
                ],
                sub_projects=[
                    SubProjectItem(
                        id="sub-1",
                        name="订单调度子引擎",
                        subtitle="并发重试与幂等链路",
                        url="https://github.com/example/order-engine",
                        bullets=[
                            BulletItem(
                                id="sb-1",
                                label="优化：",
                                text="**延迟降为 50ms** 并支持 `checkpoint` 恢复。",
                                level=1,
                                claim_id="claim-sub-1",
                            ),
                            BulletItem(
                                id="sb-2",
                                label="脚本：",
                                text="防注入验证 <script>alert(1)</script> 文本。",
                                level=2,
                            ),
                        ],
                    )
                ],
            ),
            ExperienceItem(
                id="exp-2",
                organization="北辰示例软件 · 效能组",
                logo="logos/claude.svg",
                role="全栈开发实习生",
                dates="2024.07 - 2024.10",
                bullets=[
                    BulletItem(
                        id="expb-2",
                        label="前端：",
                        text="开发 `React` 看板并接入实时状态流。",
                        level=0,
                    )
                ],
            ),
        ],
        projects=[
            ProjectItem(
                id="proj-1",
                organization="星澜开源工坊",
                logo="logos/github.svg",
                name="海图文档工作台",
                subtitle="知识检索与引用溯源",
                dates="2026.03 - 2026.11",
                url="https://github.com/example/atlas-docs",
                bullets=[
                    BulletItem(
                        id="pb-1",
                        label="核心工作：",
                        text="完成 **混合检索** 与流式问答链路。",
                        level=0,
                        claim_id="claim-proj-1",
                    )
                ],
            )
        ],
        skills=[
            SkillItem(id="sk-1", label="编程语言：", text="Python、TypeScript、`SQL`"),
        ],
        school=[
            SchoolItem(id="sc-1", label="荣誉：", text="校级创新实践一等奖"),
        ],
        self_evaluation=[
            SelfEvaluationItem(id="se-1", label="风格：", text="重视可验证交付与工程边界。"),
        ],
    )


EXPECTED_HTML_IDS = [
    "asu-default",
    *[f"classic-{i:02d}" for i in range(1, 19)],
]
EXPECTED_LATEX_IDS = ["latex-asu", "latex-compact", "latex-academic"]


def test_registry_contains_exact_19_html_and_3_latex_templates():
    html_templates = list_html_templates()
    latex_templates = list_latex_templates()

    assert len(html_templates) == 19
    assert [t.id for t in html_templates] == EXPECTED_HTML_IDS
    assert len(latex_templates) == 3
    assert [t.id for t in latex_templates] == EXPECTED_LATEX_IDS

    asu = get_template_meta("asu-default")
    assert asu.family == "asu"
    assert asu.layout_mode == "asu-single"
    assert asu.default_pages == "adaptive"
    assert asu.source_relpath == "asu-resume/template.html"

    c03 = get_template_meta("classic-03")
    assert c03.body_classes == "variant-english wide-header variant-timeline"
    assert c03.english_subtitles is True

    c05 = get_template_meta("classic-05")
    assert c05.layout_mode == "sidebar"

    c08 = get_template_meta("classic-08")
    assert c08.layout_mode == "two-column"
    assert c08.default_pages == "two-page"

    c12 = get_template_meta("classic-12")
    assert c12.english_subtitles is True
    assert c12.default_pages == "two-page"

    latex_acad = get_template_meta("latex-academic")
    assert latex_acad.family == "latex"
    assert latex_acad.layout_mode == "latex"
    assert latex_acad.source_relpath == "latex-resume/academic.tex"

    with pytest.raises((KeyError, ValueError)):
        get_template_meta("non-existent-template")


@pytest.mark.parametrize("tpl_id", EXPECTED_HTML_IDS)
def test_all_19_templates_render_cleanly_in_preview_and_export_modes(tpl_id: str):
    content = _sample_content()
    comments = {
        "experience.exp-1.sub_projects.sub-1.bullets.sb-1": [
            {"id": "c1", "severity": "warning", "status": "open", "body": "补齐基线口径"},
            {"id": "c2", "severity": "blocker", "status": "open", "body": "待确认数据"},
        ]
    }

    preview = render_resume_html(
        content,
        tpl_id,
        mode="preview",
        asset_base_url="/api/assets/asu",
        media_base_url="/api/media",
        comments_by_node=comments,
    )
    assert isinstance(preview, RenderedHtml)
    assert "data-node-id=" in preview.html
    assert 'data-node-id="experience.exp-1.sub_projects.sub-1.bullets.sb-1"' in preview.html
    assert 'data-claim-id="claim-sub-1"' in preview.html
    assert 'data-comment-count="2"' in preview.html
    assert 'data-comment-severity="blocker"' in preview.html
    assert "workbench-preview-bridge" in preview.html
    assert "订单调度子引擎" in preview.html
    assert "<strong>延迟降为 50ms</strong>" in preview.html
    assert '<span class="code">checkpoint</span>' in preview.html
    assert "<script>alert(1)</script>" not in preview.html
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in preview.html
    assert "<!-- @ASU_TOOLBAR -->" not in preview.html
    assert "<!-- @ASU_EDITOR -->" not in preview.html
    assert '<base href="../">' not in preview.html

    meta = get_template_meta(tpl_id)
    if meta.family == "classic-18":
        assert "data-workbench-preview-emulation" in preview.html
        assert "preview-print-emulation" in preview.html
        assert "/api/assets/asu/frame/base.css" in preview.html
    else:
        assert "/api/assets/asu/frame/asu/base.css" in preview.html

    export = render_resume_html(
        content,
        tpl_id,
        mode="export",
        comments_by_node=comments,
    )
    assert isinstance(export, RenderedHtml)
    assert "workbench-preview-bridge" not in export.html
    assert "preview-print-emulation" not in export.html
    assert "data-workbench-preview-emulation" not in export.html
    assert "data-comment-count" not in export.html
    assert "data-node-id" not in export.html
    assert "订单调度子引擎" in export.html
    assert "<strong>延迟降为 50ms</strong>" in export.html
    assert '<span class="code">checkpoint</span>' in export.html
    assert "<script>alert(1)</script>" not in export.html

    if meta.family == "asu":
        assert '  <base href="../">\n' in export.html
        assert '  <link rel="stylesheet" href="frame/asu/base.css">' in export.html
        assert "  <!-- @ASU_TOOLBAR -->" in export.html
        assert "  <!-- @ASU_EDITOR -->" in export.html
        assert '<body data-page-mode="paged">' in export.html
        assert 'contenteditable="true"' in export.html
    else:
        assert '<link rel="stylesheet" href="../frame/base.css">' in export.html
        one_page_classes = " ".join(
            [*[t for t in meta.body_classes.split() if t != "variant-two-page"], "design-preview"]
        )
        assert f'<body class="{one_page_classes}">\n' in export.html
        two_page_export = render_resume_html(
            _sample_content(layout="two-page"), tpl_id, mode="export"
        )
        assert f'<body class="{meta.body_classes} design-preview">\n' in two_page_export.html
        assert '<main class="resume-page" contenteditable="false"' in export.html
        assert "data-workbench-fit" in export.html
        assert "body main.resume-page[data-fit-spacing=\"tight\"] .resume-section" in export.html
        assert "body main.resume-page[data-fit-lh=\"tight\"]" in export.html


def test_asu_mid_section_page_break_and_nested_bullets():
    content = _sample_content(page_break_before=["exp-2"], layout="two-page")
    rendered = render_resume_html(content, "asu-default", mode="export")

    assert rendered.html.count('<main class="sheet') == 2
    assert '<main class="sheet page-break" contenteditable="true"' in rendered.html
    assert rendered.html.count('<h2 class="section-title">实习经历</h2>') == 1
    assert '<li class="nested">' in rendered.html
    assert '<li class="nested-deep">' in rendered.html
    assert 'data-fit-spacing="tight"' in rendered.html
    assert 'data-fit-lh="tight"' in rendered.html
    assert 'data-fit-scale="0.95"' in rendered.html
    assert "--resume-fit-scale:0.95" in rendered.html
    assert "--resume-fit-width:100%" in rendered.html


def test_classic_layout_modes_and_english_subtitles():
    content = _sample_content(page_break_before=[], layout="two-page")

    for tpl_id in ("classic-05", "classic-13"):
        out = render_resume_html(content, tpl_id, mode="export")
        assert '<div class="layout-sidebar">' in out.html
        assert '<aside class="sidebar">' in out.html
        assert '<div class="main-column">' in out.html

    for tpl_id in ("classic-08", "classic-14", "classic-16"):
        out = render_resume_html(content, tpl_id, mode="export")
        assert out.html.count('<div class="layout-two-column">') == 2
        assert '<div class="two-col-primary">' in out.html
        assert '<div class="two-col-secondary">' in out.html
        assert '<div class="page-break"></div>' in out.html

    for tpl_id in ("classic-03", "classic-10", "classic-12", "classic-17"):
        out = render_resume_html(content, tpl_id, mode="export")
        assert '<span class="section-en">Education</span>' in out.html
        assert '<span class="section-en">Experience</span>' in out.html
        assert '<span class="section-en">Projects</span>' in out.html
        assert '<span class="section-en">Skills</span>' in out.html
        assert '<span class="section-en">Highlights</span>' in out.html
        assert '<span class="section-en">Profile</span>' in out.html

    # Classic-01 export always carries print fit CSS so dynamic 1-page autofit applies in @media print
    normal_content = _sample_content(spacing="normal", line_height="normal", scale=1.0)
    normal_out = render_resume_html(normal_content, "classic-01", mode="export")
    assert "data-workbench-fit" in normal_out.html


def test_classic_two_page_default_break_before_skills():
    content = _sample_content(page_break_before=[], layout="two-page")
    out = render_resume_html(content, "classic-06", mode="export")
    assert '<div class="page-break"></div><section class="resume-section"><h2 class="section-title"><span>技能证书</span></h2>' in out.html


def test_referenced_assets_and_media_tracking():
    content = _sample_content(photo="media/a1b2c3d4e5f6.jpg")
    rendered = render_resume_html(
        content,
        "asu-default",
        mode="preview",
        asset_base_url="/api/assets/asu",
        media_base_url="/api/media",
    )
    assert "icons/phone.svg" in rendered.referenced_assets
    assert "icons/envelope.svg" in rendered.referenced_assets
    assert "icons/wechat.svg" not in rendered.referenced_assets
    assert "icons/user.svg" in rendered.referenced_assets
    assert "logos/github.svg" in rendered.referenced_assets
    assert "logos/openai.svg" in rendered.referenced_assets
    assert "logos/claude.svg" in rendered.referenced_assets
    assert len(rendered.referenced_assets) == len(set(rendered.referenced_assets))

    assert rendered.referenced_media == ["a1b2c3d4e5f6.jpg"]
    assert 'src="/api/media/a1b2c3d4e5f6.jpg"' in rendered.html
    assert "profile-photo-slot has-photo" in rendered.html

    # Empty photo renders placeholder in ASu
    no_photo = _sample_content(photo="")
    out_empty = render_resume_html(no_photo, "asu-default", mode="export")
    assert '<span class="photo-placeholder">证件照<br>预留位置</span>' in out_empty.html
    assert out_empty.referenced_media == []

    # Fictional photo is recorded in referenced_assets, not referenced_media
    fictional = _sample_content(photo="fictional-resume-photo.png")
    out_fic = render_resume_html(fictional, "classic-01", mode="export")
    assert "fictional-resume-photo.png" in out_fic.referenced_assets
    assert out_fic.referenced_media == []


def test_classic_preserves_headline_items_and_project_organization_without_duplication():
    content = _sample_content()
    content.projects.append(
        ProjectItem(
            id="proj-2",
            organization="星云实验室",
            name="星云缓存组件",
            subtitle="星云实验室",
            dates="2025.01 - 2025.06",
            bullets=[BulletItem(id="pb-2", text="完成基础压测。")],
        )
    )

    out = render_resume_html(content, "classic-01", mode="export")
    soup = BeautifulSoup(out.html, "html.parser")

    headline = soup.select_one("header.resume-header .headline")
    assert headline is not None
    headline_text = headline.get_text()
    assert "全栈应用开发工程师" in headline_text
    assert "硕士在读" in headline_text
    assert "Python / TypeScript" in headline_text
    assert "2027 届" in headline_text

    proj_roles = [el.get_text() for el in soup.select("section.resume-section article.entry .role")]
    assert "星澜开源工坊 · 知识检索与引用溯源" in proj_roles
    assert "星云实验室" in proj_roles
    assert "星云实验室 · 星云实验室" not in proj_roles


def test_asu_header_no_duplicate_portfolio_and_consistent_headline_anchor():
    # URL case: portfolio appears once beside logos/github.svg, never beside icons/wechat.svg
    url_content = _sample_content()
    url_preview = render_resume_html(
        url_content,
        "asu-default",
        mode="preview",
        asset_base_url="/api/assets/asu",
    )
    url_soup = BeautifulSoup(url_preview.html, "html.parser")
    header = url_soup.select_one("header.header-grid")
    assert header is not None
    assert header.select('img[alt="微信图标"]') == []
    assert len(header.select('img[alt="GitHub 图标"]')) == 1
    assert header.get_text().count("https://github.com/example/star-river") == 1
    assert len(header.select('[data-node-id="profile.headline"]')) == 1
    assert len(header.select('[data-node-id="profile.target_role"]')) == 1
    assert len(header.select('[data-node-id="profile.wechat_or_portfolio"]')) == 1
    assert (
        header.select_one('[data-node-id="profile.wechat_or_portfolio"]').get_text()
        == "https://github.com/example/star-river"
    )
    assert "icons/wechat.svg" not in url_preview.referenced_assets
    assert "logos/github.svg" in url_preview.referenced_assets

    # Plain handle case: WeChat icon used, GitHub row omitted, profile.headline still present
    wx_content = _sample_content()
    wx_content.profile.wechat_or_portfolio = "star_river_wx"
    wx_preview = render_resume_html(
        wx_content,
        "asu-default",
        mode="preview",
        asset_base_url="/api/assets/asu",
    )
    wx_soup = BeautifulSoup(wx_preview.html, "html.parser")
    wx_header = wx_soup.select_one("header.header-grid")
    assert wx_header is not None
    assert len(wx_header.select('img[alt="微信图标"]')) == 1
    assert wx_header.select('img[alt="GitHub 图标"]') == []
    assert wx_header.get_text().count("star_river_wx") == 1
    assert len(wx_header.select('[data-node-id="profile.headline"]')) == 1
    assert len(wx_header.select('[data-node-id="profile.target_role"]')) == 1
    assert (
        wx_header.select_one('[data-node-id="profile.wechat_or_portfolio"]').get_text()
        == "star_river_wx"
    )
    assert "icons/wechat.svg" in wx_preview.referenced_assets
    assert all("github.svg" not in (img.get("src") or "") for img in wx_header.select("img"))

    # Classic header maps target_role, headline, and wechat_or_portfolio to distinct nodes
    classic_preview = render_resume_html(
        url_content,
        "classic-01",
        mode="preview",
        asset_base_url="/api/assets/asu",
    )
    classic_soup = BeautifulSoup(classic_preview.html, "html.parser")
    classic_header = classic_soup.select_one("header.resume-header")
    assert classic_header is not None
    assert (
        classic_header.select_one('[data-node-id="profile.target_role"]').get_text()
        == "全栈应用开发工程师"
    )
    classic_hl = classic_header.select_one('[data-node-id="profile.headline"]')
    assert classic_hl is not None
    assert "硕士在读" in classic_hl.get_text()
    assert classic_hl.find_parent("p", class_="headline") is not None
    classic_wx = classic_header.select_one('[data-node-id="profile.wechat_or_portfolio"]')
    assert classic_wx is not None
    assert classic_wx.get_text() == "https://github.com/example/star-river"
    assert classic_wx.find_parent(class_="contact-grid") is not None


def test_two_column_tight_fit_patch_beats_sibling_gap_specificity():
    content = _sample_content(spacing="tight", line_height="normal", scale=1.0)
    expected_rule = (
        'body.variant-two-column main.resume-page[data-fit-spacing="tight"] '
        ".layout-two-column .resume-section + .resume-section { margin-top: 10px; }"
    )
    for tpl_id in ("classic-08", "classic-14", "classic-16"):
        export = render_resume_html(content, tpl_id, mode="export")
        preview = render_resume_html(content, tpl_id, mode="preview")
        assert expected_rule in export.html
        assert expected_rule in preview.html


def test_preview_bridge_detects_asu_paged_overflow_with_min_height_sheet():
    bridge_path = Path(__file__).resolve().parents[1] / "app" / "services" / "preview_bridge.js"
    bridge_js = bridge_path.read_text(encoding="utf-8")
    harness = f"""
const posted = [];
const tallChild = {{
  tagName: "DIV",
  childNodes: [{{ nodeType: 3, textContent: "overflow content" }}],
  getBoundingClientRect: () => ({{ top: 26, left: 38, width: 700, height: 1200, bottom: 1226, right: 738 }})
}};
const sheet = {{
  scrollHeight: 1260,
  clientHeight: 1260,
  querySelector: () => null,
  querySelectorAll: () => [tallChild],
  getBoundingClientRect: () => ({{ top: 0, left: 0, width: 794, height: 1260, bottom: 1260, right: 794 }})
}};
global.window = {{
  parent: {{ postMessage: (msg) => posted.push(msg) }},
  getComputedStyle: () => ({{ display: "block", visibility: "visible", position: "static", paddingTop: "26.46px", paddingBottom: "30.24px" }}),
  addEventListener: () => {{}},
  requestAnimationFrame: (fn) => {{ fn(); return 1; }},
  cancelAnimationFrame: () => {{}},
  setTimeout,
  clearTimeout
}};
global.document = {{
  readyState: "complete",
  body: {{
    dataset: {{ pageMode: "paged" }},
    classList: {{ contains: () => false }},
    getAttribute: (name) => name === "data-page-mode" ? "paged" : null
  }},
  querySelectorAll: (sel) => sel === "main.sheet" ? [sheet] : [],
  querySelector: () => null,
  addEventListener: () => {{}}
}};
{bridge_js}
const qa = posted.find((m) => m.type === "qa-metrics");
console.log(JSON.stringify(qa));
"""
    proc = subprocess.run(
        ["node", "-e", harness],
        capture_output=True,
        text=True,
        check=True,
    )
    payload = json.loads(proc.stdout.strip())
    assert payload["source"] == "resume-workbench-preview"
    assert len(payload["pages"]) == 1
    page = payload["pages"][0]
    # printableHeight = 282mm * 96 / 25.4 ≈ 1065.83px; used = 1226 - 26.46 = 1199.54px
    assert page["fill"] > 100
    assert page["overflowPx"] > 100


def test_closed_comments_do_not_show_badge_and_unsafe_photo_path_is_ignored():
    content = _sample_content(photo="../secret/file.png")
    comments = {
        "projects.proj-1.bullets.pb-1": [
            {"id": "c-done", "severity": "blocker", "status": "resolved", "body": "已修复"}
        ]
    }
    rendered = render_resume_html(
        content,
        "asu-default",
        mode="preview",
        comments_by_node=comments,
    )
    soup = BeautifulSoup(rendered.html, "html.parser")
    assert soup.select("[data-comment-count]") == []
    assert soup.select("[data-comment-severity]") == []
    assert "secret/file.png" not in rendered.html
    assert '<span class="photo-placeholder">证件照<br>预留位置</span>' in rendered.html


@pytest.mark.parametrize(
    "unsafe_photo",
    [
        "javascript:alert(1)",
        "vbscript:msgbox(1)",
        "file:///etc/passwd",
        "C:/secret.png",
        "data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+",
        "data:image/png;base64,not!valid!base64",
        "customscheme:foo/bar.png",
    ],
)
def test_unsafe_photo_schemes_and_non_raster_data_urls_are_rejected(unsafe_photo: str):
    content = _sample_content(photo=unsafe_photo)
    rendered = render_resume_html(content, "asu-default", mode="preview")
    assert unsafe_photo not in rendered.html
    assert '<span class="photo-placeholder">证件照<br>预留位置</span>' in rendered.html


def test_safe_raster_base64_data_image_is_preserved():
    safe_data = "data:image/png;base64,iVBORw0KGgo="
    content = _sample_content(photo=safe_data)
    rendered = render_resume_html(content, "asu-default", mode="preview")
    assert safe_data in rendered.html


def test_layout_guard_css_and_classic_project_url_separation():
    content = _sample_content()
    for mode in ("preview", "export"):
        asu = render_resume_html(content, "asu-default", mode=mode)
        assert "data-workbench-layout-guard" in asu.html
        assert ".header-grid > div" in asu.html
        assert "flex-wrap: wrap;" in asu.html

        classic = render_resume_html(content, "classic-05", mode=mode)
        assert "data-workbench-layout-guard" in classic.html
        assert ".variant-top-banner .contact-grid a" in classic.html
        soup = BeautifulSoup(classic.html, "html.parser")
        entry_link = soup.select_one("article.entry .entry-link a")
        assert entry_link is not None
        assert entry_link.get("href") == "https://github.com/example/atlas-docs"
        org_el = soup.select_one("article.entry .entry-head .org")
        assert org_el is not None
        assert "https://github.com/example/atlas-docs" not in org_el.get_text()


@pytest.mark.parametrize("tpl_id", EXPECTED_HTML_IDS)
def test_strict_one_page_mode_suppresses_forced_breaks_across_all_19_templates(tpl_id: str):
    content = _sample_content(
        spacing="normal",
        line_height="normal",
        scale=1.0,
        page_mode="continuous",
        page_break_before=["exp-2", "skills"],
        layout="one-page",
    )
    preview = render_resume_html(content, tpl_id, mode="preview", asset_base_url="/api/assets/asu")
    export = render_resume_html(content, tpl_id, mode="export")
    meta = get_template_meta(tpl_id)

    for doc in (preview.html, export.html):
        assert 'data-one-page="true"' in doc
        assert '<div class="page-break"></div>' not in doc
        assert 'class="sheet page-break"' not in doc

    assert "data-workbench-one-page-fit" in export.html

    if meta.family == "asu":
        assert preview.html.count('<main class="sheet') == 1
        assert export.html.count('<main class="sheet') == 1
        assert '<body data-page-mode="paged">' in preview.html
        assert '<body data-page-mode="paged">' in export.html
    else:
        prev_body = BeautifulSoup(preview.html, "html.parser").body
        exp_body = BeautifulSoup(export.html, "html.parser").body
        assert prev_body is not None and exp_body is not None
        assert "variant-two-page" not in (prev_body.get("class") or [])
        assert "variant-two-page" not in (exp_body.get("class") or [])
        if meta.layout_mode == "two-column":
            assert preview.html.count('<div class="layout-two-column">') == 1
            assert '<div class="two-col-primary">' in preview.html
            assert '<div class="two-col-secondary">' in preview.html


def test_classic_long_project_subtitle_stacks_entry_head_and_guards_all_variants():
    content = _sample_content(layout="one-page")
    content.projects = [
        ProjectItem(
            id="proj-long",
            name="DocFlow",
            subtitle="面向技术文档的私有知识库 RAG 问答系统 · 核心研发（全栈）｜FastAPI 双服务 + LangGraph 多路检索 + SSE 流式溯源",
            dates="2026.03 - 2026.11",
            bullets=[BulletItem(id="pb-long", label="项目简介", text="打通文档解析到流式问答全链路。")],
        ),
        ProjectItem(
            id="proj-short",
            name="星云缓存组件",
            subtitle="核心开发者",
            dates="2025.01 - 2025.06",
            bullets=[BulletItem(id="pb-short", label="核心工作：", text="完成基准压测。")],
        ),
    ]
    content.skills = [SkillItem(id="sk-no-colon", label="AI 与大模型", text="RAG · LangGraph · MCP")]

    out = render_resume_html(content, "classic-01", mode="preview")
    soup = BeautifulSoup(out.html, "html.parser")

    long_head = soup.select_one('[data-node-id="projects.proj-long.head"]')
    short_head = soup.select_one('[data-node-id="projects.proj-short.head"]')
    assert long_head is not None
    assert short_head is not None
    assert "entry-head-stacked" in (long_head.get("class") or [])
    assert "entry-head-stacked" not in (short_head.get("class") or [])

    # Labels without trailing punctuation auto-append full-width colon without doubling existing colons
    assert "<strong>项目简介：</strong>" in out.html
    assert "<strong>核心工作：</strong>" in out.html
    assert "<strong>核心工作：：</strong>" not in out.html
    assert "<strong>AI 与大模型：</strong>" in out.html

    # Guard CSS checks across classic variants
    assert "fit-content(" in out.html
    assert "counter(wb-sec, decimal-leading-zero)" in out.html
    assert ".variant-portfolio .bullet-list" in out.html
    assert ".wide-header .resume-header:not(:has(.photo-frame))" in out.html
    assert ".variant-split .resume-header:has(.photo-frame)" in out.html


def test_preview_bridge_auto_fits_overflowing_one_page_resume_within_a4_height():
    bridge_path = Path(__file__).resolve().parents[1] / "app" / "services" / "preview_bridge.js"
    bridge_js = bridge_path.read_text(encoding="utf-8")
    harness = f"""
const posted = [];
const styleStore = {{}};
const dataset = {{
  onePage: "true",
  userFitSpacing: "normal",
  userFitLh: "normal",
  userFitScale: "1"
}};
function computeContentHeight() {{
  let h = 1280;
  if (dataset.fitSpacing === "tight") h -= 90;
  if (dataset.fitLh === "tight") h -= 60;
  const sc = parseFloat(dataset.fitScale || "1") || 1;
  return h * sc;
}}
const child = {{
  tagName: "SECTION",
  childNodes: [{{ nodeType: 3, textContent: "resume body" }}],
  getBoundingClientRect: () => {{
    const used = computeContentHeight();
    return {{ top: 37.8, left: 45, width: 703, height: used, bottom: 37.8 + used, right: 748 }};
  }},
  querySelectorAll: () => []
}};
const page = {{
  dataset,
  classList: {{
    _s: new Set(["resume-page"]),
    add(c) {{ this._s.add(c); }},
    remove(c) {{ this._s.delete(c); }},
    contains(c) {{ return this._s.has(c); }}
  }},
  style: {{
    setProperty(k, v) {{ styleStore[k] = v; }},
    removeProperty(k) {{ delete styleStore[k]; }}
  }},
  children: [child],
  offsetHeight: 1122,
  getAttribute(name) {{
    if (name === "data-one-page") return dataset.onePage;
    return null;
  }},
  setAttribute(name, val) {{
    if (name === "data-fit-spacing") dataset.fitSpacing = val;
    if (name === "data-fit-lh") dataset.fitLh = val;
    if (name === "data-fit-scale") dataset.fitScale = val;
  }},
  removeAttribute(name) {{
    if (name === "data-fit-spacing") delete dataset.fitSpacing;
    if (name === "data-fit-lh") delete dataset.fitLh;
    if (name === "data-fit-scale") delete dataset.fitScale;
  }},
  querySelectorAll: () => [child],
  getBoundingClientRect: () => ({{ top: 0, left: 0, width: 794, height: 1122.5, bottom: 1122.5, right: 794 }})
}};
global.window = {{
  parent: {{ postMessage: (msg) => posted.push(msg) }},
  getComputedStyle: (el) => ({{
    display: "block",
    visibility: "visible",
    position: "static",
    paddingTop: el === page ? "37.8px" : "0px",
    paddingBottom: el === page ? "37.8px" : "0px",
    marginBottom: "0px"
  }}),
  addEventListener: () => {{}},
  requestAnimationFrame: (fn) => {{ fn(); return 1; }},
  cancelAnimationFrame: () => {{}},
  setTimeout,
  clearTimeout
}};
global.document = {{
  readyState: "complete",
  body: {{
    dataset: {{}},
    classList: {{ contains: () => false }},
    getAttribute: () => null
  }},
  querySelectorAll: (sel) => sel === "main.sheet" ? [] : [],
  querySelector: (sel) => sel === "main.resume-page" ? page : null,
  addEventListener: () => {{}}
}};
{bridge_js}
const qa = posted.find((m) => m.type === "qa-metrics");
console.log(JSON.stringify({{ qa, dataset, styleStore }}));
"""
    proc = subprocess.run(
        ["node", "-e", harness],
        capture_output=True,
        text=True,
        check=True,
    )
    payload = json.loads(proc.stdout.strip())
    page_metric = payload["qa"]["pages"][0]
    assert page_metric["overflowPx"] == 0
    assert 90 <= page_metric["fill"] <= 100
    assert payload["dataset"]["fitSpacing"] == "tight"
    assert payload["dataset"]["fitLh"] == "tight"
    assert float(payload["dataset"]["fitScale"]) < 1.0
    assert payload["styleStore"]["--resume-fit-width"] == "100%"


def test_asu_project_header_deduplicates_name_and_keeps_balanced_segments():
    content = _sample_content(layout="one-page")
    content.projects = [
        ProjectItem(
            id="proj-df",
            organization="",
            name="DocFlow",
            subtitle="面向技术文档的私有知识库 RAG 问答系统 · 核心研发（全栈）｜FastAPI 双服务 + LangGraph 多路检索 + SSE 流式溯源",
            dates="2026.03 - 2026.11",
            bullets=[BulletItem(id="pb-1", label="项目简介", text="私有知识库问答系统。")],
        ),
        ProjectItem(
            id="proj-org",
            organization="星澜实验室",
            name="海图引擎",
            subtitle="向量检索 + 重排链路",
            dates="2025.01 - 2025.06",
            bullets=[BulletItem(id="pb-2", label="核心工作", text="搭建混合检索服务。")],
        ),
    ]
    out = render_resume_html(content, "asu-default", mode="preview")
    soup = BeautifulSoup(out.html, "html.parser")
    company_names = [
        el.get_text(strip=True)
        for el in soup.select(".company-name")
        if "星澜大学" not in el.get_text()
        and "云帆示例科技" not in el.get_text()
        and "北辰示例软件" not in el.get_text()
    ]
    assert company_names == ["DocFlow", "星澜实验室"]

    proj_titles = [
        el
        for el in soup.select("article.project .project-title")
        if "订单调度子引擎" not in el.get_text()
    ]
    assert len(proj_titles) == 2
    # Must NOT repeat "DocFlow" inside .project-title when organization is empty
    assert "DocFlow" not in proj_titles[0].get_text()
    assert "FastAPI 双服务" in proj_titles[0].get_text()
    # Must split on ｜ into balanced segments and keep "+" bound to the following token
    segs = proj_titles[0].select(".wb-title-seg")
    assert len(segs) == 2
    assert "wb-keep-conn" in str(proj_titles[0])
    # When organization differs from name, keep project name inside .project-title
    assert "海图引擎" in proj_titles[1].get_text()
    assert "向量检索" in proj_titles[1].get_text()
    # Body typography guard present
    assert "text-wrap: pretty;" in out.html
    assert "text-wrap: balance;" in out.html


def test_preview_bridge_detects_short_final_line_wrap_issues():
    bridge_path = Path(__file__).resolve().parents[1] / "app" / "services" / "preview_bridge.js"
    bridge_js = bridge_path.read_text(encoding="utf-8")
    harness = f"""
const posted = [];
function makeRect(top, left, width, height) {{
  return {{ top, left, width, height, bottom: top + height, right: left + width }};
}}
function makeNode(id, fullText, lineRects, containerWidth) {{
  const attrs = {{ "data-node-id": id }};
  const textNode = {{ nodeType: 3, textContent: fullText }};
  return {{
    tagName: "LI",
    dataset: {{}},
    childNodes: [textNode],
    textContent: fullText,
    innerText: fullText,
    _textNode: textNode,
    _lineRects: lineRects,
    _containerWidth: containerWidth,
    getAttribute(k) {{ return attrs[k] || null; }},
    setAttribute(k, v) {{ attrs[k] = v; }},
    removeAttribute(k) {{ delete attrs[k]; }},
    getBoundingClientRect() {{
      const h = lineRects.length * 18;
      return makeRect(0, 20, containerWidth, h);
    }}
  }};
}}
const orphanLi = makeNode(
  "education.edu-1.bullets.eb-1",
  "研究与工程方向：大模型应用工程化与 Python / Java 全栈系统开发。",
  [makeRect(0, 20, 680, 18), makeRect(18, 20, 32, 18)],
  700
);
const balancedLi = makeNode(
  "projects.proj-1.bullets.pb-1",
  "项目简介：打通文档解析入库、混合检索到前端流式溯源交互全链路，覆盖异步任务与异常追踪。",
  [makeRect(40, 20, 685, 18), makeRect(58, 20, 480, 18)],
  700
);
const singleLineLi = makeNode(
  "school.sc-1",
  "毕业届别：2029 届",
  [makeRect(80, 20, 120, 18)],
  700
);
const allLis = [orphanLi, balancedLi, singleLineLi];
const sheet = {{
  dataset: {{}},
  querySelector: () => null,
  querySelectorAll: (sel) => sel === "*" ? allLis : [],
  getBoundingClientRect: () => makeRect(0, 0, 794, 1123)
}};
global.window = {{
  parent: {{ postMessage: (msg) => posted.push(msg) }},
  getComputedStyle: () => ({{
    display: "block",
    visibility: "visible",
    position: "static",
    paddingTop: "0px",
    paddingBottom: "0px",
    paddingLeft: "0px",
    paddingRight: "0px",
    borderLeftWidth: "0px",
    borderRightWidth: "0px"
  }}),
  addEventListener: () => {{}},
  requestAnimationFrame: (fn) => {{ fn(); return 1; }},
  cancelAnimationFrame: () => {{}},
  setTimeout,
  clearTimeout
}};
global.document = {{
  readyState: "complete",
  body: {{ dataset: {{ pageMode: "paged" }}, classList: {{ contains: () => false }}, getAttribute: () => "paged" }},
  createRange() {{
    let currentEl = null;
    let startOffset = 0;
    let endOffset = 0;
    return {{
      selectNodeContents(el) {{
        currentEl = el;
        startOffset = 0;
        endOffset = (el.textContent || "").length;
      }},
      setStart(_node, off) {{ startOffset = off; }},
      setEnd(_node, off) {{ endOffset = off; }},
      getClientRects() {{
        if (!currentEl || !currentEl._lineRects) return [];
        const lines = currentEl._lineRects;
        if (currentEl === orphanLi) {{
          if (startOffset === 0 && endOffset === currentEl.textContent.length) return lines;
          return endOffset - startOffset <= 4 ? [lines[1]] : [lines[0], lines[1]];
        }}
        return lines;
      }}
    }};
  }},
  querySelectorAll: (sel) => {{
    if (sel === "main.sheet") return [sheet];
    if (sel.indexOf("[data-node-id]") >= 0) return allLis;
    return [];
  }},
  querySelector: () => null,
  addEventListener: () => {{}}
}};
{bridge_js}
const qa = posted.find((m) => m.type === "qa-metrics");
console.log(JSON.stringify({{
  wrapIssues: qa.wrapIssues,
  orphanWarn: orphanLi.getAttribute("data-wrap-warning"),
  balancedWarn: balancedLi.getAttribute("data-wrap-warning")
}}));
"""
    proc = subprocess.run(
        ["node", "-e", harness],
        capture_output=True,
        text=True,
        check=True,
    )
    data = json.loads(proc.stdout.strip())
    assert len(data["wrapIssues"]) == 1
    issue = data["wrapIssues"][0]
    assert issue["nodeId"] == "education.edu-1.bullets.eb-1"
    assert issue["lineCount"] == 2
    assert issue["lastLinePct"] < 50
    assert data["orphanWarn"] == "true"
    assert data["balancedWarn"] is None
