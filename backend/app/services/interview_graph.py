from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import datetime, timezone
import json
import re
import sqlite3
from typing import Any, Literal, Optional, TypedDict
from uuid import uuid4

from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from app.db.connection import DatabaseManager
from app.db.repositories.interviews import InterviewSessionRepository
from app.schemas.claims import ClaimRecord
from app.schemas.interviews import (
    ActiveInterviewQuestion,
    AiInterviewStartRequest,
    ClaimAssessment,
    ClaimAssessmentStatus,
    ClaimType,
    InterviewContract,
    InterviewReviewReport,
    InterviewSessionRecord,
    InterviewTurn,
    JdCapabilityItem,
    JdCapabilityStatus,
    PredictedPriority,
    PredictedQuestion,
    QuestionScoringContract,
    ResumeActionAdvice,
    RetryQueueItem,
    ReviewClaimItem,
    TurnNextAction,
)
from app.schemas.matches import JobMatchRecord
from app.schemas.resume import ResumeRecord
from app.services.ai_polish import PiiRedactor, _extract_json_object, format_sse_event
from app.services.env_store import LlmRuntimeConfig
from app.services.llm_client import LlmClientError, chat_completion

_VALID_CLAIM_TYPES: set[str] = {
    "Ownership",
    "Metric",
    "Technical",
    "Architecture",
    "Result",
}
_VALID_ASSESSMENT_STATUSES: set[str] = {
    "verified",
    "partial",
    "unverified",
    "contradictory",
    "not_covered",
}
_VALID_JD_STATUSES: set[str] = {"有证据", "部分证据", "无证据", "待确认"}
_VALID_PRIORITIES: set[str] = {"high", "supplement", "pressure"}
_VALID_NEXT_ACTIONS: set[str] = {
    "followup_deep",
    "followup_clarify",
    "downgrade",
    "next_claim",
    "review",
}
_VALID_ADVICE: set[str] = {"保留", "补事实", "补知识", "降低表述强度", "暂缓使用"}
_FAKE_SCORE_RE = re.compile(
    r"[（(]?\s*(?:匹配度|综合评分|总分|面试得分|掌握度评分|得分)[：:\s]*\d{1,3}(?:\.\d+)?\s*(?:%|分)?\s*[）)]?"
)
_METRIC_HINT_RE = re.compile(r"\d+(?:\.\d+)?\s*(?:%|ms|s|秒|倍|万|千|条|次|QPS|P95|P99)", re.I)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _strip_fake_scores(text: str) -> str:
    cleaned = _FAKE_SCORE_RE.sub("", text or "")
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned


def _infer_claim_type(text: str, category: str = "") -> ClaimType:
    combined = f"{category} {text}"
    if _METRIC_HINT_RE.search(combined):
        return "Metric"
    if any(k in combined for k in ("主导", "负责", "Owner", "牵头", "独立")):
        return "Ownership"
    if any(k in combined for k in ("架构", "拆分", "状态机", "分布式", "网关", "异步", "链路")):
        return "Architecture"
    if any(k in combined for k in ("上线", "交付", "验收", "落地", "收益")):
        return "Result"
    return "Technical"


def _iter_resume_bullets(
    resume: ResumeRecord,
) -> list[tuple[str, str, Optional[str], str]]:
    """Yield (node_id, label_plus_text, claim_id, section_title) for all bullets in a resume."""
    rows: list[tuple[str, str, Optional[str], str]] = []
    for proj in resume.content.projects:
        title = proj.name or proj.organization or "项目经历"
        for b in proj.bullets:
            node_id = f"projects.{proj.id}.bullets.{b.id}"
            text = f"{b.label}{b.text}".strip()
            if text:
                rows.append((node_id, text, b.claim_id, title))
    for exp in resume.content.experience:
        org = exp.organization or exp.role or "工作/实习经历"
        for sub in exp.sub_projects:
            sub_title = f"{org} · {sub.name}" if sub.name else org
            for b in sub.bullets:
                node_id = f"experience.{exp.id}.sub_projects.{sub.id}.bullets.{b.id}"
                text = f"{b.label}{b.text}".strip()
                if text:
                    rows.append((node_id, text, b.claim_id, sub_title))
        for b in exp.bullets:
            node_id = f"experience.{exp.id}.bullets.{b.id}"
            text = f"{b.label}{b.text}".strip()
            if text:
                rows.append((node_id, text, b.claim_id, org))
    return rows


def find_resume_node_for_claim(
    resume: ResumeRecord, claim_id: str
) -> tuple[str, str]:
    """Locate the canonical canvas node_id and quote_text on a resume for a given claim_id."""
    bullets = _iter_resume_bullets(resume)
    if claim_id.startswith("resume:"):
        target_node = claim_id[len("resume:") :]
        for node_id, text, _, _ in bullets:
            if node_id == target_node:
                return node_id, text[:120]
    for node_id, text, cid, _ in bullets:
        if cid == claim_id:
            return node_id, text[:120]
    if bullets:
        return bullets[0][0], bullets[0][1][:120]
    return "profile.summary", (resume.content.profile.target_role or resume.title)[:120]


def _build_claim_dossier(
    resume: ResumeRecord,
    claims_by_id: dict[str, ClaimRecord],
    match: Optional[JobMatchRecord],
    source_session: Optional[InterviewSessionRecord],
    mode: str,
    requested_claim_ids: list[str],
    redactor: Optional[PiiRedactor],
) -> tuple[list[str], dict[str, ClaimAssessment], dict[str, dict[str, Any]]]:
    """Build ordered claim queue, initial ClaimAssessments, and grounded LLM context map."""

    def clean(val: str) -> str:
        return redactor.redact(val) if redactor else val

    bullets = _iter_resume_bullets(resume)
    bullet_by_claim: dict[str, tuple[str, str, str]] = {}
    synthetic_bullets: list[tuple[str, str, str]] = []
    for node_id, text, cid, section_title in bullets:
        if cid and cid not in bullet_by_claim:
            bullet_by_claim[cid] = (node_id, text, section_title)
        elif not cid:
            synthetic_bullets.append((node_id, text, section_title))

    match_priority_ids: list[str] = []
    if match is not None:
        for item in match.matrix:
            for cid in item.claim_ids:
                if cid not in match_priority_ids:
                    match_priority_ids.append(cid)

    candidate_ids: list[str] = []
    for cid in match_priority_ids:
        if cid in claims_by_id or cid in bullet_by_claim:
            if cid not in candidate_ids:
                candidate_ids.append(cid)
    for cid in bullet_by_claim:
        if cid not in candidate_ids:
            candidate_ids.append(cid)
    for cid in claims_by_id:
        if cid not in candidate_ids and claims_by_id[cid].verification_status in (
            "已确认",
            "待确认",
        ):
            candidate_ids.append(cid)

    # If resume has unlinked bullets and few/no ledger claims, include synthetic resume anchors
    if len(candidate_ids) < 3:
        for node_id, _, _ in synthetic_bullets[: max(0, 5 - len(candidate_ids))]:
            syn_id = f"resume:{node_id}"
            if syn_id not in candidate_ids:
                candidate_ids.append(syn_id)

    # Retry mode filters strictly to weak/contradictory claims from source_session (or explicit target_claim_ids)
    prev_assessments: dict[str, ClaimAssessment] = (
        source_session.claim_assessments if source_session is not None else {}
    )
    if mode == "retry":
        weak_from_source = [
            cid
            for cid, a in prev_assessments.items()
            if a.status in ("partial", "unverified", "contradictory")
        ]
        if requested_claim_ids:
            filtered = [cid for cid in requested_claim_ids if cid in candidate_ids or cid in prev_assessments]
            if filtered:
                candidate_ids = filtered
        elif weak_from_source:
            candidate_ids = weak_from_source
    elif requested_claim_ids:
        filtered = [cid for cid in requested_claim_ids if cid in candidate_ids]
        if filtered:
            candidate_ids = filtered

    if not candidate_ids:
        candidate_ids = ["resume:profile.summary"]

    assessments: dict[str, ClaimAssessment] = {}
    context_map: dict[str, dict[str, Any]] = {}

    for cid in candidate_ids:
        claim = claims_by_id.get(cid)
        bullet_info = bullet_by_claim.get(cid)
        prev = prev_assessments.get(cid)

        if claim is not None:
            node_id = bullet_info[0] if bullet_info else None
            resume_text = bullet_info[1] if bullet_info else claim.candidate_wording
            section_title = bullet_info[2] if bullet_info else (claim.category or "事实账本")
            ctype = _infer_claim_type(f"{claim.source_fact} {resume_text}", claim.category)
            source_label = f"{section_title} · {(claim.candidate_wording or claim.source_fact)[:52]}"
            context_map[cid] = {
                "claim_id": cid,
                "claim_type": ctype,
                "source_label": clean(source_label),
                "resume_text": clean(resume_text),
                "source_fact": clean(claim.source_fact),
                "boundary": clean(claim.boundary or "未明确说明个人边界"),
                "responsibility": claim.responsibility_level,
                "verification_status": claim.verification_status,
                "interview_details": clean(
                    json.dumps(
                        claim.interview_details.model_dump(mode="json"),
                        ensure_ascii=False,
                    )
                ),
                "previous_missing": list(prev.missing) if prev else [],
                "previous_contradictions": list(prev.contradictions) if prev else [],
                "previous_status": prev.status if prev else None,
            }
        elif cid.startswith("resume:"):
            target_node = cid[len("resume:") :]
            matched = next(
                ((nid, txt, sec) for nid, txt, _, sec in bullets if nid == target_node),
                None,
            )
            node_id = target_node
            resume_text = matched[1] if matched else (resume.content.profile.target_role or resume.title)
            section_title = matched[2] if matched else "简历内容"
            ctype = _infer_claim_type(resume_text)
            source_label = f"{section_title} · {resume_text[:52]}"
            context_map[cid] = {
                "claim_id": cid,
                "claim_type": ctype,
                "source_label": clean(source_label),
                "resume_text": clean(resume_text),
                "source_fact": "（该简历要点尚未绑定事实账本 Claim，请重点核验真实经历与边界）",
                "boundary": "未登记",
                "responsibility": "未登记",
                "verification_status": "待确认",
                "interview_details": "{}",
                "previous_missing": list(prev.missing) if prev else [],
                "previous_contradictions": list(prev.contradictions) if prev else [],
                "previous_status": prev.status if prev else None,
            }
        else:
            node_id = bullet_info[0] if bullet_info else (prev.node_id if prev else None)
            resume_text = bullet_info[1] if bullet_info else (prev.source_label if prev else cid)
            ctype = prev.claim_type if prev else _infer_claim_type(resume_text)
            source_label = prev.source_label if prev else resume_text[:60]
            context_map[cid] = {
                "claim_id": cid,
                "claim_type": ctype,
                "source_label": clean(source_label),
                "resume_text": clean(resume_text),
                "source_fact": "（账本中未找到对应条目）",
                "boundary": "未说明",
                "responsibility": "未登记",
                "verification_status": "待确认",
                "interview_details": "{}",
                "previous_missing": list(prev.missing) if prev else [],
                "previous_contradictions": list(prev.contradictions) if prev else [],
                "previous_status": prev.status if prev else None,
            }

        assessments[cid] = ClaimAssessment(
            claim_id=cid,
            claim_type=ctype,
            source_label=source_label,
            node_id=node_id,
            status="not_covered",
            previous_status=prev.status if (mode == "retry" and prev) else None,
        )

    return candidate_ids, assessments, context_map


class InterviewGraphState(TypedDict, total=False):
    session_id: str
    mode: str
    contract: dict[str, Any]
    claim_context_map: dict[str, dict[str, Any]]
    jd_text: str
    resume_summary: str
    jd_matrix: list[dict[str, Any]]
    predicted_questions: list[dict[str, Any]]
    claim_assessments: dict[str, dict[str, Any]]
    turns: list[dict[str, Any]]
    current_claim_idx: int
    pending_question: Optional[dict[str, Any]]
    last_action: str
    pending_user_answer: str
    next_route: str
    review_report: Optional[dict[str, Any]]
    status: str


def _pick_next_claim_id(state: InterviewGraphState) -> Optional[str]:
    contract = state.get("contract") or {}
    queue: list[str] = list(contract.get("claim_queue") or [])
    assessments: dict[str, dict[str, Any]] = state.get("claim_assessments") or {}
    max_followups = int(contract.get("max_followups_per_claim") or 3)
    idx = int(state.get("current_claim_idx") or 0)

    if 0 <= idx < len(queue):
        cid = queue[idx]
        a = assessments.get(cid) or {}
        if (
            a.get("status") not in ("verified", "contradictory")
            and int(a.get("followup_depth") or 0) < max_followups
            and int(a.get("consecutive_no_new_evidence") or 0) < 2
        ):
            return cid

    # Advance to next eligible uncovered or partial claim
    for cid in queue:
        a = assessments.get(cid) or {}
        if a.get("status") == "not_covered":
            return cid
    for cid in queue:
        a = assessments.get(cid) or {}
        if (
            a.get("status") == "partial"
            and int(a.get("followup_depth") or 0) < max_followups
            and int(a.get("consecutive_no_new_evidence") or 0) < 2
        ):
            return cid
    return None


def _build_interview_state_graph(
    *,
    llm_config: LlmRuntimeConfig,
    redactor: Optional[PiiRedactor],
    checkpointer: Any,
):
    def restore(text: str) -> str:
        return redactor.restore(text) if redactor else text

    async def generate_predict_node(state: InterviewGraphState) -> dict[str, Any]:
        contract = state["contract"]
        ctx_map = state["claim_context_map"]
        valid_ids = list(ctx_map.keys())
        claims_desc = "\n".join(
            f"- claim_id={cid} | 类型={c['claim_type']} | 简历表述={c['resume_text']} | 账本源事实={c['source_fact']} | 边界={c['boundary']}"
            for cid, c in ctx_map.items()
        )
        system_prompt = (
            "你是 Resume_Workbench 的资深技术面试官（严格遵循 ASu /interview Predict 模式）。\n"
            "请基于候选人简历、事实账本与岗位 JD 生成面试预测清单与 JD 能力矩阵。\n"
            "硬性规则：\n"
            "1. 只围绕真实 Claim 和岗位核心能力出题，不批量堆砌无关八股，不给出长篇标准答案。\n"
            "2. claim_id 必须严格从下方提供的候选 claim_id 列表中选择，绝对禁止编造。\n"
            "3. claim_type 只能是 Ownership / Metric / Technical / Architecture / Result 之一。\n"
            "4. priority 只能是 high / supplement / pressure 之一（请覆盖至少 3~6 题，包含高概率必问、补充深挖与压力反事实题）。\n"
            "5. jd_matrix.status 只能是 有证据 / 部分证据 / 无证据 / 待确认。\n"
            "6. 仅输出合法 JSON 对象：\n"
            '{"jd_matrix":[{"capability":"...","resume_evidence":"...","status":"有证据","interview_action":"..."}],'
            '"predicted_questions":[{"id":"pq-1","claim_id":"...","claim_type":"Metric","priority":"high",'
            '"question":"...","source":"...","intent":"...","must_cover":["..."],"followup":"..."}]}'
        )
        user_prompt = (
            f"目标岗位：{contract.get('role')} | 面试轮次：{contract.get('round')}\n"
            f"额外关注点：{contract.get('focus_notes') or '无'}\n"
            f"JD 摘要：{state.get('jd_text') or '（未提供 JD，仅基于简历与账本预测）'}\n\n"
            f"候选 Claim 清单（仅限以下 ID）：\n{claims_desc}"
        )
        raw = await chat_completion(
            llm_config,
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.35,
            max_tokens=2200,
        )
        parsed = _extract_json_object(raw)

        jd_matrix: list[dict[str, Any]] = []
        for item in parsed.get("jd_matrix") or []:
            if not isinstance(item, dict):
                continue
            cap = restore(str(item.get("capability") or "").strip())
            if not cap:
                continue
            st = str(item.get("status") or "待确认").strip()
            jd_status: JdCapabilityStatus = st if st in _VALID_JD_STATUSES else "待确认"  # type: ignore[assignment]
            jd_matrix.append(
                JdCapabilityItem(
                    capability=cap,
                    resume_evidence=restore(str(item.get("resume_evidence") or "未提供").strip()) or "未提供",
                    status=jd_status,
                    interview_action=restore(str(item.get("interview_action") or "").strip()),
                ).model_dump(mode="json")
            )

        predicted: list[dict[str, Any]] = []
        fallback_cid = valid_ids[0]
        for idx, item in enumerate(parsed.get("predicted_questions") or [], start=1):
            if not isinstance(item, dict):
                continue
            q_text = restore(str(item.get("question") or "").strip())
            if not q_text:
                continue
            raw_cid = str(item.get("claim_id") or "").strip()
            cid = raw_cid if raw_cid in ctx_map else fallback_cid
            raw_ct = str(item.get("claim_type") or ctx_map[cid]["claim_type"]).strip()
            ctype: ClaimType = raw_ct if raw_ct in _VALID_CLAIM_TYPES else ctx_map[cid]["claim_type"]  # type: ignore[assignment]
            raw_prio = str(item.get("priority") or "high").strip().lower()
            prio: PredictedPriority = raw_prio if raw_prio in _VALID_PRIORITIES else "high"  # type: ignore[assignment]
            must_cover = [
                restore(str(x).strip())
                for x in (item.get("must_cover") or [])
                if str(x).strip()
            ]
            predicted.append(
                PredictedQuestion(
                    id=str(item.get("id") or f"pq-{idx}"),
                    claim_id=cid,
                    claim_type=ctype,
                    priority=prio,
                    question=q_text,
                    source=restore(str(item.get("source") or ctx_map[cid]["source_label"]).strip()),
                    intent=restore(str(item.get("intent") or "").strip()),
                    must_cover=must_cover,
                    followup=restore(str(item.get("followup") or "").strip()),
                ).model_dump(mode="json")
            )

        return {
            "jd_matrix": jd_matrix,
            "predicted_questions": predicted,
            "pending_question": None,
            "status": "completed",
        }

    async def generate_next_question_node(state: InterviewGraphState) -> dict[str, Any]:
        contract = state["contract"]
        queue: list[str] = list(contract.get("claim_queue") or [])
        assessments = state.get("claim_assessments") or {}
        turns = state.get("turns") or []
        ctx_map = state["claim_context_map"]

        cid = _pick_next_claim_id(state)
        if cid is None or cid not in ctx_map:
            return {"pending_question": None, "next_route": "review"}

        next_idx = queue.index(cid) if cid in queue else 0
        claim_ctx = ctx_map[cid]
        assessment = assessments.get(cid) or {}
        depth = int(assessment.get("followup_depth") or 0)
        is_followup = depth > 0
        is_retry = state.get("mode") == "retry"
        last_action = state.get("last_action") or "start"

        recent_turns_for_claim = [t for t in turns if t.get("claim_id") == cid][-3:]
        history_text = (
            "\n".join(
                f"Q{t['turn_index']}: {t['question']}\nA{t['turn_index']}: {t['answer']}\n缺口: {', '.join(t.get('missing') or []) or '无'}"
                for t in recent_turns_for_claim
            )
            if recent_turns_for_claim
            else "（该 Claim 尚未提问）"
        )

        system_prompt = (
            "你是 Resume_Workbench 的资深真实面试官（严格遵循 ASu /interview Grill/Retry 问题与评分契约）。\n"
            "每轮只提出【1 个】精准、聚焦、贴近真实项目细节的问题，并在提问前锁定内部评分契约。\n"
            "硬性规则：\n"
            "1. 绝不一次抛出 3~4 个并列大问题，每次只问 1 个核心问题。\n"
            "2. 绝不替候选人编造项目事实或暗示标准答案。\n"
            "3. 若为深挖追问（followup_deep/followup_clarify），紧盯上一轮缺失证据追问；若为降阶（downgrade），问最基础的最小事实问题。\n"
            "4. 若为 Retry 弱项复练，必须出变体题、反事实题、故障排查题或指标口径题，禁止照抄原题。\n"
            "5. 仅输出合法 JSON 对象：\n"
            '{"claim_type":"Metric","angle":"指标口径","question":"...","intent":"...","required_evidence":["..."],"followup_triggers":["..."],"stop_condition":"..."}'
        )

        retry_note = ""
        if is_retry:
            prev_missing = "；".join(claim_ctx.get("previous_missing") or []) or "细节未补齐"
            prev_contra = "；".join(claim_ctx.get("previous_contradictions") or []) or "无"
            retry_note = (
                f"\n【Retry 弱项复练模式】上次状态={claim_ctx.get('previous_status') or '弱项'}，"
                f"上次缺口={prev_missing}，上次矛盾={prev_contra}。请设计变体/反事实/故障类新题核验是否真正补齐。"
            )

        user_prompt = (
            f"面试轮次：{contract.get('round')} | 目标岗位：{contract.get('role')} | 进度：第 {len(turns) + 1}/{contract.get('question_budget')} 题\n"
            f"当前锁定考察 Claim ID：{cid}（已追问深度={depth}，动作={last_action}）\n"
            f"简历表述：{claim_ctx['resume_text']}\n"
            f"账本源事实：{claim_ctx['source_fact']}\n"
            f"个人边界：{claim_ctx['boundary']} | 责任层级：{claim_ctx['responsibility']}\n"
            f"该 Claim 历史问答：\n{history_text}\n"
            f"岗位 JD 摘要：{(state.get('jd_text') or '无')[:500]}"
            f"{retry_note}"
        )

        raw = await chat_completion(
            llm_config,
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.4,
            max_tokens=900,
        )
        parsed = _extract_json_object(raw)

        raw_ct = str(parsed.get("claim_type") or claim_ctx["claim_type"]).strip()
        ctype: ClaimType = raw_ct if raw_ct in _VALID_CLAIM_TYPES else claim_ctx["claim_type"]  # type: ignore[assignment]
        question_text = restore(str(parsed.get("question") or "").strip())
        if not question_text:
            question_text = f"请结合具体实现细节，说明你在「{restore(claim_ctx['source_label'])}」中亲自负责的部分与验证依据。"

        q_obj = ActiveInterviewQuestion(
            question_id=f"{cid}-{len(turns) + 1:02d}",
            claim_id=cid,
            claim_type=ctype,
            angle=restore(str(parsed.get("angle") or ("追问深挖" if is_followup else "核心核验")).strip()),
            question=question_text,
            is_followup=is_followup,
            is_retry_variant=is_retry,
            scoring_contract=QuestionScoringContract(
                intent=restore(str(parsed.get("intent") or "核验真实职责与实现细节").strip()),
                required_evidence=[
                    restore(str(x).strip())
                    for x in (parsed.get("required_evidence") or [])
                    if str(x).strip()
                ],
                followup_triggers=[
                    restore(str(x).strip())
                    for x in (parsed.get("followup_triggers") or [])
                    if str(x).strip()
                ],
                stop_condition=restore(
                    str(parsed.get("stop_condition") or "必要证据得到支持并完成至多一个反事实追问").strip()
                ),
            ),
            hints_given=[],
        )

        return {
            "current_claim_idx": next_idx,
            "pending_question": q_obj.model_dump(mode="json"),
            "next_route": "await",
        }

    async def await_user_turn_node(state: InterviewGraphState) -> dict[str, Any]:
        """Pure interrupt boundary persisted into checkpoints.db — ZERO LLM calls here."""
        resume_payload = interrupt(
            {
                "pending_question": state.get("pending_question"),
                "turn_count": len(state.get("turns") or []),
            }
        )
        if not isinstance(resume_payload, dict):
            resume_payload = {"action": "answer", "answer": str(resume_payload or "")}
        action = str(resume_payload.get("action") or "answer").strip().lower()
        answer = str(resume_payload.get("answer") or "").strip()
        if action not in ("answer", "hint", "finish"):
            action = "answer"
        return {
            "last_action": action,
            "pending_user_answer": answer,
            "next_route": action,
        }

    async def generate_hint_node(state: InterviewGraphState) -> dict[str, Any]:
        pending = dict(state.get("pending_question") or {})
        if not pending:
            return {"next_route": "await"}
        sc = pending.get("scoring_contract") or {}
        system_prompt = (
            "你是面试训练教练。候选人请求提示，请只提供答题结构提示与排查切入点，绝对禁止编造任何项目事实、数字或技术细节。\n"
            '仅输出合法 JSON：{"hint":"..."}'
        )
        user_prompt = (
            f"当前问题：{pending.get('question')}\n"
            f"考察意图：{sc.get('intent')}\n"
            f"需要覆盖的证据维度：{', '.join(sc.get('required_evidence') or [])}\n"
            "请给出 1~2 句简洁的答题结构提示（例如按什么顺序拆解真实经历）。"
        )
        raw = await chat_completion(
            llm_config,
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.3,
            max_tokens=300,
        )
        parsed = _extract_json_object(raw)
        hint_text = restore(str(parsed.get("hint") or "").strip())
        if not hint_text:
            hint_text = "建议按「原始问题背景 → 个人负责的具体动作 → 方案取舍原因 → 真实结果证据」四步回答。"

        hints = list(pending.get("hints_given") or [])
        hints.append(hint_text)
        pending["hints_given"] = hints
        return {"pending_question": pending, "next_route": "await"}

    async def evaluate_turn_evidence_node(state: InterviewGraphState) -> dict[str, Any]:
        contract = state["contract"]
        pending = state.get("pending_question") or {}
        cid = str(pending.get("claim_id") or "")
        ctx_map = state["claim_context_map"]
        claim_ctx = ctx_map.get(cid) or {}
        raw_answer = state.get("pending_user_answer") or ""
        clean_answer = redactor.redact(raw_answer) if redactor else raw_answer

        assessments = {k: dict(v) for k, v in (state.get("claim_assessments") or {}).items()}
        current_a = dict(
            assessments.get(cid)
            or ClaimAssessment(claim_id=cid, source_label=claim_ctx.get("source_label", cid)).model_dump(mode="json")
        )
        turns = list(state.get("turns") or [])
        sc = pending.get("scoring_contract") or {}
        is_retry = state.get("mode") == "retry"

        system_prompt = (
            "你是严格的证据型技术面试评估官（严格遵循 ASu /interview 评分契约）。\n"
            "请严格基于可见回答与事实账本，评估候选人本轮回答的真实证据，绝不替候选人脑补，绝不输出百分比或百分制打分。\n"
            "硬性规则：\n"
            "1. assessment_status 严格 4 选 1：verified（必要证据已充分支持）/ partial（部分支持但有明确缺口）/ unverified（无法提供最低限度事实）/ contradictory（与简历或账本存在直接冲突）。\n"
            "2. has_new_evidence：本轮回答相比前文是否提供了实质性的新事实/新细节（布尔值）。\n"
            "3. next_action 严格 5 选 1：followup_deep（追问关键缺口或1个反事实问题）/ followup_clarify（澄清矛盾或模糊点）/ downgrade（明显不懂时降阶到最小事实题）/ next_claim（当前 Claim 已充分、已矛盾或应切下一条）/ review（适合结束复盘）。\n"
            "4. feedback：简明客观的证据评语（1~2 句，列出已覆盖点和仍缺项）。\n"
            "5. retry_delta：仅在 Retry 模式下说明相比上次缺口的新增证据变化，否则留空字符串。\n"
            "6. 仅输出合法 JSON 对象：\n"
            '{"assessment_status":"partial","evidence_found":["..."],"missing":["..."],"contradictions":[],'
            '"has_new_evidence":true,"next_action":"followup_deep","feedback":"...","retry_delta":""}'
        )
        user_prompt = (
            f"当前考察 Claim ID：{cid}（模式={state.get('mode')}）\n"
            f"简历表述：{claim_ctx.get('resume_text', '')}\n"
            f"账本源事实：{claim_ctx.get('source_fact', '')}\n"
            f"个人责任边界：{claim_ctx.get('boundary', '')}\n"
            f"锁定问题：{pending.get('question', '')}\n"
            f"锁定评分契约 - 必覆盖证据：{json.dumps(sc.get('required_evidence') or [], ensure_ascii=False)}\n"
            f"历史已验证证据：{json.dumps(current_a.get('evidence_found') or [], ensure_ascii=False)}\n"
            f"上次遗留缺口（供 Retry 对比）：{json.dumps(claim_ctx.get('previous_missing') or [], ensure_ascii=False)}\n"
            f"候选人本轮回答：{clean_answer}"
        )

        raw = await chat_completion(
            llm_config,
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.2,
            max_tokens=1000,
        )
        parsed = _extract_json_object(raw)

        raw_status = str(parsed.get("assessment_status") or "partial").strip()
        eval_status: ClaimAssessmentStatus = (
            raw_status if raw_status in _VALID_ASSESSMENT_STATUSES and raw_status != "not_covered" else "partial"  # type: ignore[assignment]
        )
        evidence_found = [
            restore(str(x).strip()) for x in (parsed.get("evidence_found") or []) if str(x).strip()
        ]
        missing = [
            restore(str(x).strip()) for x in (parsed.get("missing") or []) if str(x).strip()
        ]
        contradictions = [
            restore(str(x).strip()) for x in (parsed.get("contradictions") or []) if str(x).strip()
        ]
        if contradictions and eval_status != "contradictory":
            eval_status = "contradictory"

        has_new = bool(parsed.get("has_new_evidence", bool(evidence_found)))
        raw_action = str(parsed.get("next_action") or "next_claim").strip()
        next_action: TurnNextAction = (
            raw_action if raw_action in _VALID_NEXT_ACTIONS else "next_claim"  # type: ignore[assignment]
        )
        feedback = _strip_fake_scores(restore(str(parsed.get("feedback") or "").strip()))
        retry_delta = restore(str(parsed.get("retry_delta") or "").strip()) if is_retry else ""

        # Update ClaimAssessment deterministically
        merged_evidence = list(current_a.get("evidence_found") or [])
        for ev in evidence_found:
            if ev not in merged_evidence:
                merged_evidence.append(ev)
        merged_contradictions = list(current_a.get("contradictions") or [])
        for ct in contradictions:
            if ct not in merged_contradictions:
                merged_contradictions.append(ct)

        depth = int(current_a.get("followup_depth") or 0) + 1
        no_new_streak = 0 if has_new else int(current_a.get("consecutive_no_new_evidence") or 0) + 1
        max_followups = int(contract.get("max_followups_per_claim") or 3)

        # Deterministic stop guards from ASu /interview
        if eval_status in ("verified", "contradictory"):
            if next_action in ("followup_deep", "followup_clarify", "downgrade"):
                next_action = "next_claim"
        if depth >= max_followups or no_new_streak >= 2:
            if next_action in ("followup_deep", "followup_clarify", "downgrade"):
                next_action = "next_claim"

        current_a.update(
            {
                "status": eval_status,
                "evidence_found": merged_evidence,
                "missing": missing if eval_status != "verified" else [],
                "contradictions": merged_contradictions,
                "followup_depth": depth,
                "consecutive_no_new_evidence": no_new_streak,
                "last_question_id": pending.get("question_id"),
                "retry_delta": retry_delta or current_a.get("retry_delta") or "",
            }
        )
        assessments[cid] = current_a

        turn_obj = InterviewTurn(
            turn_index=len(turns) + 1,
            question_id=str(pending.get("question_id") or f"{cid}-{len(turns) + 1:02d}"),
            claim_id=cid,
            claim_type=pending.get("claim_type") or "Technical",
            angle=str(pending.get("angle") or ""),
            question=str(pending.get("question") or ""),
            answer=raw_answer,
            hints_used=list(pending.get("hints_given") or []),
            assessment_status=eval_status,
            evidence_found=evidence_found,
            missing=missing,
            contradictions=contradictions,
            next_action=next_action,
            feedback=feedback,
            retry_delta=retry_delta,
            created_at=_utc_now_iso(),
        )
        turns.append(turn_obj.model_dump(mode="json"))

        # Determine next graph route & claim pointer
        queue: list[str] = list(contract.get("claim_queue") or [])
        cur_idx = int(state.get("current_claim_idx") or 0)
        budget = int(contract.get("question_budget") or 8)

        if len(turns) >= budget or next_action == "review":
            next_route = "review"
            next_idx = cur_idx
        elif next_action in ("followup_deep", "followup_clarify", "downgrade"):
            next_route = "next_question"
            next_idx = cur_idx
        else:
            # Advance to next claim in queue
            next_idx = cur_idx + 1
            probe_state = {
                **state,
                "claim_assessments": assessments,
                "current_claim_idx": next_idx,
            }
            next_cid = _pick_next_claim_id(probe_state)
            if next_cid is None:
                next_route = "review"
            else:
                next_idx = queue.index(next_cid) if next_cid in queue else next_idx
                next_route = "next_question"

        return {
            "turns": turns,
            "claim_assessments": assessments,
            "current_claim_idx": next_idx,
            "last_action": next_action,
            "pending_question": None,
            "pending_user_answer": "",
            "next_route": next_route,
        }

    async def generate_review_node(state: InterviewGraphState) -> dict[str, Any]:
        report = await _synthesize_review_report(
            llm_config=llm_config,
            contract=InterviewContract.model_validate(state["contract"]),
            assessments={
                cid: ClaimAssessment.model_validate(val)
                for cid, val in (state.get("claim_assessments") or {}).items()
            },
            turns=[InterviewTurn.model_validate(t) for t in (state.get("turns") or [])],
            redactor=redactor,
        )
        return {
            "review_report": report.model_dump(mode="json"),
            "pending_question": None,
            "status": "completed",
            "next_route": "done",
        }

    def route_after_start(state: InterviewGraphState) -> Literal["predict", "next_question"]:
        return "predict" if state.get("mode") == "predict" else "next_question"

    def route_after_question(state: InterviewGraphState) -> Literal["await", "review"]:
        return "review" if state.get("next_route") == "review" or not state.get("pending_question") else "await"

    def route_after_await(state: InterviewGraphState) -> Literal["hint", "evaluate", "review"]:
        route = state.get("next_route")
        if route == "hint":
            return "hint"
        if route == "finish":
            return "review"
        return "evaluate"

    def route_after_evaluate(state: InterviewGraphState) -> Literal["next_question", "review"]:
        return "review" if state.get("next_route") == "review" else "next_question"

    builder = StateGraph(InterviewGraphState)
    builder.add_node("generate_predict", generate_predict_node)
    builder.add_node("generate_next_question", generate_next_question_node)
    builder.add_node("await_user_turn", await_user_turn_node)
    builder.add_node("generate_hint", generate_hint_node)
    builder.add_node("evaluate_turn_evidence", evaluate_turn_evidence_node)
    builder.add_node("generate_review", generate_review_node)

    builder.add_conditional_edges(
        START,
        route_after_start,
        {"predict": "generate_predict", "next_question": "generate_next_question"},
    )
    builder.add_edge("generate_predict", END)
    builder.add_conditional_edges(
        "generate_next_question",
        route_after_question,
        {"await": "await_user_turn", "review": "generate_review"},
    )
    builder.add_conditional_edges(
        "await_user_turn",
        route_after_await,
        {
            "hint": "generate_hint",
            "evaluate": "evaluate_turn_evidence",
            "review": "generate_review",
        },
    )
    builder.add_edge("generate_hint", "await_user_turn")
    builder.add_conditional_edges(
        "evaluate_turn_evidence",
        route_after_evaluate,
        {"next_question": "generate_next_question", "review": "generate_review"},
    )
    builder.add_edge("generate_review", END)

    return builder.compile(checkpointer=checkpointer)


async def _synthesize_review_report(
    *,
    llm_config: LlmRuntimeConfig,
    contract: InterviewContract,
    assessments: dict[str, ClaimAssessment],
    turns: list[InterviewTurn],
    redactor: Optional[PiiRedactor],
) -> InterviewReviewReport:
    def restore(text: str) -> str:
        return redactor.restore(text) if redactor else text

    covered_ids = [cid for cid, a in assessments.items() if a.status != "not_covered"]
    uncovered_ids = [cid for cid, a in assessments.items() if a.status == "not_covered"]

    system_prompt = (
        "你是 Resume_Workbench 的面试证据复盘官（严格遵循 ASu /interview Resume Mastery Review 规范）。\n"
        "请基于本轮真实问答账本生成面试证据复盘与行动清单。\n"
        "硬性规则：\n"
        "1. 绝对禁止输出任何百分比或百分制总分。\n"
        "2. 样本不足时诚实说明已覆盖与未覆盖范围，不得推断整份简历掌握程度。\n"
        "3. 对弱项或矛盾 Claim，action_advice 只能从「保留 / 补事实 / 补知识 / 降低表述强度 / 暂缓使用」中选择。\n"
        "4. 仅输出合法 JSON 对象：\n"
        '{"scope_summary":"...","next_layer_traps":["..."],"priority_actions":["..."],'
        '"claim_advice":{"<claim_id>":{"action_advice":"补事实","next_step":"..."}}}'
    )
    assessment_lines = "\n".join(
        f"- {cid} | 状态={a.status} | 来源={a.source_label} | 已证={a.evidence_found} | 缺口={a.missing} | 矛盾={a.contradictions}"
        for cid, a in assessments.items()
    )
    user_prompt = (
        f"岗位：{contract.role} | 轮次：{contract.round} | 已问轮数：{len(turns)}\n"
        f"已覆盖 Claim：{covered_ids} | 未覆盖 Claim：{uncovered_ids}\n"
        f"会话账本详情：\n{assessment_lines}"
    )

    llm_parsed: dict[str, Any] = {}
    if llm_config.base_url.strip() and llm_config.model.strip():
        try:
            raw = await chat_completion(
                llm_config,
                [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.25,
                max_tokens=1400,
            )
            llm_parsed = _extract_json_object(raw)
        except Exception:
            llm_parsed = {}

    claim_advice_map = (
        llm_parsed.get("claim_advice")
        if isinstance(llm_parsed.get("claim_advice"), dict)
        else {}
    )

    verified_items: list[ReviewClaimItem] = []
    partial_items: list[ReviewClaimItem] = []
    risk_items: list[ReviewClaimItem] = []
    retry_queue: list[RetryQueueItem] = []

    for cid, a in assessments.items():
        if a.status == "not_covered":
            continue
        adv_entry = claim_advice_map.get(cid) if isinstance(claim_advice_map.get(cid), dict) else {}
        raw_adv = str(adv_entry.get("action_advice") or "").strip()
        default_adv: ResumeActionAdvice = (
            "保留"
            if a.status == "verified"
            else ("降低表述强度" if a.status == "contradictory" else "补事实")
        )
        advice: ResumeActionAdvice = raw_adv if raw_adv in _VALID_ADVICE else default_adv  # type: ignore[assignment]
        next_step = restore(str(adv_entry.get("next_step") or "").strip())
        if not next_step:
            if a.contradictions:
                next_step = "核对简历原表述与真实口径，消除矛盾后再使用。"
            elif a.missing:
                next_step = f"补齐缺失证据：{'；'.join(a.missing[:2])}"
            else:
                next_step = "证据充分，可准备 60 秒精炼口述版本。"

        ev_summary = "；".join(a.evidence_found) if a.evidence_found else "本轮未提供充分事实证据"
        item = ReviewClaimItem(
            claim_id=cid,
            source_label=a.source_label,
            status=a.status,
            evidence_summary=ev_summary,
            missing=list(a.missing),
            contradictions=list(a.contradictions),
            action_advice=advice,
            next_step=next_step,
        )
        if a.status == "verified":
            verified_items.append(item)
        elif a.status == "partial":
            partial_items.append(item)
            retry_queue.append(
                RetryQueueItem(
                    claim_id=cid,
                    source_label=a.source_label,
                    reason="；".join(a.missing[:2]) or "部分证据仍不完整",
                    recommended_angle="指标口径" if a.claim_type == "Metric" else "变体/反事实",
                )
            )
        else:
            risk_items.append(item)
            retry_queue.append(
                RetryQueueItem(
                    claim_id=cid,
                    source_label=a.source_label,
                    reason=("；".join(a.contradictions[:2]) or "；".join(a.missing[:2]) or "未提供最低限度事实"),
                    recommended_angle="证据核验" if a.status == "contradictory" else "故障/实现下钻",
                )
            )

    scope_summary = _strip_fake_scores(
        restore(str(llm_parsed.get("scope_summary") or "").strip())
    )
    if not scope_summary:
        scope_summary = (
            f"本轮 {contract.round}（{contract.role}）共完成 {len(turns)} 轮问答，"
            f"覆盖 {len(covered_ids)} 条 Claim（已验证 {len(verified_items)}、部分验证 {len(partial_items)}、"
            f"风险/未验证 {len(risk_items)}），另有 {len(uncovered_ids)} 条未覆盖。"
        )

    priority_actions = [
        _strip_fake_scores(restore(str(x).strip()))
        for x in (llm_parsed.get("priority_actions") or [])
        if str(x).strip()
    ]
    if not priority_actions:
        for item in risk_items:
            priority_actions.append(f"[{item.action_advice}] {item.claim_id}：{item.next_step}")
        for item in partial_items:
            priority_actions.append(f"[{item.action_advice}] {item.claim_id}：{item.next_step}")

    next_layer_traps = [
        _strip_fake_scores(restore(str(x).strip()))
        for x in (llm_parsed.get("next_layer_traps") or [])
        if str(x).strip()
    ]

    return InterviewReviewReport(
        scope_summary=scope_summary,
        covered_claim_ids=covered_ids,
        uncovered_claim_ids=uncovered_ids,
        verified_items=verified_items,
        partial_items=partial_items,
        risk_items=risk_items,
        next_layer_traps=next_layer_traps,
        priority_actions=priority_actions,
        retry_queue=retry_queue,
        generated_at=_utc_now_iso(),
    )


async def is_checkpoint_paused(db: DatabaseManager, thread_id: str) -> bool:
    """Return True when checkpoints.db holds an active LangGraph interrupt for thread_id."""
    if not db.checkpoints_db_path.is_file():
        return False
    try:
        async with AsyncSqliteSaver.from_conn_string(str(db.checkpoints_db_path)) as saver:
            dummy_cfg = LlmRuntimeConfig(base_url="", api_key="", model="")
            graph = _build_interview_state_graph(
                llm_config=dummy_cfg, redactor=None, checkpointer=saver
            )
            snapshot = await graph.aget_state({"configurable": {"thread_id": thread_id}})
            return bool(snapshot and snapshot.next and snapshot.interrupts)
    except Exception:
        return False


def delete_checkpoint_thread(db: DatabaseManager, thread_id: str) -> None:
    """Cleanly delete LangGraph checkpoint rows for a deleted session thread."""
    if not db.checkpoints_db_path.is_file():
        return
    try:
        conn = sqlite3.connect(db.checkpoints_db_path)
        try:
            for table in ("checkpoints", "writes"):
                exists = conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
                    (table,),
                ).fetchone()
                if exists:
                    conn.execute(f"DELETE FROM {table} WHERE thread_id = ?", (thread_id,))
            conn.commit()
        finally:
            conn.close()
    except Exception:
        pass


def _state_to_session_record(
    base: InterviewSessionRecord,
    state: dict[str, Any],
    *,
    checkpoint_ready: bool,
) -> InterviewSessionRecord:
    contract = (
        InterviewContract.model_validate(state["contract"])
        if isinstance(state.get("contract"), dict)
        else base.contract
    )
    jd_matrix = [
        JdCapabilityItem.model_validate(x) for x in (state.get("jd_matrix") or [])
    ] if "jd_matrix" in state else base.jd_matrix
    predicted = [
        PredictedQuestion.model_validate(x)
        for x in (state.get("predicted_questions") or [])
    ] if "predicted_questions" in state else base.predicted_questions
    raw_pending = state.get("pending_question")
    pending = (
        ActiveInterviewQuestion.model_validate(raw_pending)
        if isinstance(raw_pending, dict)
        else None
    )
    turns = [InterviewTurn.model_validate(t) for t in (state.get("turns") or [])]
    assessments = {
        cid: ClaimAssessment.model_validate({"claim_id": cid, **val})
        for cid, val in (state.get("claim_assessments") or {}).items()
        if isinstance(val, dict)
    }
    raw_review = state.get("review_report")
    review_report = (
        InterviewReviewReport.model_validate(raw_review)
        if isinstance(raw_review, dict) and raw_review
        else base.review_report
    )
    status = "completed" if state.get("status") == "completed" else "active"
    return base.model_copy(
        update={
            "status": status,
            "contract": contract,
            "jd_matrix": jd_matrix,
            "predicted_questions": predicted,
            "pending_question": pending,
            "turns": turns,
            "claim_assessments": assessments,
            "review_report": review_report,
            "checkpoint_ready": checkpoint_ready,
        }
    )


async def stream_interview_start(
    *,
    db: DatabaseManager,
    llm_config: LlmRuntimeConfig,
    req: AiInterviewStartRequest,
    resume: ResumeRecord,
    claims: list[ClaimRecord],
    match: Optional[JobMatchRecord],
    source_session: Optional[InterviewSessionRecord],
) -> AsyncIterator[str]:
    yield format_sse_event(
        "progress",
        {"stage": "preparing", "message": "正在提取简历 Claim 与锁定面试契约..."},
    )

    if not llm_config.base_url.strip() or not llm_config.model.strip():
        yield format_sse_event(
            "error",
            {"message": "尚未配置大模型 API，请先前往「设置」页配置 Magpie 或 OpenAI 兼容模型。"},
        )
        return

    redactor = PiiRedactor.from_profile(resume.content.profile) if llm_config.redact_pii else None
    claims_by_id = {c.id: c for c in claims}
    claim_queue, initial_assessments, claim_context_map = _build_claim_dossier(
        resume=resume,
        claims_by_id=claims_by_id,
        match=match,
        source_session=source_session,
        mode=req.mode,
        requested_claim_ids=list(req.target_claim_ids),
        redactor=redactor,
    )

    inferred_role = (
        (match.role if match and match.role else "")
        or resume.target_role
        or resume.content.profile.target_role
        or "待确认"
    )
    session_id = f"int-{uuid4().hex[:10]}"
    thread_id = f"thread-{session_id}"

    contract = InterviewContract(
        role=inferred_role,
        round=req.round.strip() or "技术面",
        duration_minutes=req.duration_minutes,
        question_budget=req.question_budget,
        max_followups_per_claim=req.max_followups_per_claim,
        feedback_policy=req.feedback_policy,
        hint_policy=req.hint_policy,
        focus_notes=req.focus_notes.strip(),
        source_session_id=req.source_session_id,
        claim_queue=claim_queue,
    )

    repo = InterviewSessionRepository(db)
    base_record = InterviewSessionRecord(
        id=session_id,
        resume_id=resume.id,
        match_id=match.id if match else None,
        thread_id=thread_id,
        mode=req.mode,
        status="active",
        contract=contract,
        claim_assessments=initial_assessments,
    )

    jd_text = ""
    if match is not None and match.jd_text:
        jd_text = redactor.redact(match.jd_text) if redactor else match.jd_text

    initial_state: InterviewGraphState = {
        "session_id": session_id,
        "mode": req.mode,
        "contract": contract.model_dump(mode="json"),
        "claim_context_map": claim_context_map,
        "jd_text": jd_text,
        "resume_summary": resume.title,
        "jd_matrix": [],
        "predicted_questions": [],
        "claim_assessments": {
            cid: a.model_dump(mode="json") for cid, a in initial_assessments.items()
        },
        "turns": [],
        "current_claim_idx": 0,
        "pending_question": None,
        "last_action": "start",
        "pending_user_answer": "",
        "next_route": "",
        "review_report": None,
        "status": "active",
    }

    stage_msg = (
        "正在生成高概率预测题清单与 JD 能力矩阵..."
        if req.mode == "predict"
        else "正在生成首道高风险追问题并写入 LangGraph 断点..."
    )
    yield format_sse_event("progress", {"stage": "generating", "message": stage_msg})

    try:
        db.base_dir.mkdir(parents=True, exist_ok=True)
        async with AsyncSqliteSaver.from_conn_string(str(db.checkpoints_db_path)) as saver:
            graph = _build_interview_state_graph(
                llm_config=llm_config, redactor=redactor, checkpointer=saver
            )
            config = {"configurable": {"thread_id": thread_id}}
            result_state = await graph.ainvoke(initial_state, config)
            snapshot = await graph.aget_state(config)
            paused = bool(snapshot and snapshot.next and snapshot.interrupts)
            final_values = dict(snapshot.values) if snapshot and snapshot.values else dict(result_state)
    except LlmClientError as exc:
        yield format_sse_event("error", {"message": exc.message})
        return
    except Exception as exc:
        yield format_sse_event("error", {"message": f"启动面试会话失败：{exc}"})
        return

    saved = repo.create(
        _state_to_session_record(base_record, final_values, checkpoint_ready=paused)
    ).model_copy(update={"checkpoint_ready": paused})

    yield format_sse_event(
        "final",
        {
            "session": saved.model_dump(mode="json"),
            "redacted_pii": bool(llm_config.redact_pii),
        },
    )


async def stream_interview_turn(
    *,
    db: DatabaseManager,
    llm_config: LlmRuntimeConfig,
    session: InterviewSessionRecord,
    resume: ResumeRecord,
    action: Literal["answer", "hint"],
    answer: str,
) -> AsyncIterator[str]:
    if session.mode == "predict":
        yield format_sse_event("error", {"message": "Predict 预测模式不支持提交问答轮次。"})
        return
    if session.status == "completed":
        yield format_sse_event("error", {"message": "该面试会话已结束，可查看复盘报告或发起弱项复练。"})
        return
    if action == "answer" and not answer.strip():
        yield format_sse_event("error", {"message": "请输入你的回答内容后再提交。"})
        return
    if not llm_config.base_url.strip() or not llm_config.model.strip():
        yield format_sse_event(
            "error",
            {"message": "尚未配置大模型 API，请先前往「设置」页配置模型。"},
        )
        return

    yield format_sse_event(
        "progress",
        {
            "stage": "evaluating" if action == "answer" else "hinting",
            "message": (
                "正在核验回答证据并决定下一轮追问..."
                if action == "answer"
                else "正在生成答题结构提示（不编造事实）..."
            ),
        },
    )

    redactor = PiiRedactor.from_profile(resume.content.profile) if llm_config.redact_pii else None
    repo = InterviewSessionRepository(db)

    try:
        async with AsyncSqliteSaver.from_conn_string(str(db.checkpoints_db_path)) as saver:
            graph = _build_interview_state_graph(
                llm_config=llm_config, redactor=redactor, checkpointer=saver
            )
            config = {"configurable": {"thread_id": session.thread_id}}
            snap_before = await graph.aget_state(config)
            if not (snap_before and snap_before.next and snap_before.interrupts):
                yield format_sse_event(
                    "error",
                    {"message": "当前会话缺少可恢复的 LangGraph 断点（可能来自只读示例数据），请新建面试会话或发起弱项复练。"},
                )
                return

            result_state = await graph.ainvoke(
                Command(resume={"action": action, "answer": answer.strip()}),
                config,
            )
            snap_after = await graph.aget_state(config)
            paused = bool(snap_after and snap_after.next and snap_after.interrupts)
            final_values = (
                dict(snap_after.values)
                if snap_after and snap_after.values
                else dict(result_state)
            )
    except LlmClientError as exc:
        yield format_sse_event("error", {"message": exc.message})
        return
    except Exception as exc:
        yield format_sse_event("error", {"message": f"推进面试回合失败：{exc}"})
        return

    updated = repo.update(
        _state_to_session_record(session, final_values, checkpoint_ready=paused)
    ).model_copy(update={"checkpoint_ready": paused})

    yield format_sse_event(
        "final",
        {
            "session": updated.model_dump(mode="json"),
            "redacted_pii": bool(llm_config.redact_pii),
        },
    )


async def stream_interview_review(
    *,
    db: DatabaseManager,
    llm_config: LlmRuntimeConfig,
    session: InterviewSessionRecord,
    resume: ResumeRecord,
) -> AsyncIterator[str]:
    yield format_sse_event(
        "progress",
        {"stage": "reviewing", "message": "正在基于真实问答证据生成 Resume Mastery Review..."},
    )

    redactor = PiiRedactor.from_profile(resume.content.profile) if llm_config.redact_pii else None
    repo = InterviewSessionRepository(db)

    try:
        paused_before = await is_checkpoint_paused(db, session.thread_id)
        if paused_before:
            async with AsyncSqliteSaver.from_conn_string(str(db.checkpoints_db_path)) as saver:
                graph = _build_interview_state_graph(
                    llm_config=llm_config, redactor=redactor, checkpointer=saver
                )
                config = {"configurable": {"thread_id": session.thread_id}}
                result_state = await graph.ainvoke(
                    Command(resume={"action": "finish", "answer": ""}),
                    config,
                )
                snap_after = await graph.aget_state(config)
                final_values = (
                    dict(snap_after.values)
                    if snap_after and snap_after.values
                    else dict(result_state)
                )
            updated = repo.update(
                _state_to_session_record(session, final_values, checkpoint_ready=False)
            ).model_copy(update={"checkpoint_ready": False})
        else:
            report = await _synthesize_review_report(
                llm_config=llm_config,
                contract=session.contract,
                assessments=session.claim_assessments,
                turns=session.turns,
                redactor=redactor,
            )
            updated = repo.update(
                session.model_copy(
                    update={
                        "status": "completed",
                        "pending_question": None,
                        "review_report": report,
                        "checkpoint_ready": False,
                    }
                )
            ).model_copy(update={"checkpoint_ready": False})
    except LlmClientError as exc:
        yield format_sse_event("error", {"message": exc.message})
        return
    except Exception as exc:
        yield format_sse_event("error", {"message": f"生成面试复盘失败：{exc}"})
        return

    yield format_sse_event(
        "final",
        {
            "session": updated.model_dump(mode="json"),
            "redacted_pii": bool(llm_config.redact_pii),
        },
    )
