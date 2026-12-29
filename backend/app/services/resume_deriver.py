from __future__ import annotations

from typing import Optional
from uuid import uuid4

from pydantic import BaseModel, Field

from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.resumes import ResumeRepository
from app.schemas.claims import ClaimRecord
from app.schemas.comments import CommentCreateRequest
from app.schemas.matches import DeriveResumeRequest, JobMatchRecord, MatchMatrixItem
from app.schemas.resume import (
    CanonicalResumeContent,
    ExperienceItem,
    ProjectItem,
    ResumeRecord,
)

_IMPORTANCE_WEIGHT = {"核心必备": 3, "重要加分": 2, "一般参考": 1}
_STATUS_WEIGHT = {"已匹配": 3, "表达缺口": 3, "证据不足": 1, "真实缺口": 0, "待确认": 0}


class DeriveResumeResult(BaseModel):
    created_resumes: list[ResumeRecord] = Field(default_factory=list)
    attached_comment_count: int = 0
    reordered_experience: bool = False
    reordered_projects: bool = False
    recommended_claim_ids: list[str] = Field(default_factory=list)


def collect_resume_claim_ids(content: CanonicalResumeContent) -> set[str]:
    """Collect every claim_id currently referenced in a resume's content."""
    ids: set[str] = set()
    for edu in content.education:
        for b in edu.bullets:
            if b.claim_id:
                ids.add(b.claim_id)
    for exp in content.experience:
        for b in exp.bullets:
            if b.claim_id:
                ids.add(b.claim_id)
        for sp in exp.sub_projects:
            for b in sp.bullets:
                if b.claim_id:
                    ids.add(b.claim_id)
    for proj in content.projects:
        for b in proj.bullets:
            if b.claim_id:
                ids.add(b.claim_id)
    for item in (*content.skills, *content.school, *content.self_evaluation):
        if item.claim_id:
            ids.add(item.claim_id)
    return ids


def find_claim_nodes(content: CanonicalResumeContent) -> dict[str, list[tuple[str, str]]]:
    """Map claim_id -> list of (node_id, snippet_text) in resume reading order."""
    mapping: dict[str, list[tuple[str, str]]] = {}

    def add(cid: Optional[str], node_id: str, text: str) -> None:
        if not cid:
            return
        mapping.setdefault(cid, []).append((node_id, text[:120]))

    for proj in content.projects:
        for b in proj.bullets:
            add(b.claim_id, f"projects.{proj.id}.bullets.{b.id}", f"{b.label}{b.text}")
    for exp in content.experience:
        for b in exp.bullets:
            add(b.claim_id, f"experience.{exp.id}.bullets.{b.id}", f"{b.label}{b.text}")
        for sp in exp.sub_projects:
            for b in sp.bullets:
                add(
                    b.claim_id,
                    f"experience.{exp.id}.sub_projects.{sp.id}.bullets.{b.id}",
                    f"{b.label}{b.text}",
                )
    for edu in content.education:
        for b in edu.bullets:
            add(b.claim_id, f"education.{edu.id}.bullets.{b.id}", f"{b.label}{b.text}")
    for sec_name, items in (
        ("skills", content.skills),
        ("school", content.school),
        ("self_evaluation", content.self_evaluation),
    ):
        for item in items:
            add(item.claim_id, f"{sec_name}.{item.id}", f"{item.label}{item.text}")
    return mapping


def _fallback_anchor_node(content: CanonicalResumeContent) -> tuple[str, str]:
    for proj in content.projects:
        if proj.bullets:
            b = proj.bullets[0]
            return f"projects.{proj.id}.bullets.{b.id}", f"{b.label}{b.text}"[:120]
    for exp in content.experience:
        if exp.bullets:
            b = exp.bullets[0]
            return f"experience.{exp.id}.bullets.{b.id}", f"{b.label}{b.text}"[:120]
        for sp in exp.sub_projects:
            if sp.bullets:
                b = sp.bullets[0]
                return (
                    f"experience.{exp.id}.sub_projects.{sp.id}.bullets.{b.id}",
                    f"{b.label}{b.text}"[:120],
                )
    return "profile.headline", " · ".join(content.profile.headline_items)[:120]


def _claim_weights(matrix: list[MatchMatrixItem]) -> dict[str, int]:
    weights: dict[str, int] = {}
    for row in matrix:
        w = _IMPORTANCE_WEIGHT.get(row.importance, 1) * _STATUS_WEIGHT.get(row.status, 0)
        if w <= 0:
            continue
        for cid in row.claim_ids:
            weights[cid] = weights.get(cid, 0) + w
    return weights


def _score_experience(exp: ExperienceItem, weights: dict[str, int]) -> int:
    cids = {b.claim_id for b in exp.bullets if b.claim_id}
    for sp in exp.sub_projects:
        cids.update(b.claim_id for b in sp.bullets if b.claim_id)
    return sum(weights.get(cid, 0) for cid in cids)


def _score_project(proj: ProjectItem, weights: dict[str, int]) -> int:
    cids = {b.claim_id for b in proj.bullets if b.claim_id}
    return sum(weights.get(cid, 0) for cid in cids)


def compute_recommended_claims(
    match: JobMatchRecord,
    content: CanonicalResumeContent,
    claims_by_id: dict[str, ClaimRecord],
) -> list[str]:
    """Return confirmed Claim IDs hit by the JD match that are NOT yet included in the resume."""
    in_resume = collect_resume_claim_ids(content)
    recommended: list[str] = []
    seen: set[str] = set()
    for row in match.matrix:
        if row.status not in ("已匹配", "表达缺口"):
            continue
        for cid in row.claim_ids:
            if cid in in_resume or cid in seen:
                continue
            claim = claims_by_id.get(cid)
            if claim is not None and claim.verification_status == "已确认":
                seen.add(cid)
                recommended.append(cid)
    return recommended


def _build_tailored_content(
    source_content: CanonicalResumeContent,
    match: JobMatchRecord,
) -> tuple[CanonicalResumeContent, bool, bool]:
    cloned = source_content.model_copy(deep=True)
    if match.role.strip():
        cloned.profile.target_role = match.role.strip()

    weights = _claim_weights(match.matrix)
    orig_exp_ids = [e.id for e in cloned.experience]
    orig_proj_ids = [p.id for p in cloned.projects]

    if weights and len(cloned.experience) > 1:
        cloned.experience.sort(
            key=lambda e: _score_experience(e, weights), reverse=True
        )
    if weights and len(cloned.projects) > 1:
        cloned.projects.sort(key=lambda p: _score_project(p, weights), reverse=True)

    reordered_exp = [e.id for e in cloned.experience] != orig_exp_ids
    reordered_proj = [p.id for p in cloned.projects] != orig_proj_ids
    return cloned, reordered_exp, reordered_proj


def _build_gap_comments(
    match: JobMatchRecord,
    content: CanonicalResumeContent,
) -> list[CommentCreateRequest]:
    claim_nodes = find_claim_nodes(content)
    fallback_node_id, fallback_quote = _fallback_anchor_node(content)
    reqs: list[CommentCreateRequest] = []
    seen_keys: set[tuple[str, str]] = set()

    for row in match.matrix:
        if row.status != "表达缺口":
            continue
        target_node: Optional[str] = None
        target_quote = ""
        target_claim_id: Optional[str] = None
        for cid in row.claim_ids:
            hits = claim_nodes.get(cid)
            if hits:
                target_node, target_quote = hits[0]
                target_claim_id = cid
                break
        if target_node is None:
            target_node = fallback_node_id
            target_quote = fallback_quote
            target_claim_id = row.claim_ids[0] if row.claim_ids else None

        dedup_key = (target_node, row.requirement)
        if dedup_key in seen_keys:
            continue
        seen_keys.add(dedup_key)

        advice = row.risk_or_next_step.strip() or "结合已核验事实补充对应岗位关键词与可量化结果。"
        reqs.append(
            CommentCreateRequest(
                node_id=target_node,
                claim_id=target_claim_id,
                quote_text=target_quote,
                author_type="ai_match",
                severity="warning",
                body=f"[JD 表达缺口] {row.requirement} — {advice}",
            )
        )
    return reqs


def derive_resumes_from_match(
    *,
    match: JobMatchRecord,
    req: DeriveResumeRequest,
    resumes_repo: ResumeRepository,
    claims_repo: ClaimRepository,
    comments_repo: CommentRepository,
) -> DeriveResumeResult:
    """Derive 1 (general/hr/tech) or 2 mutually paired (dual) tailored resumes from a JD match."""
    source = resumes_repo.get(req.source_resume_id)
    if source is None:
        raise KeyError(f"Source resume not found: {req.source_resume_id}")

    tailored_content, reordered_exp, reordered_proj = _build_tailored_content(
        source.content, match
    )
    claims_by_id = {c.id: c for c in claims_repo.list_all()}
    recommended_claim_ids = compute_recommended_claims(
        match, tailored_content, claims_by_id
    )

    candidate_name = source.content.profile.name.strip() or "候选人"
    target_label = " ".join(x for x in (match.company.strip(), match.role.strip()) if x)
    base_prefix = (req.title_prefix or "").strip() or (
        f"{candidate_name} · {target_label}" if target_label else f"{source.title}（定制版）"
    )
    effective_role = match.role.strip() or source.target_role

    editions: list[tuple[str, str]]
    if req.edition == "dual":
        editions = [
            ("hr", f"{base_prefix}（HR 初筛版）"),
            ("tech", f"{base_prefix}（技术面版）"),
        ]
    elif req.edition == "hr":
        editions = [("hr", f"{base_prefix}（HR 初筛版）")]
    elif req.edition == "tech":
        editions = [("tech", f"{base_prefix}（技术面版）")]
    else:
        editions = [("general", base_prefix)]

    created: list[ResumeRecord] = []
    for audience, title in editions:
        rec = ResumeRecord(
            id=f"res-{uuid4().hex[:12]}",
            title=title,
            target_role=effective_role,
            audience=audience,  # type: ignore[arg-type]
            paired_resume_id=None,
            match_id=match.id,
            template_family=source.template_family,
            template_id=source.template_id,
            content=tailored_content.model_copy(deep=True),
        )
        created.append(resumes_repo.create(rec))

    # Pair HR <-> Tech mutually when deriving dual editions.
    if len(created) == 2:
        hr_rec, tech_rec = created[0], created[1]
        tech_rec = resumes_repo.update(
            tech_rec.model_copy(update={"paired_resume_id": hr_rec.id})
        )
        hr_rec = resumes_repo.update(
            hr_rec.model_copy(update={"paired_resume_id": tech_rec.id})
        )
        created = [hr_rec, tech_rec]

    attached_comments = 0
    if req.attach_gap_comments:
        gap_comments = _build_gap_comments(match, tailored_content)
        for rec in created:
            for cm_req in gap_comments:
                comments_repo.create(rec.id, cm_req)
                attached_comments += 1

    return DeriveResumeResult(
        created_resumes=created,
        attached_comment_count=attached_comments,
        reordered_experience=reordered_exp,
        reordered_projects=reordered_proj,
        recommended_claim_ids=recommended_claim_ids,
    )
