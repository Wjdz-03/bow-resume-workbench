from datetime import date
import re
from typing import Any, Optional

from bs4 import BeautifulSoup, NavigableString, Tag

from app.schemas.claims import ClaimRecord
from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    EducationItem,
    ExperienceItem,
    ProfileInfo,
    ProjectItem,
    SchoolItem,
    SelfEvaluationItem,
    SkillItem,
    SubProjectItem,
    TemplateSettings,
)
from app.services.gate_validator import validate_claim_ledger_dict


def export_ledger_json(
    claims: list[ClaimRecord], profile: Optional[dict[str, Any]] = None
) -> dict[str, Any]:
    """Serialize claims into ASu Claim Ledger schema v1 dict."""
    merged_profile: dict[str, Any] = {
        "candidate_id": "candidate-local",
        "target_roles": ["软件工程师"],
        "updated_at": date.today().isoformat(),
    }
    if profile:
        merged_profile.update(profile)

    serialized_claims: list[dict[str, Any]] = []
    for claim in claims:
        serialized_claims.append(
            {
                "id": claim.id,
                "category": claim.category,
                "tags": list(claim.tags),
                "source_fact": claim.source_fact,
                "candidate_wording": claim.candidate_wording,
                "sources": [s.model_dump(exclude_none=True) for s in claim.sources],
                "responsibility_level": claim.responsibility_level,
                "verification_status": claim.verification_status,
                "allowed_uses": list(claim.allowed_uses),
                "interview_details": claim.interview_details.model_dump(),
                "boundary": claim.boundary,
                "risk_notes": list(claim.risk_notes),
                "last_verified": claim.last_verified,
            }
        )

    return {
        "schema_version": 1,
        "profile": merged_profile,
        "claims": serialized_claims,
    }


def import_ledger_json(payload: dict[str, Any]) -> tuple[list[ClaimRecord], list[str]]:
    """Validate and parse an ASu Claim Ledger v1 dict."""
    errors = validate_claim_ledger_dict(payload)
    if errors:
        return [], errors
    claims = [ClaimRecord.model_validate(item) for item in payload["claims"]]
    return claims, []


def _clean_ws(text: str) -> str:
    return re.sub(r"[ \t\r\n]+", " ", text).strip()


def _node_to_inline(node: Any) -> str:
    if isinstance(node, NavigableString):
        return str(node)
    if not isinstance(node, Tag):
        return ""

    name = node.name.lower()
    if name == "br":
        return "\n"

    inner = "".join(_node_to_inline(child) for child in node.children)
    if name in ("strong", "b"):
        stripped = _clean_ws(inner)
        return f"**{stripped}**" if stripped else ""
    classes = set(node.get("class") or [])
    if name == "code" or (name == "span" and "code" in classes):
        stripped = _clean_ws(inner)
        return f"`{stripped}`" if stripped else ""
    if name == "a":
        href = (node.get("href") or "").strip()
        label = _clean_ws(inner)
        if href.lower().startswith(("http://", "https://")) and label:
            return f"[{label}]({href})"
        return label
    return inner


def _split_label_text(tag: Tag) -> tuple[str, str]:
    children = [
        child
        for child in tag.children
        if not (isinstance(child, NavigableString) and not str(child).strip())
    ]
    if children and isinstance(children[0], Tag) and children[0].name.lower() in (
        "strong",
        "b",
    ):
        lead = _clean_ws(children[0].get_text())
        if lead.endswith(("：", ":")):
            rest = _clean_ws("".join(_node_to_inline(c) for c in children[1:]))
            return lead, rest

    raw = _clean_ws("".join(_node_to_inline(c) for c in tag.children))
    colon_match = re.match(r"^([^：:\n]{1,18}[：:])\s*(.+)$", raw)
    if colon_match and not colon_match.group(2).startswith("//"):
        return colon_match.group(1).strip(), colon_match.group(2).strip()
    return "", raw


def _classify_section(heading_text: str) -> Optional[str]:
    text = _clean_ws(heading_text)
    if "教育" in text:
        return "education"
    if "实习" in text or "工作" in text:
        return "experience"
    if "项目" in text:
        return "projects"
    if "技能" in text:
        return "skills"
    if "校园" in text or "荣誉" in text or "奖" in text:
        return "school"
    if "评价" in text:
        return "self_evaluation"
    return None


def _split_title_pair(text: str) -> tuple[str, str]:
    cleaned = _clean_ws(text)
    for sep in ("　|　", "|", "｜"):
        if sep in cleaned:
            left, right = cleaned.split(sep, 1)
            return _clean_ws(left), _clean_ws(right)
    return cleaned, ""


def _split_org_role(text: str) -> tuple[str, str]:
    cleaned = _clean_ws(text)
    if " · " in cleaned:
        left, right = cleaned.split(" · ", 1)
        return _clean_ws(left), _clean_ws(right)
    return cleaned, ""


def _li_level(li: Tag) -> int:
    classes = set(li.get("class") or [])
    if "nested-deep" in classes:
        return 2
    if "nested" in classes:
        return 1
    return 0


def _parse_bullets(container: Optional[Tag], prefix: str) -> list[BulletItem]:
    if container is None:
        return []
    bullets: list[BulletItem] = []
    for idx, li in enumerate(container.select("li"), start=1):
        label, text = _split_label_text(li)
        if label or text:
            bullets.append(
                BulletItem(
                    id=f"{prefix}-b{idx}",
                    label=label,
                    text=text,
                    level=_li_level(li),
                )
            )
    return bullets


def _parse_asu_sheets(soup: BeautifulSoup) -> CanonicalResumeContent:
    content = CanonicalResumeContent(
        template=TemplateSettings(family="asu", template_id="asu-default")
    )
    sheets = soup.select("main.sheet")

    # Header from first sheet
    header = soup.select_one("main.sheet .header-grid")
    if header is not None:
        h1 = header.find("h1")
        if h1:
            content.profile.name = _clean_ws(h1.get_text())
        photo_img = header.select_one(".profile-photo-slot img")
        if photo_img and photo_img.get("src"):
            content.profile.photo = photo_img["src"].strip()

        for row in header.select(".meta-row"):
            spans = [
                _clean_ws(sp.get_text())
                for sp in row.find_all("span", recursive=False)
                if "separator" not in (sp.get("class") or [])
            ]
            if spans:
                icons = row.find_all("img", class_="meta-icon")
                for idx, val in enumerate(spans):
                    hint = ""
                    if idx < len(icons):
                        hint = (
                            f"{icons[idx].get('src', '')} {icons[idx].get('alt', '')}"
                        ).lower()
                    if "phone" in hint or "电话" in hint:
                        content.profile.phone = val
                    elif "envelope" in hint or "mail" in hint or "邮箱" in hint:
                        content.profile.email = val
                    elif "wechat" in hint or "微信" in hint:
                        content.profile.wechat_or_portfolio = val
                    elif "@" in val and not content.profile.email:
                        content.profile.email = val
                    elif not content.profile.wechat_or_portfolio:
                        content.profile.wechat_or_portfolio = val
            else:
                line = _clean_ws(row.get_text())
                if line:
                    content.profile.headline_items.append(line)
                    if not content.profile.target_role and "·" in line:
                        parts = [_clean_ws(p) for p in line.split("·")]
                        if len(parts) >= 2:
                            content.profile.target_role = parts[1]

    current_section: Optional[str] = None
    proj_context: dict[str, str] = {"organization": "", "logo": "", "dates": ""}

    for sheet in sheets:
        for section in sheet.find_all("section", class_="section", recursive=False):
            heading = section.find("h2", class_="section-title")
            if heading is not None:
                classified = _classify_section(heading.get_text())
                if classified:
                    current_section = classified

            if current_section == "education":
                for company in section.find_all("div", class_="company", recursive=False):
                    name_div = company.find("div", class_="company-name")
                    major_span = (
                        name_div.find("span", class_="education-major")
                        if name_div
                        else None
                    )
                    major_text = ""
                    if major_span is not None:
                        major_text = _clean_ws(major_span.get_text()).lstrip("·").strip()
                        major_span.extract()
                    school_text = _clean_ws(name_div.get_text()) if name_div else ""
                    meta_div = company.find("div", class_="company-meta")
                    logo_img = company.find("img", class_="company-logo")
                    idx = len(content.education) + 1
                    content.education.append(
                        EducationItem(
                            id=f"edu-{idx}",
                            school=school_text,
                            major_degree=major_text,
                            dates=_clean_ws(meta_div.get_text()) if meta_div else "",
                            logo=logo_img["src"].strip()
                            if logo_img and logo_img.get("src")
                            else "",
                        )
                    )

            elif current_section == "experience":
                company = section.find("div", class_="company", recursive=False)
                current_exp: Optional[ExperienceItem] = None
                if company is not None:
                    name_div = company.find("div", class_="company-name")
                    org, role = _split_org_role(name_div.get_text() if name_div else "")
                    meta_div = company.find("div", class_="company-meta")
                    logo_img = company.find("img", class_="company-logo")
                    exp_idx = len(content.experience) + 1
                    current_exp = ExperienceItem(
                        id=f"exp-{exp_idx}",
                        organization=org,
                        role=role,
                        dates=_clean_ws(meta_div.get_text()) if meta_div else "",
                        logo=logo_img["src"].strip()
                        if logo_img and logo_img.get("src")
                        else "",
                    )
                    content.experience.append(current_exp)

                articles = section.find_all("article", class_="project", recursive=False)
                if articles and current_exp is None:
                    if content.experience:
                        current_exp = content.experience[-1]
                    else:
                        current_exp = ExperienceItem(id="exp-1")
                        content.experience.append(current_exp)

                for article in articles:
                    title_div = article.find("div", class_="project-title")
                    sp_name, sp_sub = _split_title_pair(
                        title_div.get_text() if title_div else ""
                    )
                    sp_idx = len(current_exp.sub_projects) + 1
                    sp_id = f"{current_exp.id}-sp{sp_idx}"
                    ul = article.find("ul")
                    current_exp.sub_projects.append(
                        SubProjectItem(
                            id=sp_id,
                            name=sp_name,
                            subtitle=sp_sub,
                            bullets=_parse_bullets(ul, sp_id),
                        )
                    )

            elif current_section == "projects":
                company = section.find("div", class_="company", recursive=False)
                if company is not None:
                    name_div = company.find("div", class_="company-name")
                    meta_div = company.find("div", class_="company-meta")
                    logo_img = company.find("img", class_="company-logo")
                    proj_context = {
                        "organization": _clean_ws(name_div.get_text()) if name_div else "",
                        "logo": logo_img["src"].strip()
                        if logo_img and logo_img.get("src")
                        else "",
                        "dates": _clean_ws(meta_div.get_text()) if meta_div else "",
                    }

                for article in section.find_all(
                    "article", class_="project", recursive=False
                ):
                    title_div = article.find("div", class_="project-title")
                    p_name, p_sub = _split_title_pair(
                        title_div.get_text() if title_div else ""
                    )
                    p_idx = len(content.projects) + 1
                    p_id = f"proj-{p_idx}"
                    ul = article.find("ul")
                    content.projects.append(
                        ProjectItem(
                            id=p_id,
                            organization=proj_context["organization"],
                            logo=proj_context["logo"],
                            name=p_name,
                            subtitle=p_sub,
                            dates=proj_context["dates"],
                            bullets=_parse_bullets(ul, p_id),
                        )
                    )

            elif current_section == "school":
                for li in section.select("li"):
                    label, text = _split_label_text(li)
                    if label or text:
                        idx = len(content.school) + 1
                        content.school.append(
                            SchoolItem(id=f"sc-{idx}", label=label, text=text)
                        )

            elif current_section == "skills":
                lis = section.select("li")
                if lis:
                    for li in lis:
                        label, text = _split_label_text(li)
                        if label or text:
                            idx = len(content.skills) + 1
                            content.skills.append(
                                SkillItem(id=f"sk-{idx}", label=label, text=text)
                            )
                else:
                    body_div = next(
                        (
                            div
                            for div in section.find_all("div", recursive=False)
                            if "company" not in (div.get("class") or [])
                        ),
                        None,
                    )
                    if body_div is not None:
                        raw_markup = "".join(
                            _node_to_inline(child) for child in body_div.children
                        )
                        for line in raw_markup.split("\n"):
                            cleaned = _clean_ws(line)
                            if not cleaned:
                                continue
                            label = ""
                            text = cleaned
                            bold_match = re.match(
                                r"^\*\*([^*]+?[：:])\*\*\s*(.+)$", cleaned
                            )
                            if bold_match:
                                label = bold_match.group(1).strip()
                                text = bold_match.group(2).strip()
                            else:
                                plain_match = re.match(
                                    r"^([^：:\n]{1,18}[：:])\s*(.+)$", cleaned
                                )
                                if plain_match and not plain_match.group(2).startswith(
                                    "//"
                                ):
                                    label = plain_match.group(1).strip()
                                    text = plain_match.group(2).strip()
                            idx = len(content.skills) + 1
                            content.skills.append(
                                SkillItem(id=f"sk-{idx}", label=label, text=text)
                            )

            elif current_section == "self_evaluation":
                for node in section.find_all(["p", "li"]):
                    label, text = _split_label_text(node)
                    if label or text:
                        idx = len(content.self_evaluation) + 1
                        content.self_evaluation.append(
                            SelfEvaluationItem(id=f"se-{idx}", label=label, text=text)
                        )

    return content


def _parse_classic_resume(soup: BeautifulSoup) -> CanonicalResumeContent:
    content = CanonicalResumeContent(
        template=TemplateSettings(family="classic-18", template_id="01")
    )
    page = soup.select_one("main.resume-page")
    if page is None:
        return content

    header = page.select_one("header.resume-header")
    if header is not None:
        h1 = header.find("h1")
        if h1:
            content.profile.name = _clean_ws(h1.get_text())
        headline = header.select_one(".headline")
        if headline:
            content.profile.target_role = _clean_ws(headline.get_text())
        photo_img = header.select_one(".photo-frame img")
        if photo_img and photo_img.get("src"):
            content.profile.photo = photo_img["src"].strip()

        for span in header.select(".contact-grid span"):
            text = _clean_ws(span.get_text())
            if not text:
                continue
            if text.startswith(("出生年月：", "出生年月:")):
                content.profile.birth_date = re.split(r"[：:]", text, maxsplit=1)[
                    1
                ].strip()
            elif text.startswith(("电话：", "电话:")):
                content.profile.phone = re.split(r"[：:]", text, maxsplit=1)[1].strip()
            elif text.startswith(("邮箱：", "邮箱:")):
                content.profile.email = re.split(r"[：:]", text, maxsplit=1)[1].strip()
            elif text.startswith(("微信：", "微信:", "主页：", "主页:")):
                content.profile.wechat_or_portfolio = re.split(
                    r"[：:]", text, maxsplit=1
                )[1].strip()
            elif text.startswith(("英语：", "英语:")):
                content.profile.language = re.split(r"[：:]", text, maxsplit=1)[1].strip()
            elif "·" in text and not content.profile.city:
                city, status = [p.strip() for p in text.split("·", 1)]
                content.profile.city = city
                content.profile.political_status = status
            else:
                content.profile.headline_items.append(text)

    for section in page.select("section.resume-section"):
        heading = section.find("h2", class_="section-title")
        sec_key = _classify_section(heading.get_text() if heading else "")
        if sec_key == "education":
            for idx, entry in enumerate(section.select("article.entry"), start=1):
                date_el = entry.select_one(".date")
                org_el = entry.select_one(".org")
                role_el = entry.select_one(".role")
                edu_id = f"edu-{idx}"
                content.education.append(
                    EducationItem(
                        id=edu_id,
                        school=_clean_ws(org_el.get_text()) if org_el else "",
                        major_degree=_clean_ws(role_el.get_text()) if role_el else "",
                        dates=_clean_ws(date_el.get_text()) if date_el else "",
                        bullets=_parse_bullets(entry.find("ul"), edu_id),
                    )
                )
        elif sec_key == "experience":
            for idx, entry in enumerate(section.select("article.entry"), start=1):
                date_el = entry.select_one(".date")
                org_el = entry.select_one(".org")
                role_el = entry.select_one(".role")
                exp_id = f"exp-{idx}"
                content.experience.append(
                    ExperienceItem(
                        id=exp_id,
                        organization=_clean_ws(org_el.get_text()) if org_el else "",
                        role=_clean_ws(role_el.get_text()) if role_el else "",
                        dates=_clean_ws(date_el.get_text()) if date_el else "",
                        bullets=_parse_bullets(entry.find("ul"), exp_id),
                    )
                )
        elif sec_key == "projects":
            for idx, entry in enumerate(section.select("article.entry"), start=1):
                date_el = entry.select_one(".date")
                org_el = entry.select_one(".org")
                role_el = entry.select_one(".role")
                proj_id = f"proj-{idx}"
                content.projects.append(
                    ProjectItem(
                        id=proj_id,
                        name=_clean_ws(org_el.get_text()) if org_el else "",
                        subtitle=_clean_ws(role_el.get_text()) if role_el else "",
                        dates=_clean_ws(date_el.get_text()) if date_el else "",
                        bullets=_parse_bullets(entry.find("ul"), proj_id),
                    )
                )
        elif sec_key == "skills":
            for idx, li in enumerate(section.select("li"), start=1):
                label, text = _split_label_text(li)
                if label or text:
                    content.skills.append(SkillItem(id=f"sk-{idx}", label=label, text=text))
        elif sec_key == "school":
            for idx, li in enumerate(section.select("li"), start=1):
                label, text = _split_label_text(li)
                if label or text:
                    content.school.append(SchoolItem(id=f"sc-{idx}", label=label, text=text))
        elif sec_key == "self_evaluation":
            nodes = section.select("p.section-copy") or section.select("li")
            for idx, node in enumerate(nodes, start=1):
                label, text = _split_label_text(node)
                if label or text:
                    content.self_evaluation.append(
                        SelfEvaluationItem(id=f"se-{idx}", label=label, text=text)
                    )

    return content


def import_asu_html(html_text: str) -> CanonicalResumeContent:
    """Parse ASu `main.sheet` or classic-18 `main.resume-page` HTML into canonical content."""
    soup = BeautifulSoup(html_text, "html.parser")
    if soup.select_one("main.sheet") is not None:
        return _parse_asu_sheets(soup)
    if soup.select_one("main.resume-page") is not None:
        return _parse_classic_resume(soup)
    return CanonicalResumeContent()
