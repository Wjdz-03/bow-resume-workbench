from typing import Literal

from pydantic import BaseModel, ConfigDict


class TemplateMeta(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    name: str
    family: Literal["asu", "classic-18", "latex"]
    category: str
    body_classes: str = ""
    layout_mode: Literal["asu-single", "single", "sidebar", "two-column", "latex"]
    default_pages: Literal["one-page", "two-page", "adaptive"]
    english_subtitles: bool = False
    source_relpath: str
    description: str = ""


_HTML_TEMPLATES: tuple[TemplateMeta, ...] = (
    TemplateMeta(
        id="asu-default",
        name="ASu 单栏高密度（默认）",
        family="asu",
        category="ASu 默认",
        body_classes="",
        layout_mode="asu-single",
        default_pages="adaptive",
        english_subtitles=False,
        source_relpath="asu-resume/template.html",
        description="原生 A4 纸张比例、公司条与嵌套子项目结构，支持自适应单页或双页。",
    ),
    TemplateMeta(
        id="classic-01",
        name="01 · 蓝线极简",
        family="classic-18",
        category="单页极简",
        body_classes="variant-blue-line",
        layout_mode="single",
        default_pages="one-page",
        english_subtitles=False,
        source_relpath="templates-html/01-大厂极简简历模板.html",
        description="经典蓝色分隔线单栏布局。",
    ),
    TemplateMeta(
        id="classic-02",
        name="02 · 蓝底色带",
        family="classic-18",
        category="单页极简",
        body_classes="variant-band",
        layout_mode="single",
        default_pages="one-page",
        english_subtitles=False,
        source_relpath="templates-html/02-大厂极简简历模板.html",
        description="蓝底色块标题带，层次清晰。",
    ),
    TemplateMeta(
        id="classic-03",
        name="03 · 宽头时间线（双语）",
        family="classic-18",
        category="单页极简",
        body_classes="variant-english wide-header variant-timeline",
        layout_mode="single",
        default_pages="one-page",
        english_subtitles=True,
        source_relpath="templates-html/03-大厂极简简历模板.html",
        description="左图右文宽头与时间线节点，带英文副标题。",
    ),
    TemplateMeta(
        id="classic-04",
        name="04 · 深蓝顶栏",
        family="classic-18",
        category="单页极简",
        body_classes="variant-top-banner",
        layout_mode="single",
        default_pages="one-page",
        english_subtitles=False,
        source_relpath="templates-html/04-大厂极简简历模板.html",
        description="全宽深蓝页眉横幅，视觉重点突出。",
    ),
    TemplateMeta(
        id="classic-05",
        name="05 · 灰调左侧栏",
        family="classic-18",
        category="侧栏",
        body_classes="variant-gray variant-sidebar",
        layout_mode="sidebar",
        default_pages="one-page",
        english_subtitles=False,
        source_relpath="templates-html/05-大厂极简简历模板.html",
        description="沉稳灰调配色与左侧边栏结构。",
    ),
    TemplateMeta(
        id="classic-06",
        name="06 · 墨黑时间线双页",
        family="classic-18",
        category="双页单栏",
        body_classes="variant-black variant-timeline variant-two-page",
        layout_mode="single",
        default_pages="two-page",
        english_subtitles=False,
        source_relpath="templates-html/06-大厂极简简历模板.html",
        description="黑白高对比时间线双页版式。",
    ),
    TemplateMeta(
        id="classic-07",
        name="07 · 右侧蓝边条",
        family="classic-18",
        category="单页极简",
        body_classes="variant-right-rail",
        layout_mode="single",
        default_pages="one-page",
        english_subtitles=False,
        source_relpath="templates-html/07-大厂极简简历模板.html",
        description="右侧强调边条与左竖线标题。",
    ),
    TemplateMeta(
        id="classic-08",
        name="08 · 色带双栏双页",
        family="classic-18",
        category="双栏双页",
        body_classes="variant-band variant-two-column variant-two-page",
        layout_mode="two-column",
        default_pages="two-page",
        english_subtitles=False,
        source_relpath="templates-html/08-大厂极简简历模板.html",
        description="蓝底色带标题配合双栏双页排版。",
    ),
    TemplateMeta(
        id="classic-09",
        name="09 · 墨黑卡片双页",
        family="classic-18",
        category="双页单栏",
        body_classes="variant-black variant-cards variant-two-page",
        layout_mode="single",
        default_pages="two-page",
        english_subtitles=False,
        source_relpath="templates-html/09-大厂极简简历模板.html",
        description="浅灰卡片分区容器与墨黑主题双页。",
    ),
    TemplateMeta(
        id="classic-10",
        name="10 · 蓝丝带（双语）",
        family="classic-18",
        category="单页极简",
        body_classes="variant-ribbon",
        layout_mode="single",
        default_pages="one-page",
        english_subtitles=True,
        source_relpath="templates-html/10-大厂极简简历模板.html",
        description="蓝丝带标题条，带中英文双语分区标题。",
    ),
    TemplateMeta(
        id="classic-11",
        name="11 · 灰调衬线分栏头",
        family="classic-18",
        category="单页极简",
        body_classes="variant-gray variant-serif variant-split",
        layout_mode="single",
        default_pages="one-page",
        english_subtitles=False,
        source_relpath="templates-html/11-大厂极简简历模板.html",
        description="衬线标题与分栏式联系方式页眉。",
    ),
    TemplateMeta(
        id="classic-12",
        name="12 · 居中作品集双页（双语）",
        family="classic-18",
        category="学术作品集",
        body_classes="variant-centered variant-compact variant-portfolio variant-two-page",
        layout_mode="single",
        default_pages="two-page",
        english_subtitles=True,
        source_relpath="templates-html/12-大厂极简简历模板.html",
        description="居中对称作品集双页风，带英文副标题。",
    ),
    TemplateMeta(
        id="classic-13",
        name="13 · 墨黑紧凑左侧栏",
        family="classic-18",
        category="侧栏",
        body_classes="variant-black variant-compact variant-sidebar",
        layout_mode="sidebar",
        default_pages="one-page",
        english_subtitles=False,
        source_relpath="templates-html/13-大厂极简简历模板.html",
        description="紧凑字号与墨黑侧栏单页布局。",
    ),
    TemplateMeta(
        id="classic-14",
        name="14 · 蓝线紧凑双栏双页",
        family="classic-18",
        category="双栏双页",
        body_classes="variant-blue-line variant-compact variant-two-column variant-two-page",
        layout_mode="two-column",
        default_pages="two-page",
        english_subtitles=False,
        source_relpath="templates-html/14-大厂极简简历模板.html",
        description="蓝线紧凑双栏双页版式。",
    ),
    TemplateMeta(
        id="classic-15",
        name="15 · 色带现代编号",
        family="classic-18",
        category="单页极简",
        body_classes="variant-band variant-modern",
        layout_mode="single",
        default_pages="one-page",
        english_subtitles=False,
        source_relpath="templates-html/15-大厂极简简历模板.html",
        description="色带搭配现代编号标题风格。",
    ),
    TemplateMeta(
        id="classic-16",
        name="16 · 高密度双栏双页",
        family="classic-18",
        category="双栏双页",
        body_classes="variant-dense variant-two-column variant-two-page",
        layout_mode="two-column",
        default_pages="two-page",
        english_subtitles=False,
        source_relpath="templates-html/16-大厂极简简历模板.html",
        description="高信息密度双栏双页版式。",
    ),
    TemplateMeta(
        id="classic-17",
        name="17 · 学术经典双页（双语）",
        family="classic-18",
        category="学术作品集",
        body_classes="variant-black variant-compact variant-two-page variant-academic",
        layout_mode="single",
        default_pages="two-page",
        english_subtitles=True,
        source_relpath="templates-html/17-大厂极简简历模板.html",
        description="学术经典黑白双页，带英文副标题。",
    ),
    TemplateMeta(
        id="classic-18",
        name="18 · 蓝线紧凑现代双页",
        family="classic-18",
        category="双页单栏",
        body_classes="variant-blue-line variant-compact variant-two-page variant-modern",
        layout_mode="single",
        default_pages="two-page",
        english_subtitles=False,
        source_relpath="templates-html/18-大厂极简简历模板.html",
        description="蓝线紧凑现代编号双页单栏布局。",
    ),
)

_LATEX_TEMPLATES: tuple[TemplateMeta, ...] = (
    TemplateMeta(
        id="latex-asu",
        name="ASu 蓝色单栏",
        family="latex",
        category="LaTeX",
        layout_mode="latex",
        default_pages="adaptive",
        source_relpath="latex-resume/template.tex",
        description="XeLaTeX 蓝色强调单栏简历母版。",
    ),
    TemplateMeta(
        id="latex-compact",
        name="紧凑单栏色块",
        family="latex",
        category="LaTeX",
        layout_mode="latex",
        default_pages="one-page",
        source_relpath="latex-resume/compact.tex",
        description="XeLaTeX 高密度单页色块母版。",
    ),
    TemplateMeta(
        id="latex-academic",
        name="学术黑白风",
        family="latex",
        category="LaTeX",
        layout_mode="latex",
        default_pages="adaptive",
        source_relpath="latex-resume/academic.tex",
        description="XeLaTeX 学术黑白简洁母版。",
    ),
)

_BY_ID: dict[str, TemplateMeta] = {
    meta.id: meta for meta in (*_HTML_TEMPLATES, *_LATEX_TEMPLATES)
}


def list_html_templates() -> list[TemplateMeta]:
    """Return all 19 registered HTML templates."""
    return list(_HTML_TEMPLATES)


def list_latex_templates() -> list[TemplateMeta]:
    """Return all 3 registered LaTeX templates."""
    return list(_LATEX_TEMPLATES)


def get_template_meta(template_id: str) -> TemplateMeta:
    """Lookup template metadata by ID; raise KeyError if unknown."""
    if template_id not in _BY_ID:
        raise KeyError(f"Unknown template_id: {template_id!r}")
    return _BY_ID[template_id]
