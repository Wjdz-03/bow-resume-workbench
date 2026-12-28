from datetime import date
import re
from typing import Any, Optional

from app.schemas.claims import ClaimRecord
from app.schemas.comments import GateIssue, GateReport
from app.schemas.resume import ExperienceItem, ProjectItem, ResumeRecord
from app.services.inline_markup import extract_links

SUPPORTED_SCHEMA_VERSION = 1
RESPONSIBILITY_LEVELS = {"参与", "负责模块", "主导方案或交付", "项目负责人"}
VERIFICATION_STATUSES = {"已确认", "待确认", "已过期", "不采用"}

REQUIRED_PROFILE_FIELDS = {"candidate_id", "target_roles", "updated_at"}
REQUIRED_CLAIM_FIELDS = {
    "id",
    "source_fact",
    "candidate_wording",
    "sources",
    "responsibility_level",
    "verification_status",
    "allowed_uses",
    "interview_details",
    "boundary",
    "risk_notes",
    "last_verified",
}
REQUIRED_SOURCE_FIELDS = {"type", "location", "public"}
REQUIRED_INTERVIEW_FIELDS = {"decisions", "difficulties", "verification", "result"}

_PLACEHOLDER_RE = re.compile(r"待补充|待确认|【待补|YYYY\.MM|20XX|虚构示例")
_WEAK_LINK_LABEL_RE = re.compile(
    r"^(?:网站|链接|点击查看|查看|CODE|PAPER|DEMO|REPO|LINK|URL)$",
    re.IGNORECASE,
)
_TRACKING_PARAM_RE = re.compile(r"(?:utm_|spm=|fbclid=|gclid=)", re.IGNORECASE)
_MD_LINK_STRIP_RE = re.compile(r"\[([^\]\n]+)\]\([^\s\n)]+\)")
_BARE_URL_STRIP_RE = re.compile(r"https?://\S+")
_DATE_STRIP_RE = re.compile(r"(?<!\d)(?:19|20)\d{2}[./-]\d{1,2}(?:[./-]\d{1,2})?(?!\d)")
_METRIC_RE = re.compile(
    r"(?<![a-zA-Z0-9_])(\d+(?:\.\d+)?(?:\s?(?:%|ms|倍|项|万)|[swk])?)(?![a-zA-Z0-9_])",
    re.IGNORECASE,
)
_PURE_YEAR_RE = re.compile(r"(?:19|20)\d{2}")


def _format_keys(keys: set[str]) -> str:
    return "[" + ", ".join(sorted(repr(k) for k in keys)) + "]"


def _require_fields(
    value: dict[str, Any], required: set[str], path: str, errors: list[str]
) -> None:
    missing = required - set(value)
    if missing:
        errors.append(f"{path} 缺少字段：{_format_keys(missing)}")


def _validate_nonempty_string(value: Any, path: str, errors: list[str]) -> None:
    if not isinstance(value, str) or not value.strip():
        errors.append(f"{path} 必须是非空字符串")


def _validate_string_list(value: Any, path: str, errors: list[str]) -> None:
    if not isinstance(value, list):
        errors.append(f"{path} 必须是数组")
        return
    for index, item in enumerate(value):
        _validate_nonempty_string(item, f"{path}[{index}]", errors)


def _validate_date(
    value: Any, path: str, errors: list[str], *, nullable: bool
) -> None:
    if value is None and nullable:
        return
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        suffix = "或 null" if nullable else ""
        errors.append(f"{path} 必须是 YYYY-MM-DD 日期{suffix}")
        return
    try:
        date.fromisoformat(value)
    except ValueError:
        errors.append(f"{path} 必须是合法的 YYYY-MM-DD 日期")


def _validate_source(value: Any, path: str, errors: list[str]) -> None:
    if not isinstance(value, dict):
        errors.append(f"{path} 必须是对象")
        return
    _require_fields(value, REQUIRED_SOURCE_FIELDS, path, errors)
    for field in ("type", "location"):
        if field in value:
            _validate_nonempty_string(value[field], f"{path}.{field}", errors)
    if "public" in value and not isinstance(value["public"], bool):
        errors.append(f"{path}.public 必须是布尔值")
    if "note" in value and not isinstance(value["note"], str):
        errors.append(f"{path}.note 必须是字符串")


def _validate_interview_details(value: Any, path: str, errors: list[str]) -> None:
    if not isinstance(value, dict):
        errors.append(f"{path} 必须是对象")
        return
    _require_fields(value, REQUIRED_INTERVIEW_FIELDS, path, errors)
    for field in ("decisions", "difficulties", "verification"):
        if field in value:
            _validate_string_list(value[field], f"{path}.{field}", errors)
    if (
        "result" in value
        and value["result"] is not None
        and not isinstance(value["result"], str)
    ):
        errors.append(f"{path}.result 必须是字符串或 null")


def validate_claim_ledger_dict(payload: dict) -> list[str]:
    """Validate an ASu claim-evidence ledger dict aligned with validate_claim_ledger.py."""
    errors: list[str] = []
    if not isinstance(payload, dict):
        return ["文档根节点必须是对象"]

    schema_version = payload.get("schema_version")
    if (
        not isinstance(schema_version, int)
        or isinstance(schema_version, bool)
        or schema_version != SUPPORTED_SCHEMA_VERSION
    ):
        errors.append(f"schema_version 必须是 {SUPPORTED_SCHEMA_VERSION}")

    profile = payload.get("profile")
    if not isinstance(profile, dict):
        errors.append("profile 必须是对象")
    else:
        _require_fields(profile, REQUIRED_PROFILE_FIELDS, "profile", errors)
        if "candidate_id" in profile:
            _validate_nonempty_string(
                profile["candidate_id"], "profile.candidate_id", errors
            )
        if "target_roles" in profile:
            _validate_string_list(
                profile["target_roles"], "profile.target_roles", errors
            )
        if "updated_at" in profile:
            _validate_date(
                profile["updated_at"], "profile.updated_at", errors, nullable=False
            )

    claims = payload.get("claims")
    if not isinstance(claims, list):
        errors.append("claims 必须是数组")
        return errors

    seen_ids: set[str] = set()
    for index, claim in enumerate(claims):
        path = f"claims[{index}]"
        if not isinstance(claim, dict):
            errors.append(f"{path} 必须是对象")
            continue

        _require_fields(claim, REQUIRED_CLAIM_FIELDS, path, errors)
        for field in ("id", "source_fact", "candidate_wording", "boundary"):
            if field in claim:
                _validate_nonempty_string(claim[field], f"{path}.{field}", errors)

        claim_id = claim.get("id")
        if isinstance(claim_id, str) and claim_id.strip():
            if claim_id in seen_ids:
                errors.append(f"{path}.id 与其他主张重复：{claim_id!r}")
            seen_ids.add(claim_id)

        responsibility = claim.get("responsibility_level")
        if "responsibility_level" in claim and (
            not isinstance(responsibility, str)
            or responsibility not in RESPONSIBILITY_LEVELS
        ):
            errors.append(
                f"{path}.responsibility_level 必须是：{_format_keys(RESPONSIBILITY_LEVELS)}"
            )

        status = claim.get("verification_status")
        if "verification_status" in claim and (
            not isinstance(status, str) or status not in VERIFICATION_STATUSES
        ):
            errors.append(
                f"{path}.verification_status 必须是：{_format_keys(VERIFICATION_STATUSES)}"
            )

        sources = claim.get("sources")
        if isinstance(sources, list):
            for source_index, source in enumerate(sources):
                _validate_source(source, f"{path}.sources[{source_index}]", errors)
        elif "sources" in claim:
            errors.append(f"{path}.sources 必须是数组")

        for field in ("allowed_uses", "risk_notes"):
            if field in claim:
                _validate_string_list(claim[field], f"{path}.{field}", errors)

        if "interview_details" in claim:
            _validate_interview_details(
                claim["interview_details"], f"{path}.interview_details", errors
            )
        if "last_verified" in claim:
            _validate_date(
                claim["last_verified"], f"{path}.last_verified", errors, nullable=True
            )

        if status == "已确认":
            wording = claim.get("candidate_wording")
            if isinstance(wording, str) and "【待补" in wording:
                errors.append(
                    f"{path}.candidate_wording：已确认主张不能包含【待补】占位符"
                )
            if not isinstance(sources, list) or len(sources) == 0:
                errors.append(f"{path}.sources：已确认主张至少需要 1 条来源")
            if claim.get("last_verified") is None:
                errors.append(
                    f"{path}.last_verified：已确认主张必须填写 last_verified 日期"
                )

    return errors


def _extract_metrics(text: str) -> list[str]:
    cleaned = _MD_LINK_STRIP_RE.sub(r"\1", text)
    cleaned = _BARE_URL_STRIP_RE.sub(" ", cleaned)
    cleaned = _DATE_STRIP_RE.sub(" ", cleaned)
    tokens: list[str] = []
    seen: set[str] = set()
    for match in _METRIC_RE.finditer(cleaned):
        raw = re.sub(r"\s+", "", match.group(1)).lower()
        if not raw or _PURE_YEAR_RE.fullmatch(raw):
            continue
        if raw not in seen:
            seen.add(raw)
            tokens.append(raw)
    return tokens


def _check_text_field(
    node_id: str,
    text: str,
    issues: list[GateIssue],
    *,
    claim_id: Optional[str] = None,
) -> None:
    if not text:
        return

    placeholder = _PLACEHOLDER_RE.search(text)
    if placeholder:
        issues.append(
            GateIssue(
                code="PLACEHOLDER_TEXT",
                severity="blocker",
                node_id=node_id,
                claim_id=claim_id,
                message=f"检测到未清理的占位符文本：{placeholder.group(0)}",
            )
        )

    for link in extract_links(text):
        if not link.is_bare and _WEAK_LINK_LABEL_RE.fullmatch(link.label.strip()):
            issues.append(
                GateIssue(
                    code="WEAK_LINK_LABEL",
                    severity="warning",
                    node_id=node_id,
                    claim_id=claim_id,
                    message=f"链接文案过于宽泛：{link.label}",
                )
            )
        if _TRACKING_PARAM_RE.search(link.url):
            issues.append(
                GateIssue(
                    code="TRACKING_PARAM_URL",
                    severity="warning",
                    node_id=node_id,
                    claim_id=claim_id,
                    message=f"链接包含跟踪参数：{link.url}",
                )
            )


def _check_claim_binding(
    node_id: str,
    claim_id: Optional[str],
    text: str,
    claims_by_id: dict[str, ClaimRecord],
    issues: list[GateIssue],
    *,
    check_unbound: bool,
    strict_evidence: bool,
) -> None:
    if not claim_id:
        if check_unbound:
            issues.append(
                GateIssue(
                    code="UNBOUND_BULLET",
                    severity="blocker" if strict_evidence else "warning",
                    node_id=node_id,
                    claim_id=None,
                    message="该要点尚未绑定 Claim 证据记录。",
                )
            )
        return

    claim = claims_by_id.get(claim_id)
    if claim is None:
        issues.append(
            GateIssue(
                code="UNCONFIRMED_CLAIM",
                severity="blocker",
                node_id=node_id,
                claim_id=claim_id,
                message=f"引用的 Claim 不存在：{claim_id}",
            )
        )
        return

    if claim.verification_status != "已确认":
        issues.append(
            GateIssue(
                code="UNCONFIRMED_CLAIM",
                severity="blocker",
                node_id=node_id,
                claim_id=claim_id,
                message=f"引用的 Claim 状态为「{claim.verification_status}」，不可用于最终导出。",
            )
        )
        return

    allowed_metrics = set(_extract_metrics(claim.source_fact)) | set(
        _extract_metrics(claim.candidate_wording)
    )
    drifted = [tok for tok in _extract_metrics(text) if tok not in allowed_metrics]
    if drifted:
        issues.append(
            GateIssue(
                code="NUMERIC_DRIFT",
                severity="warning",
                node_id=node_id,
                claim_id=claim_id,
                message=(
                    f"检测到与绑定 Claim 证据不一致或未出现的数据：{', '.join(drifted)}"
                ),
            )
        )


def _experience_claim_ids(exp: ExperienceItem) -> set[str]:
    ids = {b.claim_id for b in exp.bullets if b.claim_id}
    for sp in exp.sub_projects:
        ids.update(b.claim_id for b in sp.bullets if b.claim_id)
    return ids


def _project_claim_ids(proj: ProjectItem) -> set[str]:
    return {b.claim_id for b in proj.bullets if b.claim_id}


def _check_paired_consistency(
    resume: ResumeRecord,
    paired_resume: ResumeRecord,
    issues: list[GateIssue],
) -> None:
    other_exps = paired_resume.content.experience
    matched_exp_indices: set[int] = set()
    for exp in resume.content.experience:
        org = exp.organization.strip()
        role = exp.role.strip()
        my_claims = _experience_claim_ids(exp)

        match_idx: Optional[int] = None
        if org:
            for idx, other in enumerate(other_exps):
                if idx in matched_exp_indices:
                    continue
                if other.organization.strip() == org and other.role.strip() == role:
                    match_idx = idx
                    break
        if match_idx is None and org:
            candidates = [
                idx
                for idx, other in enumerate(other_exps)
                if idx not in matched_exp_indices and other.organization.strip() == org
            ]
            overlap_candidates = [
                idx
                for idx in candidates
                if my_claims and (my_claims & _experience_claim_ids(other_exps[idx]))
            ]
            if overlap_candidates:
                match_idx = overlap_candidates[0]
            elif len(candidates) == 1:
                match_idx = candidates[0]
        if match_idx is None and my_claims:
            for idx, other in enumerate(other_exps):
                if idx in matched_exp_indices:
                    continue
                if my_claims & _experience_claim_ids(other):
                    match_idx = idx
                    break

        if match_idx is None:
            continue
        matched_exp_indices.add(match_idx)
        other = other_exps[match_idx]
        node_id = f"experience.{exp.id}"
        if exp.dates.strip() != other.dates.strip():
            issues.append(
                GateIssue(
                    code="PAIRED_MISMATCH",
                    severity="warning",
                    node_id=node_id,
                    message=(
                        f"配对简历经历「{org or exp.id}」时间不一致："
                        f"当前={exp.dates or '(空)'}，配对={other.dates or '(空)'}"
                    ),
                )
            )
        if exp.role.strip() != other.role.strip():
            issues.append(
                GateIssue(
                    code="PAIRED_MISMATCH",
                    severity="warning",
                    node_id=node_id,
                    message=(
                        f"配对简历经历「{org or exp.id}」角色/岗位不一致："
                        f"当前={exp.role or '(空)'}，配对={other.role or '(空)'}"
                    ),
                )
            )

    other_projs = paired_resume.content.projects
    matched_proj_indices: set[int] = set()
    for proj in resume.content.projects:
        name = proj.name.strip()
        my_claims = _project_claim_ids(proj)

        match_idx = None
        if name:
            for idx, other in enumerate(other_projs):
                if idx in matched_proj_indices:
                    continue
                if other.name.strip() == name:
                    match_idx = idx
                    break
        if match_idx is None and my_claims:
            for idx, other in enumerate(other_projs):
                if idx in matched_proj_indices:
                    continue
                if my_claims & _project_claim_ids(other):
                    match_idx = idx
                    break

        if match_idx is None:
            continue
        matched_proj_indices.add(match_idx)
        other = other_projs[match_idx]
        if proj.dates.strip() != other.dates.strip():
            issues.append(
                GateIssue(
                    code="PAIRED_MISMATCH",
                    severity="warning",
                    node_id=f"projects.{proj.id}",
                    message=(
                        f"配对简历项目「{name or proj.id}」时间不一致："
                        f"当前={proj.dates or '(空)'}，配对={other.dates or '(空)'}"
                    ),
                )
            )


def evaluate_resume_gates(
    resume: ResumeRecord,
    claims_by_id: dict[str, ClaimRecord],
    paired_resume: Optional[ResumeRecord] = None,
    strict_evidence: bool = False,
) -> GateReport:
    """Evaluate all deterministic evidence, link, placeholder, and pairing gates."""
    issues: list[GateIssue] = []
    content = resume.content
    profile = content.profile

    # Profile fields
    for field_name in (
        "name",
        "target_role",
        "city",
        "birth_date",
        "political_status",
        "language",
        "phone",
        "email",
        "wechat_or_portfolio",
    ):
        _check_text_field(
            f"profile.{field_name}", getattr(profile, field_name), issues
        )
    for idx, headline in enumerate(profile.headline_items):
        _check_text_field(f"profile.headline_items.{idx}", headline, issues)

    # Education
    for edu in content.education:
        base = f"education.{edu.id}"
        for field_name in ("school", "major_degree", "dates"):
            _check_text_field(f"{base}.{field_name}", getattr(edu, field_name), issues)
        for b in edu.bullets:
            b_node = f"{base}.bullets.{b.id}"
            combined = f"{b.label}{b.text}"
            _check_text_field(b_node, combined, issues, claim_id=b.claim_id)
            _check_claim_binding(
                b_node,
                b.claim_id,
                combined,
                claims_by_id,
                issues,
                check_unbound=False,
                strict_evidence=strict_evidence,
            )

    # Experience (including nested sub_projects)
    for exp in content.experience:
        base = f"experience.{exp.id}"
        for field_name in ("organization", "role", "dates"):
            _check_text_field(f"{base}.{field_name}", getattr(exp, field_name), issues)
        for b in exp.bullets:
            b_node = f"{base}.bullets.{b.id}"
            combined = f"{b.label}{b.text}"
            _check_text_field(b_node, combined, issues, claim_id=b.claim_id)
            _check_claim_binding(
                b_node,
                b.claim_id,
                combined,
                claims_by_id,
                issues,
                check_unbound=True,
                strict_evidence=strict_evidence,
            )
        for sp in exp.sub_projects:
            sp_base = f"{base}.sub_projects.{sp.id}"
            for field_name in ("name", "subtitle"):
                _check_text_field(
                    f"{sp_base}.{field_name}", getattr(sp, field_name), issues
                )
            if sp.url:
                _check_text_field(f"{sp_base}.url", sp.url, issues)
            for b in sp.bullets:
                b_node = f"{sp_base}.bullets.{b.id}"
                combined = f"{b.label}{b.text}"
                _check_text_field(b_node, combined, issues, claim_id=b.claim_id)
                _check_claim_binding(
                    b_node,
                    b.claim_id,
                    combined,
                    claims_by_id,
                    issues,
                    check_unbound=True,
                    strict_evidence=strict_evidence,
                )

    # Projects
    for proj in content.projects:
        base = f"projects.{proj.id}"
        for field_name in ("organization", "name", "subtitle", "dates"):
            _check_text_field(f"{base}.{field_name}", getattr(proj, field_name), issues)
        if proj.url:
            _check_text_field(f"{base}.url", proj.url, issues)
        for b in proj.bullets:
            b_node = f"{base}.bullets.{b.id}"
            combined = f"{b.label}{b.text}"
            _check_text_field(b_node, combined, issues, claim_id=b.claim_id)
            _check_claim_binding(
                b_node,
                b.claim_id,
                combined,
                claims_by_id,
                issues,
                check_unbound=True,
                strict_evidence=strict_evidence,
            )

    # Skills / School / Self Evaluation
    for section_name, items in (
        ("skills", content.skills),
        ("school", content.school),
        ("self_evaluation", content.self_evaluation),
    ):
        for item in items:
            node_id = f"{section_name}.{item.id}"
            combined = f"{item.label}{item.text}"
            _check_text_field(node_id, combined, issues, claim_id=item.claim_id)
            _check_claim_binding(
                node_id,
                item.claim_id,
                combined,
                claims_by_id,
                issues,
                check_unbound=False,
                strict_evidence=strict_evidence,
            )

    if paired_resume is not None:
        _check_paired_consistency(resume, paired_resume, issues)

    blocker_count = sum(1 for i in issues if i.severity == "blocker")
    warning_count = sum(1 for i in issues if i.severity == "warning")
    return GateReport(
        can_export_final=blocker_count == 0,
        blocker_count=blocker_count,
        warning_count=warning_count,
        issues=issues,
    )
