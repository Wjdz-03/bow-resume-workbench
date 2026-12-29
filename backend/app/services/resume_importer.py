from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import date, datetime, timezone
from difflib import SequenceMatcher
import json
import re
from typing import Any, Optional
from uuid import uuid4

from app.api.deps import serialize_content_and_hash
from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.resumes import ResumeRepository
from app.db.repositories.snapshots import SnapshotRepository
from app.schemas.claims import ClaimRecord, ClaimSource
from app.schemas.common import ResponsibilityLevel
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
)
from app.schemas.resume_import import (
    ImportedClaimDraft,
    ResumeImportCommitRequest,
    ResumeImportCommitResponse,
    ResumeImportPreview,
)
from app.services.env_store import LlmRuntimeConfig
from app.services.gate_validator import RESPONSIBILITY_LEVELS, _extract_metrics
from app.services.llm_client import LlmClientError, chat_completion
from app.services.resume_text_extractor import ExtractedResumeText
from app.services.template_registry import get_template_meta

_MAX_REPAIR_RETRIES = 1
_DUPLICATE_THRESHOLD = 0.72
_VALID_CATEGORIES = ("实习", "工作", "项目", "技能", "竞赛与荣誉", "教育")
_FENCED_JSON_RE = re.compile(r"```(?:json)?\s*(\{[\s\S]*?\})\s*```", re.IGNORECASE)
_MOBILE_RE = re.compile(r"(?<!\d)1[3-9]\d[-\s]?\d{4}[-\s]?\d{4}(?!\d)")
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_NORM_STRIP_RE = re.compile(r"[\s`*_~，。、；：！？（）()【】\[\]\"'“”‘’\-—/|·•]+")


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def redact_raw_resume_text(text: str) -> tuple[str, list[tuple[str, str]]]:
    """Deterministically mask phone numbers and email addresses before sending to LLM."""
    if not text:
        return "", []

    pairs: list[tuple[str, str]] = []
    seen_values: dict[str, str] = {}
    phone_idx = 0
    email_idx = 0

    def _replace_email(match: re.Match[str]) -> str:
        nonlocal email_idx
        val = match.group(0)
        if val not in seen_values:
            email_idx += 1
            placeholder = f"[邮箱_{email_idx}]"
            seen_values[val] = placeholder
            pairs.append((val, placeholder))
        return seen_values[val]

    def _replace_phone(match: re.Match[str]) -> str:
        nonlocal phone_idx
        val = match.group(0)
        if val not in seen_values:
            phone_idx += 1
            placeholder = f"[手机号_{phone_idx}]"
            seen_values[val] = placeholder
            pairs.append((val, placeholder))
        return seen_values[val]

    # Mask emails first so digit-heavy email prefixes don't collide with phone regex
    redacted = _EMAIL_RE.sub(_replace_email, text)
    redacted = _MOBILE_RE.sub(_replace_phone, redacted)
    return redacted, pairs


def restore_redacted_text(text: str, pairs: list[tuple[str, str]]) -> str:
    """Restore reversible PII placeholders back into extracted text."""
    if not text or not pairs:
        return text
    restored = text
    for original, placeholder in pairs:
        restored = restored.replace(placeholder, original)
    return restored


def _restore_obj(value: Any, pairs: list[tuple[str, str]]) -> Any:
    if not pairs:
        return value
    if isinstance(value, str):
        return restore_redacted_text(value, pairs)
    if isinstance(value, list):
        return [_restore_obj(item, pairs) for item in value]
    if isinstance(value, dict):
        return {k: _restore_obj(v, pairs) for k, v in value.items()}
    return value


def _extract_json_object(raw: str) -> dict[str, Any]:
    cleaned = (raw or "").strip()
    if not cleaned:
        raise ValueError("模型返回为空")
    candidates: list[str] = [cleaned]
    fenced = _FENCED_JSON_RE.search(cleaned)
    if fenced:
        candidates.insert(0, fenced.group(1).strip())
    first = cleaned.find("{")
    last = cleaned.rfind("}")
    if first != -1 and last > first:
        candidates.append(cleaned[first : last + 1])

    for cand in candidates:
        try:
            parsed = json.loads(cand)
            if isinstance(parsed, dict):
                return parsed
        except ValueError:
            continue
    raise ValueError("模型输出无法解析为合法 JSON 对象")


def _as_str(val: Any) -> str:
    if val is None:
        return ""
    return str(val).strip()


def _as_str_list(val: Any) -> list[str]:
    if not isinstance(val, list):
        return []
    out: list[str] = []
    for item in val:
        s = _as_str(item)
        if s and s not in out:
            out.append(s)
    return out


def _clamp_responsibility(raw: Any) -> ResponsibilityLevel:
    text = _as_str(raw)
    if text in RESPONSIBILITY_LEVELS:
        return text  # type: ignore[return-value]
    return "负责模块"


def _clamp_category(raw: Any) -> str:
    text = _as_str(raw)
    if text in _VALID_CATEGORIES:
        return text
    if "实习" in text:
        return "实习"
    if "工作" in text or "全职" in text:
        return "工作"
    if "教育" in text or "学历" in text or "学术" in text:
        return "教育"
    if "技能" in text or "技术" in text:
        return "技能"
    if any(k in text for k in ("竞赛", "奖", "荣誉", "证书", "校园")):
        return "竞赛与荣誉"
    return "项目"


def _normalize_for_sim(text: str) -> str:
    return _NORM_STRIP_RE.sub("", (text or "").lower())


def _find_best_duplicate(
    claim: ImportedClaimDraft, existing_claims: list[ClaimRecord]
) -> tuple[Optional[ClaimRecord], float]:
    best_claim: Optional[ClaimRecord] = None
    best_sim = 0.0
    norm_fact = _normalize_for_sim(claim.source_fact)
    norm_wording = _normalize_for_sim(claim.candidate_wording)

    for existing in existing_claims:
        # Never auto-match rejected claims for duplicate reuse
        if existing.verification_status == "不采用":
            continue
        ex_fact = _normalize_for_sim(existing.source_fact)
        ex_wording = _normalize_for_sim(existing.candidate_wording)
        sims: list[float] = []
        if norm_fact and ex_fact:
            sims.append(SequenceMatcher(None, norm_fact, ex_fact).ratio())
        if norm_wording and ex_wording:
            sims.append(SequenceMatcher(None, norm_wording, ex_wording).ratio())
        if norm_wording and ex_fact:
            sims.append(SequenceMatcher(None, norm_wording, ex_fact).ratio())
        score = max(sims) if sims else 0.0
        if score > best_sim:
            best_sim = score
            best_claim = existing

    if best_sim >= _DUPLICATE_THRESHOLD and best_claim is not None:
        return best_claim, round(best_sim, 2)
    return None, 0.0


def _sanitize_bullets(
    raw_bullets: Any, prefix: str, valid_temp_ids: set[str]
) -> list[BulletItem]:
    if not isinstance(raw_bullets, list):
        return []
    out: list[BulletItem] = []
    for idx, item in enumerate(raw_bullets, start=1):
        if isinstance(item, str):
            text = _as_str(item)
            if not text:
                continue
            out.append(BulletItem(id=f"{prefix}-b{idx}", text=text))
            continue
        if not isinstance(item, dict):
            continue
        text = _as_str(item.get("text"))
        label = _as_str(item.get("label"))
        if not text and not label:
            continue
        cid = _as_str(item.get("claim_id")) or None
        if cid not in valid_temp_ids:
            cid = None
        level_raw = item.get("level", 0)
        level = level_raw if isinstance(level_raw, int) and 0 <= level_raw <= 2 else 0
        out.append(
            BulletItem(
                id=f"{prefix}-b{idx}",
                label=label,
                text=text,
                level=level,
                claim_id=cid,
            )
        )
    return out


def _sanitize_profile(raw_profile: Any) -> ProfileInfo:
    if not isinstance(raw_profile, dict):
        return ProfileInfo()
    return ProfileInfo(
        name=_as_str(raw_profile.get("name")),
        target_role=_as_str(raw_profile.get("target_role")),
        headline_items=_as_str_list(raw_profile.get("headline_items")),
        city=_as_str(raw_profile.get("city")),
        birth_date=_as_str(raw_profile.get("birth_date")),
        political_status=_as_str(raw_profile.get("political_status")),
        language=_as_str(raw_profile.get("language")),
        phone=_as_str(raw_profile.get("phone")),
        email=_as_str(raw_profile.get("email")),
        wechat_or_portfolio=_as_str(raw_profile.get("wechat_or_portfolio")),
    )


def _as_list(val: Any) -> list[Any]:
    return val if isinstance(val, list) else []


def _sanitize_resume_draft(
    raw_draft: Any, profile: ProfileInfo, valid_temp_ids: set[str]
) -> CanonicalResumeContent:
    draft_dict = raw_draft if isinstance(raw_draft, dict) else {}

    education: list[EducationItem] = []
    for idx, item in enumerate(_as_list(draft_dict.get("education")), start=1):
        if not isinstance(item, dict):
            continue
        school = _as_str(item.get("school"))
        major_degree = _as_str(item.get("major_degree"))
        dates = _as_str(item.get("dates"))
        bullets = _sanitize_bullets(item.get("bullets"), f"edu-{idx}", valid_temp_ids)
        if school or major_degree or bullets:
            education.append(
                EducationItem(
                    id=f"edu-{idx}",
                    school=school,
                    major_degree=major_degree,
                    dates=dates,
                    bullets=bullets,
                )
            )

    experience: list[ExperienceItem] = []
    for idx, item in enumerate(_as_list(draft_dict.get("experience")), start=1):
        if not isinstance(item, dict):
            continue
        org = _as_str(item.get("organization"))
        role = _as_str(item.get("role"))
        dates = _as_str(item.get("dates"))
        bullets = _sanitize_bullets(item.get("bullets"), f"exp-{idx}", valid_temp_ids)
        sub_projects: list[SubProjectItem] = []
        for s_idx, sub in enumerate(_as_list(item.get("sub_projects")), start=1):
            if not isinstance(sub, dict):
                continue
            s_name = _as_str(sub.get("name"))
            s_bullets = _sanitize_bullets(
                sub.get("bullets"), f"exp-{idx}-sub{s_idx}", valid_temp_ids
            )
            if s_name or s_bullets:
                sub_projects.append(
                    SubProjectItem(
                        id=f"exp-{idx}-sub{s_idx}",
                        name=s_name,
                        subtitle=_as_str(sub.get("subtitle")),
                        url=_as_str(sub.get("url")),
                        bullets=s_bullets,
                    )
                )
        if org or role or bullets or sub_projects:
            experience.append(
                ExperienceItem(
                    id=f"exp-{idx}",
                    organization=org,
                    role=role,
                    dates=dates,
                    bullets=bullets,
                    sub_projects=sub_projects,
                )
            )

    projects: list[ProjectItem] = []
    for idx, item in enumerate(_as_list(draft_dict.get("projects")), start=1):
        if not isinstance(item, dict):
            continue
        name = _as_str(item.get("name"))
        org = _as_str(item.get("organization"))
        bullets = _sanitize_bullets(item.get("bullets"), f"proj-{idx}", valid_temp_ids)
        if name or org or bullets:
            projects.append(
                ProjectItem(
                    id=f"proj-{idx}",
                    organization=org,
                    name=name,
                    subtitle=_as_str(item.get("subtitle")),
                    dates=_as_str(item.get("dates")),
                    url=_as_str(item.get("url")),
                    bullets=bullets,
                )
            )

    def _sanitize_flat_items(
        raw_items: Any, prefix: str, cls: type[SkillItem] | type[SchoolItem] | type[SelfEvaluationItem]
    ) -> list[Any]:
        if not isinstance(raw_items, list):
            return []
        out: list[Any] = []
        for idx, item in enumerate(raw_items, start=1):
            if isinstance(item, str):
                text = _as_str(item)
                if text:
                    out.append(cls(id=f"{prefix}-{idx}", text=text))
                continue
            if not isinstance(item, dict):
                continue
            label = _as_str(item.get("label"))
            text = _as_str(item.get("text"))
            if not label and not text:
                continue
            cid = _as_str(item.get("claim_id")) or None
            if cid not in valid_temp_ids:
                cid = None
            out.append(cls(id=f"{prefix}-{idx}", label=label, text=text, claim_id=cid))
        return out

    skills = _sanitize_flat_items(draft_dict.get("skills"), "skill", SkillItem)
    school = _sanitize_flat_items(draft_dict.get("school"), "school", SchoolItem)
    self_eval = _sanitize_flat_items(
        draft_dict.get("self_evaluation"), "self", SelfEvaluationItem
    )

    content = CanonicalResumeContent(
        profile=profile,
        education=education,
        experience=experience,
        projects=projects,
        skills=skills,
        school=school,
        self_evaluation=self_eval,
    )
    if self_eval and "self_evaluation" in content.template.hidden_sections:
        content.template.hidden_sections = [
            s for s in content.template.hidden_sections if s != "self_evaluation"
        ]
    return content


def _sanitize_parsed_payload(
    raw_payload: dict[str, Any],
    *,
    extracted: ExtractedResumeText,
    existing_claims: list[ClaimRecord],
    pii_pairs: list[tuple[str, str]],
) -> tuple[
    str,
    str,
    ProfileInfo,
    list[ImportedClaimDraft],
    CanonicalResumeContent,
    list[str],
]:
    restored = _restore_obj(raw_payload, pii_pairs)
    source_metrics = set(_extract_metrics(extracted.text))

    profile_raw = restored.get("profile")
    if not isinstance(profile_raw, dict) and isinstance(restored.get("resume_draft"), dict):
        profile_raw = restored["resume_draft"].get("profile")
    profile = _sanitize_profile(profile_raw)

    suggested_target_role = _as_str(restored.get("suggested_target_role")) or profile.target_role
    if not profile.target_role and suggested_target_role:
        profile.target_role = suggested_target_role

    suggested_title = _as_str(restored.get("suggested_title"))
    if not suggested_title:
        parts = [p for p in (profile.name, suggested_target_role) if p]
        suggested_title = " · ".join(parts) if parts else f"导入简历（{extracted.source_label}）"

    raw_claims = restored.get("claims")
    claims_list: list[ImportedClaimDraft] = []
    valid_temp_ids: set[str] = set()
    all_drifted: list[str] = []

    if isinstance(raw_claims, list):
        for idx, item in enumerate(raw_claims, start=1):
            if not isinstance(item, dict):
                continue
            source_fact = _as_str(item.get("source_fact"))
            candidate_wording = _as_str(item.get("candidate_wording")) or source_fact
            if not source_fact and not candidate_wording:
                continue
            if not source_fact:
                source_fact = candidate_wording

            raw_temp_id = _as_str(item.get("temp_id")) or f"imp-{idx}"
            temp_id = raw_temp_id
            suffix = 2
            while temp_id in valid_temp_ids:
                temp_id = f"{raw_temp_id}-{suffix}"
                suffix += 1
            valid_temp_ids.add(temp_id)

            claim_metrics = _extract_metrics(f"{source_fact} {candidate_wording}")
            drifted = [m for m in claim_metrics if m not in source_metrics]
            risk_notes = _as_str_list(item.get("risk_notes"))
            if drifted:
                drift_msg = (
                    f"检测到简历原文未出现的数字/指标（{', '.join(drifted)}），请核对后再确认。"
                )
                if drift_msg not in risk_notes:
                    risk_notes.append(drift_msg)
                for m in drifted:
                    if m not in all_drifted:
                        all_drifted.append(m)

            draft = ImportedClaimDraft(
                temp_id=temp_id,
                selected=True,
                category=_clamp_category(item.get("category")),
                tags=_as_str_list(item.get("tags")),
                source_fact=source_fact,
                candidate_wording=candidate_wording,
                responsibility_level=_clamp_responsibility(
                    item.get("responsibility_level")
                ),
                # Always force 待确认 on initial import regardless of LLM output
                verification_status="待确认",
                allowed_uses=["简历", "面试"],
                boundary=_as_str(item.get("boundary")),
                risk_notes=risk_notes,
                drifted_metrics=drifted,
            )

            dup_claim, dup_sim = _find_best_duplicate(draft, existing_claims)
            if dup_claim is not None:
                draft.duplicate_of_claim_id = dup_claim.id
                draft.duplicate_of_status = dup_claim.verification_status
                draft.duplicate_similarity = dup_sim
                # Only auto-skip active claims; expired matches default to create
                draft.duplicate_action = (
                    "skip"
                    if dup_claim.verification_status in ("已确认", "待确认")
                    else "create"
                )

            claims_list.append(draft)

    resume_draft = _sanitize_resume_draft(
        restored.get("resume_draft"), profile, valid_temp_ids
    )

    warnings: list[str] = []
    if extracted.truncated:
        warnings.append(
            f"原简历超过长度上限，已截取前 {extracted.char_count} 字进行解析，请在预览中核对是否遗漏末尾内容。"
        )
    if all_drifted:
        warnings.append(
            f"确定性数字核验发现原文未出现的指标（{', '.join(all_drifted)}），已标红警示，请核对修改后再入库。"
        )
    dup_count = sum(1 for c in claims_list if c.duplicate_of_claim_id)
    if dup_count > 0:
        warnings.append(
            f"检测到 {dup_count} 条与现有事实账本高度相似的经历，已默认设为「跳过并复用现有 Claim」，可在下方逐条调整。"
        )
    if not claims_list:
        warnings.append("未能从简历中拆出独立经历 Claim，请检查原文是否完整或手工补充。")

    return (
        suggested_title,
        suggested_target_role,
        profile,
        claims_list,
        resume_draft,
        warnings,
    )


def _build_import_messages(
    resume_text: str,
    *,
    repair_feedback: Optional[str] = None,
) -> list[dict[str, str]]:
    system_prompt = (
        "你是 Resume_Workbench 的简历结构化拆解引擎。你的任务是将用户既有简历原文拆解为："
        "（1）可沉淀进事实账本的原子经历主张 claims；（2）与这些主张通过 claim_id 关联的标准化简历草稿 resume_draft。\n"
        "必须严格遵守以下硬规则：\n"
        "1. 绝对忠于原文，严禁编造或推断原文中不存在的任何数字、百分比、耗时、QPS、奖项、学校或职级。\n"
        "2. 保留输入中的隐私占位符（如 [手机号_1]、[邮箱_1]），不要擅自改写占位符格式。\n"
        "3. 每条 claim 分配唯一 temp_id（如 imp-1、imp-2...）；category 从「实习 / 工作 / 项目 / 技能 / 竞赛与荣誉 / 教育」中选择；"
        "responsibility_level 严格从「参与 / 负责模块 / 主导方案或交付 / 项目负责人」中选择（看不出主导时默认「负责模块」）；"
        "verification_status 固定填「待确认」。\n"
        "4. resume_draft 的 experience/projects/education 的 bullets 以及 skills/school/self_evaluation 中，每条对应经历的条目请把 claim_id 填为对应 claim 的 temp_id（没有对应 claim 时填 null）。\n"
        "5. 仅输出合法 JSON 对象，不要包含额外说明或 Markdown 以外的文字，Schema 如下：\n"
        '{"suggested_title":"姓名 · 目标岗位","suggested_target_role":"...","profile":{"name":"","target_role":"","headline_items":[],"city":"","birth_date":"","political_status":"","language":"","phone":"","email":"","wechat_or_portfolio":""},'
        '"claims":[{"temp_id":"imp-1","category":"项目","tags":["Python"],"source_fact":"忠实原文事实","candidate_wording":"精炼简历表述","responsibility_level":"负责模块","verification_status":"待确认","boundary":"个人负责范围","risk_notes":[]}],'
        '"resume_draft":{"education":[{"school":"","major_degree":"","dates":"","bullets":[{"label":"","text":"","claim_id":null}]}],'
        '"experience":[{"organization":"","role":"","dates":"","bullets":[{"label":"","text":"","claim_id":"imp-1"}],"sub_projects":[{"name":"","subtitle":"","url":"","bullets":[]}]}],'
        '"projects":[{"organization":"","name":"","subtitle":"","dates":"","url":"","bullets":[{"label":"","text":"","claim_id":"imp-1"}]}],'
        '"skills":[{"label":"","text":"","claim_id":null}],"school":[{"label":"","text":"","claim_id":null}],"self_evaluation":[{"label":"","text":"","claim_id":null}]}}'
    )

    user_content = f"以下是待拆解的简历原文：\n\n{resume_text}"
    if repair_feedback:
        user_content += (
            f"\n\n【重要纠偏要求】上一次输出触发了确定性校验问题：{repair_feedback}\n"
            "请严格删除或修正所有原文未出现的数字/指标，仅输出修复后的合法 JSON。"
        )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_content},
    ]


async def stream_resume_import_parse(
    *,
    llm_config: LlmRuntimeConfig,
    extracted: ExtractedResumeText,
    existing_claims: list[ClaimRecord],
) -> AsyncIterator[str]:
    """Stream SSE progress events and emit deterministic-audited ResumeImportPreview."""
    if not llm_config.base_url.strip() or not llm_config.model.strip():
        yield _sse(
            "error",
            {
                "code": "LLM_NOT_CONFIGURED",
                "message": "请先前往「设置」页配置大模型 API（Base URL 与模型）后再使用 AI 简历导入。",
            },
        )
        return

    yield _sse(
        "stage",
        {
            "stage": "extract",
            "message": f"已完成原文提取（{extracted.source_label}，共 {extracted.char_count} 字）。",
        },
    )

    pii_pairs: list[tuple[str, str]] = []
    prompt_text = extracted.text
    redacted_applied = False
    if llm_config.redact_pii:
        prompt_text, pii_pairs = redact_raw_resume_text(extracted.text)
        redacted_applied = len(pii_pairs) > 0
        yield _sse(
            "stage",
            {
                "stage": "redact",
                "message": (
                    f"已对 {len(pii_pairs)} 处手机号/邮箱完成本地可逆脱敏，返回后自动还原。"
                    if redacted_applied
                    else "已执行本地隐私扫描（未检测到需脱敏的手机号或邮箱）。"
                ),
            },
        )
    else:
        yield _sse(
            "stage",
            {
                "stage": "redact",
                "message": "当前已关闭脱敏开关，将直接发送简历文本至你配置的模型接口。",
            },
        )

    yield _sse(
        "stage",
        {
            "stage": "parse",
            "message": f"正在调用 {llm_config.model} 拆解经历卡片与简历结构...",
        },
    )

    retries_used = 0
    repair_feedback: Optional[str] = None
    last_parsed: Optional[dict[str, Any]] = None
    last_sanitized: Optional[tuple[Any, ...]] = None

    for attempt in range(_MAX_REPAIR_RETRIES + 1):
        messages = _build_import_messages(prompt_text, repair_feedback=repair_feedback)
        try:
            raw_reply = await chat_completion(
                llm_config,
                messages,
                temperature=0.15,
                max_tokens=6000,
            )
        except LlmClientError as exc:
            if last_sanitized is not None:
                last_sanitized[5].append(
                    f"自动纠偏重试调用失败（{exc.message}），已保留首轮拆解预览，请人工核对标红项。"
                )
                break
            yield _sse(
                "error",
                {"code": "LLM_CALL_FAILED", "message": exc.message},
            )
            return

        yield _sse("delta", {"text": raw_reply[:240]})

        try:
            parsed = _extract_json_object(raw_reply)
        except ValueError as exc:
            if attempt < _MAX_REPAIR_RETRIES:
                retries_used += 1
                repair_feedback = f"上次响应不是合法 JSON（{exc}）"
                yield _sse(
                    "stage",
                    {
                        "stage": "audit",
                        "message": "模型返回格式异常，正在自动重试一次以修正结构...",
                    },
                )
                continue
            if last_sanitized is not None:
                last_sanitized[5].append(
                    "纠偏重试返回的 JSON 不完整，已保留首轮拆解预览，请人工核对标红的数字指标。"
                )
                break
            yield _sse(
                "error",
                {
                    "code": "INVALID_LLM_JSON",
                    "message": "模型未能返回可解析的 JSON 结构，请更换更稳定的模型或稍后重试。",
                },
            )
            return

        last_parsed = parsed
        sanitized = _sanitize_parsed_payload(
            parsed,
            extracted=extracted,
            existing_claims=existing_claims,
            pii_pairs=pii_pairs,
        )
        last_sanitized = sanitized
        claims_out: list[ImportedClaimDraft] = sanitized[3]
        drifted_all = [m for c in claims_out for m in c.drifted_metrics]

        if drifted_all and attempt < _MAX_REPAIR_RETRIES:
            retries_used += 1
            unique_drift = ", ".join(dict.fromkeys(drifted_all))
            repair_feedback = f"包含简历原文未出现的数字/指标：{unique_drift}"
            yield _sse(
                "stage",
                {
                    "stage": "audit",
                    "message": f"检测到潜在数字漂移（{unique_drift}），正在触发大模型纠偏复核...",
                },
            )
            continue
        break

    assert last_parsed is not None and last_sanitized is not None
    (
        suggested_title,
        suggested_target_role,
        profile,
        claims_list,
        resume_draft,
        warnings,
    ) = last_sanitized

    yield _sse(
        "stage",
        {
            "stage": "audit",
            "message": f"校验完成：共拆出 {len(claims_list)} 条经历主张，正在生成可审校预览。",
        },
    )

    preview = ResumeImportPreview(
        source_format=extracted.source_format,
        source_label=extracted.source_label,
        char_count=extracted.char_count,
        page_count=extracted.page_count,
        truncated=extracted.truncated,
        model=llm_config.model,
        redacted_pii=redacted_applied,
        retries_used=retries_used,
        warnings=warnings,
        suggested_title=suggested_title,
        suggested_target_role=suggested_target_role,
        profile=profile,
        claims=claims_list,
        resume_draft=resume_draft,
    )
    yield _sse("final", preview.model_dump(mode="json"))


def _rewrite_resume_claim_ids(
    draft: CanonicalResumeContent, temp_to_real: dict[str, str]
) -> tuple[CanonicalResumeContent, int]:
    """Rewrite preview temp claim IDs to persisted Claim IDs and count bound nodes."""
    bound_count = 0

    def _map_id(cid: Optional[str]) -> Optional[str]:
        nonlocal bound_count
        if not cid:
            return None
        mapped = temp_to_real.get(cid)
        if mapped:
            bound_count += 1
            return mapped
        return None

    def _rewrite_bullets(bullets: list[BulletItem]) -> list[BulletItem]:
        return [b.model_copy(update={"claim_id": _map_id(b.claim_id)}) for b in bullets]

    education = [
        e.model_copy(update={"bullets": _rewrite_bullets(e.bullets)})
        for e in draft.education
    ]
    experience = [
        e.model_copy(
            update={
                "bullets": _rewrite_bullets(e.bullets),
                "sub_projects": [
                    sp.model_copy(update={"bullets": _rewrite_bullets(sp.bullets)})
                    for sp in e.sub_projects
                ],
            }
        )
        for e in draft.experience
    ]
    projects = [
        p.model_copy(update={"bullets": _rewrite_bullets(p.bullets)})
        for p in draft.projects
    ]
    skills = [s.model_copy(update={"claim_id": _map_id(s.claim_id)}) for s in draft.skills]
    school = [s.model_copy(update={"claim_id": _map_id(s.claim_id)}) for s in draft.school]
    self_eval = [
        s.model_copy(update={"claim_id": _map_id(s.claim_id)})
        for s in draft.self_evaluation
    ]

    updated = draft.model_copy(
        update={
            "education": education,
            "experience": experience,
            "projects": projects,
            "skills": skills,
            "school": school,
            "self_evaluation": self_eval,
        }
    )
    return updated, bound_count


def commit_resume_import(
    *, db: DatabaseManager, req: ResumeImportCommitRequest
) -> ResumeImportCommitResponse:
    """Persist reviewed claims and optionally create a claim-bound master resume + snapshot."""
    claim_repo = ClaimRepository(db)
    resume_repo = ResumeRepository(db)
    snapshot_repo = SnapshotRepository(db)

    temp_to_real: dict[str, str] = {}
    affected_claims: list[ClaimRecord] = []
    created_count = 0
    updated_count = 0
    skipped_count = 0

    import_source = ClaimSource(
        type="resume_import",
        location=(req.source_label or "简历导入").strip() or "简历导入",
        public=False,
        note="AI 导入既有简历拆解",
    )
    today_iso = date.today().isoformat()
    now_iso = datetime.now(timezone.utc).isoformat()
    created_resume: Optional[ResumeRecord] = None
    bound_nodes_count = 0

    with db.connect() as conn:
        for item in req.claims:
            if not item.selected:
                continue

            existing = (
                claim_repo.get_in_conn(conn, item.duplicate_of_claim_id)
                if item.duplicate_of_claim_id
                else None
            )

            if item.duplicate_action == "skip" and existing is not None:
                temp_to_real[item.temp_id] = existing.id
                skipped_count += 1
                continue

            if item.duplicate_action == "overwrite" and existing is not None:
                merged_sources = list(existing.sources)
                if not any(
                    s.type == import_source.type and s.location == import_source.location
                    for s in merged_sources
                ):
                    merged_sources.append(import_source)
                record = ClaimRecord(
                    id=existing.id,
                    category=_clamp_category(item.category) if item.category.strip() else (existing.category or "项目"),
                    tags=item.tags,
                    source_fact=item.source_fact.strip(),
                    candidate_wording=item.candidate_wording.strip() or item.source_fact.strip(),
                    sources=merged_sources,
                    responsibility_level=item.responsibility_level,
                    verification_status=item.verification_status,
                    allowed_uses=item.allowed_uses or ["简历", "面试"],
                    interview_details=existing.interview_details,
                    boundary=item.boundary.strip(),
                    risk_notes=item.risk_notes,
                    # Clear stale last_verified when status transitions away from 已确认
                    last_verified=(
                        today_iso if item.verification_status == "已确认" else None
                    ),
                )
                saved = claim_repo._upsert_in_conn(conn, record, now_iso)
                temp_to_real[item.temp_id] = saved.id
                affected_claims.append(saved)
                updated_count += 1
                continue

            # Create a brand new claim with collision-free ID
            new_id = f"claim-imp-{uuid4().hex[:8]}"
            record = ClaimRecord(
                id=new_id,
                category=_clamp_category(item.category),
                tags=item.tags,
                source_fact=item.source_fact.strip(),
                candidate_wording=item.candidate_wording.strip() or item.source_fact.strip(),
                sources=[import_source],
                responsibility_level=item.responsibility_level,
                verification_status=item.verification_status,
                allowed_uses=item.allowed_uses or ["简历", "面试"],
                boundary=item.boundary.strip(),
                risk_notes=item.risk_notes,
                last_verified=today_iso if item.verification_status == "已确认" else None,
            )
            saved = claim_repo._upsert_in_conn(conn, record, now_iso)
            temp_to_real[item.temp_id] = saved.id
            affected_claims.append(saved)
            created_count += 1

        if req.mode == "ledger_and_resume":
            base_draft = req.resume_draft or CanonicalResumeContent()
            rewritten_content, bound_nodes_count = _rewrite_resume_claim_ids(
                base_draft, temp_to_real
            )
            try:
                meta = get_template_meta(req.template_id)
            except KeyError:
                meta = get_template_meta("asu-default")

            synced_content = rewritten_content.model_copy(
                update={
                    "template": rewritten_content.template.model_copy(
                        update={"family": meta.family, "template_id": meta.id}
                    )
                }
            )
            if req.target_role.strip():
                synced_content = synced_content.model_copy(
                    update={
                        "profile": synced_content.profile.model_copy(
                            update={"target_role": req.target_role.strip()}
                        )
                    }
                )

            resume_record = ResumeRecord(
                id=f"resume-{uuid4().hex[:10]}",
                title=req.resume_title.strip() or "导入主简历",
                target_role=req.target_role.strip() or synced_content.profile.target_role,
                audience="general",
                template_family=meta.family,
                template_id=meta.id,
                content=synced_content,
            )
            created_resume = resume_repo.create_in_conn(conn, resume_record)
            canonical_json, content_hash = serialize_content_and_hash(
                created_resume.content,
                created_resume.template_id,
                created_resume.audience,
            )
            snapshot_repo.create_in_conn(
                conn,
                resume_id=created_resume.id,
                trigger_type="auto",
                label="AI 导入初始版本",
                content_json=canonical_json,
                content_hash=content_hash,
            )

    return ResumeImportCommitResponse(
        mode=req.mode,
        created_claims_count=created_count,
        updated_claims_count=updated_count,
        skipped_claims_count=skipped_count,
        claims=affected_claims,
        resume=created_resume,
        bound_nodes_count=bound_nodes_count,
    )
