from dataclasses import dataclass
from pathlib import Path
import re
import shutil
from typing import Optional
from urllib.parse import urlsplit
import zipfile

from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    EducationItem,
    ExperienceItem,
    ProjectItem,
)
from app.services.inline_markup import parse_inline
from app.services.media_service import MediaService
from app.services.template_registry import get_template_meta

_LATEX_ESCAPES: dict[str, str] = {
    "\\": r"\textbackslash{}",
    "{": r"\{",
    "}": r"\}",
    "$": r"\$",
    "&": r"\&",
    "#": r"\#",
    "^": r"\textasciicircum{}",
    "_": r"\_",
    "~": r"\textasciitilde{}",
    "%": r"\%",
}
_LATEX_ESCAPE_RE = re.compile(r"[\\{}$&#^_~%]")
_LATEX_URL_ESCAPES: dict[str, str] = {
    "\\": r"\%5C",
    "{": r"\%7B",
    "}": r"\%7D",
    "#": r"\#",
    "%": r"\%",
}
_LATEX_URL_ESCAPE_RE = re.compile(r"[\\{}#%]")
_TEMPLATE_ONLY_RE = re.compile(
    r"% @@TEMPLATE-ONLY-START@@.*?% @@TEMPLATE-ONLY-END@@(?:\r?\n)?",
    flags=re.DOTALL,
)
_SAFE_PHOTO_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_WINDOWS_DRIVE_RE = re.compile(r"^[A-Za-z]:")
_WIN_FORBIDDEN_STEM_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_DEFAULT_PHOTO_NAME = "fictional-resume-photo.png"
_PHOTO_WIDTH = "30mm"
_LABEL_END_PUNCT = ("：", ":", "—", "|", "｜", "·")


def _format_label(label: str) -> str:
    cleaned = (label or "").strip()
    if not cleaned:
        return ""
    if cleaned.endswith(_LABEL_END_PUNCT):
        return cleaned
    return f"{cleaned}："


def _validate_filename_stem(filename_stem: str) -> str:
    if not isinstance(filename_stem, str):
        raise ValueError("filename_stem must be a string.")
    stem = filename_stem.strip()
    if (
        not stem
        or stem in (".", "..")
        or ".." in stem
        or stem.endswith(".")
        or _WINDOWS_DRIVE_RE.match(stem)
        or _WIN_FORBIDDEN_STEM_RE.search(stem)
    ):
        raise ValueError(f"Unsafe LaTeX filename_stem: {filename_stem!r}")
    return stem


@dataclass(frozen=True)
class LatexExportArtifact:
    tex_path: Path
    bundle_path: Path
    is_zip: bool
    included_files: list[str]


def escape_latex(value: str) -> str:
    """Single-pass escape of all 10 LaTeX special characters."""
    if not value:
        return ""
    return _LATEX_ESCAPE_RE.sub(lambda m: _LATEX_ESCAPES[m.group(0)], value)


def escape_latex_url(value: str) -> str:
    """Escape characters needing protection inside \\url{} and \\href{}."""
    if not value:
        return ""
    return _LATEX_URL_ESCAPE_RE.sub(
        lambda m: _LATEX_URL_ESCAPES[m.group(0)], value
    )


def _is_safe_http_url(url: str) -> bool:
    if not url or any(ch.isspace() for ch in url):
        return False
    parts = urlsplit(url)
    return parts.scheme.lower() in {"http", "https"} and bool(parts.netloc)


def _render_inline_latex(text: str) -> str:
    if not text:
        return ""
    parts: list[str] = []
    for tok in parse_inline(text):
        if tok.kind == "bold":
            parts.append(f"\\textbf{{{escape_latex(tok.text)}}}")
        elif tok.kind == "code":
            parts.append(f"\\texttt{{{escape_latex(tok.text)}}}")
        elif tok.kind == "link" and tok.url and _is_safe_http_url(tok.url):
            safe_url = escape_latex_url(tok.url)
            if tok.text == tok.url:
                parts.append(f"\\url{{{safe_url}}}")
            else:
                parts.append(f"\\href{{{safe_url}}}{{{escape_latex(tok.text)}}}")
        else:
            parts.append(escape_latex(tok.text))
    return "".join(parts)


def _strip_template_only(text: str) -> str:
    return _TEMPLATE_ONLY_RE.sub("", text)


def _replace_required(text: str, marker: str, replacement: str) -> str:
    if marker not in text:
        raise ValueError(f"LaTeX template missing required marker: {marker}")
    return text.replace(marker, replacement, 1)


def _join_unique(parts: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for raw in parts:
        cleaned = (raw or "").strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
    return result


def _section(title: str, body: str) -> str:
    return f"\\section*{{{escape_latex(title)}}}\n{body}" if body else ""


def _render_bullets(bullets: list[BulletItem]) -> str:
    entries: list[tuple[int, str]] = []
    for bullet in bullets:
        formatted_label = _format_label(bullet.label)
        label = f"\\textbf{{{escape_latex(formatted_label)}}}" if formatted_label else ""
        rendered = f"{label}{_render_inline_latex(bullet.text)}"
        if rendered:
            entries.append((max(0, min(bullet.level, 2)), rendered))
    if not entries:
        return ""

    lines: list[str] = ["\\begin{itemize}"]
    current_level = 0
    emitted_any = False

    for raw_level, rendered in entries:
        target_level = 0 if not emitted_any else min(raw_level, current_level + 1)
        while current_level < target_level:
            indent = "  " * (current_level + 1)
            lines.append(f"{indent}\\begin{{itemize}}")
            current_level += 1
        while current_level > target_level:
            indent = "  " * current_level
            lines.append(f"{indent}\\end{{itemize}}")
            current_level -= 1
        indent = "  " * (current_level + 1)
        lines.append(f"{indent}\\item {rendered}")
        emitted_any = True

    while current_level > 0:
        indent = "  " * current_level
        lines.append(f"{indent}\\end{{itemize}}")
        current_level -= 1
    lines.append("\\end{itemize}")
    return "\n".join(lines)


def _render_labeled_items(title: str, items: list) -> str:
    rendered: list[str] = []
    for item in items:
        formatted_label = _format_label(item.label)
        label = f"\\textbf{{{escape_latex(formatted_label)}}}" if formatted_label else ""
        body = f"{label}{_render_inline_latex(item.text)}"
        if body:
            rendered.append(f"  \\item {body}")
    if not rendered:
        return ""
    return _section(title, "\\begin{itemize}\n" + "\n".join(rendered) + "\n\\end{itemize}")


def _render_education(education: list[EducationItem]) -> str:
    blocks: list[str] = []
    for item in education:
        heading = " · ".join(escape_latex(p) for p in (item.school, item.major_degree) if p)
        parts = [f"\\asuentry{{{heading}}}{{{escape_latex(item.dates)}}}"]
        bullet_block = _render_bullets(item.bullets)
        if bullet_block:
            parts.append(bullet_block)
        blocks.append("\n".join(parts))
    return _section("教育经历", "\n\\vspace{2pt}\n".join(blocks))


def _render_experience(experience: list[ExperienceItem]) -> str:
    blocks: list[str] = []
    for item in experience:
        heading = " · ".join(escape_latex(p) for p in (item.organization, item.role) if p)
        parts = [f"\\asuentry{{{heading}}}{{{escape_latex(item.dates)}}}"]
        exp_bullets = _render_bullets(item.bullets)
        if exp_bullets:
            parts.append(exp_bullets)
        for sp in item.sub_projects:
            sp_title = f"\\textbf{{{escape_latex(sp.name)}}}"
            if sp.subtitle:
                sp_title += f" \\textbar{{}} {_render_inline_latex(sp.subtitle)}"
            parts.append(f"{sp_title}\\par")
            if sp.url and _is_safe_http_url(sp.url):
                parts.append(f"\\url{{{escape_latex_url(sp.url)}}}\\par")
            sp_bullets = _render_bullets(sp.bullets)
            if sp_bullets:
                parts.append(sp_bullets)
        blocks.append("\n".join(parts))
    return _section("实习与工作经历", "\n\\vspace{3pt}\n".join(blocks))


def _render_projects(projects: list[ProjectItem]) -> str:
    blocks: list[str] = []
    for item in projects:
        heading = " · ".join(escape_latex(p) for p in (item.name, item.organization) if p)
        parts = [f"\\asuentry{{{heading}}}{{{escape_latex(item.dates)}}}"]
        if item.subtitle:
            parts.append(f"{_render_inline_latex(item.subtitle)}\\par")
        if item.url and _is_safe_http_url(item.url):
            parts.append(f"\\url{{{escape_latex_url(item.url)}}}\\par")
        proj_bullets = _render_bullets(item.bullets)
        if proj_bullets:
            parts.append(proj_bullets)
        blocks.append("\n".join(parts))
    return _section("项目经历", "\n\\vspace{3pt}\n".join(blocks))


def _resolve_photo_source(
    raw_photo: str, assets_dir: Path, media_dir: Path
) -> Optional[Path]:
    raw = (raw_photo or "").strip()
    if not raw:
        return None
    if "\x00" in raw or _WINDOWS_DRIVE_RE.match(raw):
        raise ValueError(f"Unsafe photo path: {raw_photo!r}")

    norm = raw.replace("\\", "/")
    if norm == f"../{_DEFAULT_PHOTO_NAME}":
        norm = _DEFAULT_PHOTO_NAME

    if norm.startswith("media/"):
        resolved = MediaService(media_dir).resolve_safe_path(norm)
        if not _SAFE_PHOTO_NAME_RE.fullmatch(resolved.name):
            raise ValueError(f"Unsafe photo filename: {raw_photo!r}")
        return resolved if resolved.is_file() else None

    if (
        "/" in norm
        or norm in (".", "..")
        or ".." in norm
        or norm.startswith(".")
        or not _SAFE_PHOTO_NAME_RE.fullmatch(norm)
    ):
        raise ValueError(f"Unsafe photo filename: {raw_photo!r}")

    if norm == _DEFAULT_PHOTO_NAME:
        assets_root = assets_dir.resolve()
        candidate = (assets_root / norm).resolve()
        if not candidate.is_relative_to(assets_root):
            raise ValueError(f"Photo path escapes assets directory: {raw_photo!r}")
        return candidate if candidate.is_file() else None

    return None


def _overleaf_readme(tex_filename: str, photo_filename: str) -> str:
    return (
        "Overleaf 编译说明（XeLaTeX）\n"
        "=============================\n\n"
        "1. 登录 Overleaf，点击 New Project -> Blank Project -> Create 新建空白项目。\n"
        f"2. 将本压缩包中的 {tex_filename} 与证件照文件 {photo_filename} 一并上传到项目根目录（保持同级且文件名不变）。\n"
        f"3. 点击左上角 Menu/File -> Settings，将 Main document 设为 {tex_filename}，"
        "Compiler 切换为 XeLaTeX（中文编译必需），最后点击 Recompile。\n"
    )


def build_latex_bundle(
    content: CanonicalResumeContent,
    latex_template_id: str,
    assets_dir: Path,
    media_dir: Path,
    out_dir: Path,
    filename_stem: str,
) -> LatexExportArtifact:
    """Render CanonicalResumeContent into an ASu-compatible XeLaTeX .tex or Overleaf .zip bundle."""
    stem = _validate_filename_stem(filename_stem)
    meta = get_template_meta(latex_template_id)
    if meta.family != "latex":
        raise ValueError(
            f"Template {latex_template_id!r} belongs to family {meta.family!r}, not 'latex'."
        )

    assets_root = Path(assets_dir).resolve()
    template_path = (assets_root / meta.source_relpath).resolve()
    preamble_path = (assets_root / "latex-resume" / "frame" / "preamble.tex").resolve()
    if not template_path.is_relative_to(assets_root) or not preamble_path.is_relative_to(
        assets_root
    ):
        raise ValueError("LaTeX template path escapes assets directory.")

    template_src = _strip_template_only(template_path.read_text(encoding="utf-8"))
    preamble_src = _strip_template_only(preamble_path.read_text(encoding="utf-8")).strip()

    profile = content.profile
    photo_src = _resolve_photo_source(profile.photo, assets_root, Path(media_dir))
    photo_name = photo_src.name if photo_src is not None else ""

    contact_parts: list[str] = []
    if profile.phone:
        contact_parts.append(escape_latex(profile.phone))
    if profile.email:
        contact_parts.append(escape_latex(profile.email))
    if profile.wechat_or_portfolio:
        contact_parts.append(_render_inline_latex(profile.wechat_or_portfolio))
    contact = " \\textbar{} ".join(contact_parts)

    headline_tokens = _join_unique(
        [
            profile.target_role,
            profile.city,
            profile.birth_date,
            profile.political_status,
            profile.language,
            *profile.headline_items,
        ]
    )
    headline = " · ".join(escape_latex(tok) for tok in headline_tokens)

    hidden = set(content.template.hidden_sections)
    education_tex = "" if "education" in hidden else _render_education(content.education)
    experience_tex = "" if "experience" in hidden else _render_experience(content.experience)
    projects_tex = "" if "projects" in hidden else _render_projects(content.projects)
    school_tex = "" if "school" in hidden else _render_labeled_items("校园经历", content.school)
    skills_tex = "" if "skills" in hidden else _render_labeled_items("专业技能", content.skills)
    self_eval_tex = (
        ""
        if "self_evaluation" in hidden
        else _render_labeled_items("自我评价", content.self_evaluation)
    )

    out = _replace_required(template_src, "% @PREAMBLE", preamble_src)
    out = _replace_required(
        out,
        "% @PHOTOWIDTH",
        f"\\setlength{{\\asuphotowidth}}{{{_PHOTO_WIDTH if photo_name else '0pt'}}}",
    )
    out = _replace_required(
        out,
        "% @PHOTO",
        (
            f"\\begin{{minipage}}[c]{{\\asuphotowidth}}\\raggedleft\\asuphoto{{{photo_name}}}\\end{{minipage}}"
            if photo_name
            else ""
        ),
    )
    out = _replace_required(out, "% @NAME", f"\\asuname{{{escape_latex(profile.name)}}}")
    out = _replace_required(out, "% @CONTACT", f"\\asumeta{{{contact}}}" if contact else "")
    out = _replace_required(out, "% @HEADLINE", f"\\asumeta{{{headline}}}" if headline else "")
    out = _replace_required(out, "% @EDUCATION", education_tex)
    out = _replace_required(out, "% @EXPERIENCE", experience_tex)
    out = _replace_required(out, "% @PROJECTS", projects_tex)
    out = _replace_required(out, "% @SCHOOL", school_tex)
    out = _replace_required(out, "% @SKILLS", skills_tex)
    out = _replace_required(out, "% @SELF_EVALUATION", self_eval_tex)

    out_path = Path(out_dir)
    out_root = out_path.resolve()
    tex_path = (out_root / f"{stem}.tex").resolve()
    zip_path = (out_root / f"{stem}.zip").resolve()
    if (
        tex_path == out_root
        or not tex_path.is_relative_to(out_root)
        or zip_path == out_root
        or not zip_path.is_relative_to(out_root)
    ):
        raise ValueError(f"LaTeX output path escapes out_dir: {filename_stem!r}")
    if tex_path in (template_path, preamble_path):
        raise ValueError("LaTeX output cannot overwrite a mother template.")
    out_path.mkdir(parents=True, exist_ok=True)
    tex_path.write_text(out, encoding="utf-8")

    if photo_src is None:
        return LatexExportArtifact(
            tex_path=tex_path,
            bundle_path=tex_path,
            is_zip=False,
            included_files=[tex_path.name],
        )

    photo_dst = (out_root / photo_name).resolve()
    if photo_dst != photo_src.resolve():
        shutil.copy2(photo_src, photo_dst)

    readme_path = (out_root / "README-Overleaf.txt").resolve()
    readme_path.write_text(_overleaf_readme(tex_path.name, photo_name), encoding="utf-8")

    included = [tex_path.name, photo_name, readme_path.name]
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(tex_path, arcname=tex_path.name)
        zf.write(photo_dst, arcname=photo_name)
        zf.write(readme_path, arcname=readme_path.name)

    return LatexExportArtifact(
        tex_path=tex_path,
        bundle_path=zip_path,
        is_zip=True,
        included_files=included,
    )
