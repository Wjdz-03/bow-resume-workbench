from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import date
import json
import re
from typing import Any, Optional
from uuid import uuid4

import httpx

from app.db.repositories.matches import JobMatchRepository
from app.schemas.claims import ClaimRecord
from app.schemas.matches import (
    HardRequirementItem,
    JobMatchRecord,
    MatchMatrixItem,
    MatchVerdict,
)
from app.schemas.resume import ResumeRecord
from app.services.ai_polish import PiiRedactor, _extract_json_object, format_sse_event
from app.services.env_store import LlmRuntimeConfig
from app.services.llm_client import LlmClientError, chat_completion

_VALID_VERDICTS: tuple[MatchVerdict, ...] = (
    "建议投递",
    "补充材料后投递",
    "谨慎投递",
    "暂不建议投递",
    "待评估",
)
_VALID_HARD_STATUSES = {"已满足", "未满足", "待确认"}
_VALID_MATRIX_STATUSES = {"已匹配", "表达缺口", "证据不足", "真实缺口", "待确认"}
_VALID_IMPORTANCE = {"核心必备", "重要加分", "一般参考"}
_FAKE_SCORE_RE = re.compile(r"(?:匹配度|综合评分|总分)[：:\s]*\d{1,3}(?:\.\d+)?\s*(?:%|分)?")


def _summarize_resume_context(
    resume: Optional[ResumeRecord],
    redactor: Optional[PiiRedactor],
) -> str:
    if resume is None:
        return "（未指定参考简历，仅基于事实账本全量 Claim 进行核验。）"

    def clean(val: str) -> str:
        return redactor.redact(val) if redactor else val

    lines: list[str] = [
        f"参考简历：{clean(resume.title)}（受众：{resume.audience}，目标岗位：{clean(resume.target_role)}）"
    ]
    p = resume.content.profile
    meta = " · ".join(
        x for x in (p.city, p.language, p.target_role, *p.headline_items) if x
    )
    if meta:
        lines.append(f"基础信息：{clean(meta)}")
    if resume.content.education:
        edu_parts = [
            f"{e.school} {e.major_degree} ({e.dates})" for e in resume.content.education
        ]
        lines.append("教育经历：" + "；".join(clean(x) for x in edu_parts))
    if resume.content.skills:
        skill_parts = [f"{s.label}{s.text}" for s in resume.content.skills]
        lines.append("技能清单：" + " | ".join(clean(x) for x in skill_parts))
    return "\n".join(lines)


def _format_claims_for_prompt(
    claims: list[ClaimRecord],
    redactor: Optional[PiiRedactor],
) -> str:
    if not claims:
        return "（当前事实账本为空，请将无法确认的项记为「待确认」或「真实缺口」，证据写「未提供」。）"

    def clean(val: str) -> str:
        return redactor.redact(val) if redactor else val

    blocks: list[str] = []
    for c in claims:
        tags = " / ".join(c.tags) if c.tags else "无标签"
        blocks.append(
            f"- id={c.id} | 分类={c.category or '未分类'} | 状态={c.verification_status} | 责任={c.responsibility_level} | 标签=[{clean(tags)}]\n"
            f"  源事实：{clean(c.source_fact)}\n"
            f"  候选口径：{clean(c.candidate_wording)}\n"
            f"  责任边界：{clean(c.boundary or '未说明')}"
        )
    return "\n".join(blocks)


def _build_job_match_messages(
    *,
    company: str,
    role: str,
    jd_text: str,
    claims: list[ClaimRecord],
    source_resume: Optional[ResumeRecord],
    redactor: Optional[PiiRedactor],
) -> list[dict[str, str]]:
    def clean(val: str) -> str:
        return redactor.redact(val) if redactor else val

    system_prompt = (
        "你是 Resume_Workbench 的资深求职匹配分析专家（严格遵循 ASu /job-match 事实证据规范）。\n"
        "请对照目标 JD 与候选人的事实账本 Claim 及参考简历，拆解硬性门槛与要求—证据矩阵。\n"
        "必须严格遵守以下硬规则：\n"
        "1. 绝对禁止输出任何伪精确的百分比总分或百分制打分。\n"
        "2. verdict 只能是以下 4 个之一：\"建议投递\"、\"补充材料后投递\"、\"谨慎投递\"、\"暂不建议投递\"。\n"
        "3. hard_requirements 仅放学历、毕业届别、地点、必备年限/证书/实习时长等硬性门槛；status 只能是 \"已满足\"、\"未满足\"、\"待确认\"。\n"
        "4. matrix 合并去重 JD 核心职责与加分项（建议 4~8 条），不要把公司宣传语当作要求；每条字段：\n"
        "   - requirement: 精炼后的 JD 要求\n"
        "   - importance: \"核心必备\" | \"重要加分\" | \"一般参考\"\n"
        "   - status: 严格限定 5 选 1：\"已匹配\" | \"表达缺口\" | \"证据不足\" | \"真实缺口\" | \"待确认\"\n"
        "   - claim_ids: 仅可填写下方事实账本中真实存在的 Claim ID 数组，没有匹配则填 []，绝不可编造 ID\n"
        "   - evidence: 回指具体 Claim 事实或简历教育/技能证据，找不到时必须写 \"未提供\"\n"
        "   - risk_or_next_step: 具体可执行建议（区分调整表达 / 补证据 / 补能力）\n"
        "5. 不可为了迎合 JD 虚构技能或夸大职责边界；相邻技术不可直接判为「已匹配」。\n"
        "6. 仅输出合法 JSON 对象，格式如下：\n"
        '{"verdict":"补充材料后投递","hard_requirements":[{"requirement":"...","status":"已满足","evidence":"...","note":"..."}],'
        '"matrix":[{"requirement":"...","importance":"核心必备","status":"表达缺口","claim_ids":["demo-claim-001"],"evidence":"...","risk_or_next_step":"..."}]}'
    )

    user_prompt = (
        f"目标公司：{clean(company or '未填写')}\n"
        f"目标岗位：{clean(role or '未填写')}\n\n"
        f"【目标 JD 原文】\n{clean(jd_text)}\n\n"
        f"【候选人参考简历概况】\n{_summarize_resume_context(source_resume, redactor)}\n\n"
        f"【候选人事实账本（全部可用 Claim）】\n{_format_claims_for_prompt(claims, redactor)}"
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]


def validate_and_normalize_match_payload(
    raw_data: dict[str, Any],
    *,
    claims_by_id: dict[str, ClaimRecord],
    redactor: Optional[PiiRedactor] = None,
) -> tuple[MatchVerdict, list[HardRequirementItem], list[MatchMatrixItem], list[str]]:
    """Deterministically enforce ASu job-match invariants: real claim_ids, 5 statuses, no fake scores."""
    notes: list[str] = []

    def restore(val: Any) -> str:
        s = str(val or "").strip()
        s = _FAKE_SCORE_RE.sub("", s).strip()
        return redactor.restore(s) if redactor else s

    raw_verdict = restore(raw_data.get("verdict"))
    verdict: MatchVerdict = (
        raw_verdict if raw_verdict in _VALID_VERDICTS else "补充材料后投递"
    )  # type: ignore[assignment]
    if raw_verdict not in _VALID_VERDICTS:
        notes.append(f"模型返回的结论「{raw_verdict or '空'}」不在标准枚举内，已规范为「{verdict}」。")

    hard_items: list[HardRequirementItem] = []
    raw_hard = raw_data.get("hard_requirements")
    if isinstance(raw_hard, list):
        for idx, item in enumerate(raw_hard):
            if not isinstance(item, dict):
                continue
            req_text = restore(item.get("requirement"))
            if not req_text:
                continue
            raw_status = restore(item.get("status"))
            status = raw_status if raw_status in _VALID_HARD_STATUSES else "待确认"
            evidence = restore(item.get("evidence")) or "未提供"
            note = restore(item.get("note"))
            hard_items.append(
                HardRequirementItem(
                    id=f"hr-{idx + 1}",
                    requirement=req_text,
                    status=status,  # type: ignore[arg-type]
                    evidence=evidence,
                    note=note,
                )
            )

    matrix_items: list[MatchMatrixItem] = []
    raw_matrix = raw_data.get("matrix")
    dropped_claim_ids: list[str] = []
    downgraded_rows = 0

    if isinstance(raw_matrix, list):
        for idx, item in enumerate(raw_matrix):
            if not isinstance(item, dict):
                continue
            req_text = restore(item.get("requirement"))
            if not req_text:
                continue
            raw_imp = restore(item.get("importance"))
            importance = raw_imp if raw_imp in _VALID_IMPORTANCE else "核心必备"
            raw_status = restore(item.get("status"))
            status = raw_status if raw_status in _VALID_MATRIX_STATUSES else "待确认"

            valid_cids: list[str] = []
            raw_cids = item.get("claim_ids")
            if isinstance(raw_cids, list):
                for cid in raw_cids:
                    cid_str = str(cid or "").strip()
                    if not cid_str:
                        continue
                    if cid_str in claims_by_id:
                        if cid_str not in valid_cids:
                            valid_cids.append(cid_str)
                    else:
                        dropped_claim_ids.append(cid_str)

            evidence = restore(item.get("evidence")) or "未提供"
            next_step = restore(item.get("risk_or_next_step"))

            # Deterministic evidence discipline: if a row claims "已匹配" using ONLY unconfirmed claims, downgrade.
            if status == "已匹配" and valid_cids:
                has_confirmed = any(
                    claims_by_id[cid].verification_status == "已确认"
                    for cid in valid_cids
                )
                if not has_confirmed:
                    status = "证据不足"
                    downgraded_rows += 1
                    suffix = "（关联 Claim 尚未确认，已自动降级为证据不足）"
                    if suffix not in next_step:
                        next_step = f"{next_step}{suffix}".strip()

            matrix_items.append(
                MatchMatrixItem(
                    id=f"mx-{idx + 1}",
                    requirement=req_text,
                    importance=importance,  # type: ignore[arg-type]
                    status=status,  # type: ignore[arg-type]
                    claim_ids=valid_cids,
                    evidence=evidence,
                    risk_or_next_step=next_step,
                )
            )

    if dropped_claim_ids:
        unique_dropped = list(dict.fromkeys(dropped_claim_ids))
        notes.append(
            f"确定性校验已过滤模型幻觉产生的无效 Claim ID：{', '.join(unique_dropped)}。"
        )
    if downgraded_rows > 0:
        notes.append(
            f"确定性校验发现 {downgraded_rows} 条仅依赖未确认 Claim 的匹配项，已自动降级为「证据不足」。"
        )

    return verdict, hard_items, matrix_items, notes


async def stream_job_match_analysis(
    *,
    llm_config: LlmRuntimeConfig,
    repo: JobMatchRepository,
    claims: list[ClaimRecord],
    source_resume: Optional[ResumeRecord],
    match_id: Optional[str],
    company: str,
    role: str,
    jd_text: str,
    captured_at: Optional[str] = None,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> AsyncIterator[str]:
    """Run JobMatchGraph pipeline over SSE and persist validated JobMatchRecord."""
    yield format_sse_event(
        "stage",
        {"stage": "load_context", "label": f"读取事实账本（{len(claims)} 条 Claim）与 JD 原文"},
    )

    if not (jd_text or "").strip():
        yield format_sse_event("error", {"message": "请先粘贴目标岗位的 JD 原文后再执行 AI 匹配分析。"})
        return

    existing: Optional[JobMatchRecord] = None
    if match_id:
        existing = repo.get(match_id)
        if existing is None:
            yield format_sse_event("error", {"message": f"未找到匹配记录：{match_id}"})
            return

    redactor = (
        PiiRedactor.from_profile(source_resume.content.profile)
        if (llm_config.redact_pii and source_resume is not None)
        else None
    )

    yield format_sse_event(
        "stage",
        {
            "stage": "analyzing",
            "label": f"调用模型拆解硬性门槛与要求—证据矩阵（{llm_config.model or '未配置模型'}）",
        },
    )

    messages = _build_job_match_messages(
        company=company,
        role=role,
        jd_text=jd_text,
        claims=claims,
        source_resume=source_resume,
        redactor=redactor,
    )

    try:
        raw_reply = await chat_completion(
            llm_config,
            messages,
            temperature=0.25,
            max_tokens=2200,
            transport=transport,
        )
        parsed = _extract_json_object(raw_reply)
    except LlmClientError as exc:
        yield format_sse_event("error", {"message": exc.message, "status": exc.status_code})
        return

    yield format_sse_event(
        "stage",
        {"stage": "validating", "label": "执行确定性 Claim ID 核验与 5 态证据规范检查"},
    )

    claims_by_id = {c.id: c for c in claims}
    verdict, hard_reqs, matrix, validation_notes = validate_and_normalize_match_payload(
        parsed,
        claims_by_id=claims_by_id,
        redactor=redactor,
    )
    for note in validation_notes:
        yield format_sse_event("warning", {"code": "MATCH_VALIDATION", "message": note})

    effective_captured = (captured_at or "").strip() or (
        existing.captured_at if existing and existing.captured_at else date.today().isoformat()
    )
    if existing is not None:
        saved = repo.update(
            existing.model_copy(
                update={
                    "company": company.strip() or existing.company,
                    "role": role.strip() or existing.role,
                    "jd_text": jd_text.strip(),
                    "captured_at": effective_captured,
                    "verdict": verdict,
                    "hard_requirements": hard_reqs,
                    "matrix": matrix,
                }
            )
        )
    else:
        saved = repo.create(
            JobMatchRecord(
                id=f"match-{uuid4().hex[:10]}",
                company=company.strip(),
                role=role.strip(),
                jd_text=jd_text.strip(),
                captured_at=effective_captured,
                verdict=verdict,
                hard_requirements=hard_reqs,
                matrix=matrix,
            )
        )

    yield format_sse_event(
        "result",
        {
            "match": saved.model_dump(mode="json"),
            "validation_notes": validation_notes,
            "model": llm_config.model,
            "redacted_pii": bool(redactor is not None),
        },
    )
    yield format_sse_event("done", {"ok": True})
