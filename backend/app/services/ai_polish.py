from __future__ import annotations

from collections.abc import AsyncIterator
import json
import re
from typing import Any, Literal, Optional

import httpx
from pydantic import BaseModel, Field

from app.schemas.claims import ClaimRecord
from app.schemas.comments import ResumeCommentRecord
from app.schemas.resume import CanonicalResumeContent, ProfileInfo, ResumeRecord
from app.services.env_store import LlmRuntimeConfig
from app.services.gate_validator import _extract_metrics
from app.services.llm_client import LlmClientError, chat_completion

_MAX_AUDIT_RETRIES = 2
_FENCED_JSON_RE = re.compile(r"```(?:json)?\s*(\{[\s\S]*?\})\s*```", re.IGNORECASE)
_MOBILE_RE = re.compile(r"(?<!\d)1[3-9]\d[-\s]?\d{4}[-\s]?\d{4}(?!\d)")
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

_AUDIENCE_HINTS: dict[str, str] = {
    "general": "通用简历版本：兼顾技术清晰度与结果可读性，表达凝练克制。",
    "hr": "HR 初筛版本：优先突出核心结果、业务场景与可快速扫读的关键词，避免堆砌晦涩底层术语。",
    "tech": "技术面试版本：突出架构拆解、工程取舍、技术边界与验证手段，方便面试官深入追问。",
}


class NodeContext(BaseModel):
    node_id: str
    label: str = ""
    text: str = ""
    has_label: bool = False
    editable: bool = True
    claim_id: Optional[str] = None
    section_title: str = ""
    item_title: str = ""


class PolishCandidate(BaseModel):
    variant: Literal["conservative", "impactful"]
    title: str
    label: str = ""
    text: str
    rationale: str = ""
    drifted_metrics: list[str] = Field(default_factory=list)
    passed_audit: bool = True


class PolishResult(BaseModel):
    node_id: str
    original_label: str = ""
    original_text: str = ""
    has_label: bool = False
    claim_id: Optional[str] = None
    redacted_pii: bool = False
    retries_used: int = 0
    model: str = ""
    candidates: list[PolishCandidate] = Field(default_factory=list)


class PiiRedactor:
    """Reversible PII redactor applied before sending resume snippets to external LLMs."""

    def __init__(self, pairs: list[tuple[str, str]]) -> None:
        self._pairs = pairs

    @classmethod
    def from_profile(cls, profile: ProfileInfo) -> "PiiRedactor":
        raw_pairs: list[tuple[str, str]] = []
        mapping = (
            (profile.name, "[候选人姓名]"),
            (profile.phone, "[手机号]"),
            (profile.email, "[邮箱]"),
            (profile.wechat_or_portfolio, "[个人主页]"),
        )
        seen_vals: set[str] = set()
        for value, placeholder in mapping:
            cleaned = (value or "").strip()
            if len(cleaned) >= 2 and cleaned not in seen_vals:
                seen_vals.add(cleaned)
                raw_pairs.append((cleaned, placeholder))
        # Longest values first so partial overlaps never corrupt replacements.
        raw_pairs.sort(key=lambda item: len(item[0]), reverse=True)
        return cls(raw_pairs)

    def redact(self, text: str) -> str:
        if not text:
            return ""
        out = text
        for original, placeholder in self._pairs:
            out = out.replace(original, placeholder)
        out = _MOBILE_RE.sub("[手机号]", out)
        out = _EMAIL_RE.sub("[邮箱]", out)
        return out

    def restore(self, text: str) -> str:
        if not text:
            return ""
        out = text
        for original, placeholder in self._pairs:
            out = out.replace(placeholder, original)
        return out


def extract_node_context(
    content: CanonicalResumeContent,
    node_id: str,
    *,
    override_label: Optional[str] = None,
    override_text: Optional[str] = None,
    override_claim_id: Optional[str] = None,
) -> Optional[NodeContext]:
    """Resolve a canonical resume node_id into its editable text and surrounding context."""
    parts = (node_id or "").strip().split(".")
    if len(parts) < 2:
        return None

    ctx: Optional[NodeContext] = None
    sec = parts[0]

    if sec == "profile":
        field = parts[1]
        if field == "headline":
            ctx = NodeContext(
                node_id=node_id,
                text=" · ".join(content.profile.headline_items),
                has_label=False,
                editable=True,
                section_title="个人信息",
                item_title="身份标签",
            )
        elif hasattr(content.profile, field) and isinstance(getattr(content.profile, field), str):
            ctx = NodeContext(
                node_id=node_id,
                text=getattr(content.profile, field),
                has_label=False,
                editable=True,
                section_title="个人信息",
                item_title=field,
            )

    elif sec == "education":
        edu = next((e for e in content.education if e.id == parts[1]), None)
        if edu is not None and len(parts) == 4 and parts[2] == "bullets":
            b = next((item for item in edu.bullets if item.id == parts[3]), None)
            if b is not None:
                ctx = NodeContext(
                    node_id=node_id,
                    label=b.label,
                    text=b.text,
                    has_label=True,
                    editable=True,
                    claim_id=b.claim_id,
                    section_title="教育经历",
                    item_title=f"{edu.school} · {edu.major_degree}".strip(" ·"),
                )

    elif sec == "experience":
        exp = next((e for e in content.experience if e.id == parts[1]), None)
        if exp is not None:
            exp_title = f"{exp.organization} · {exp.role}".strip(" ·")
            if len(parts) == 4 and parts[2] == "bullets":
                b = next((item for item in exp.bullets if item.id == parts[3]), None)
                if b is not None:
                    ctx = NodeContext(
                        node_id=node_id,
                        label=b.label,
                        text=b.text,
                        has_label=True,
                        editable=True,
                        claim_id=b.claim_id,
                        section_title="实习经历",
                        item_title=exp_title,
                    )
            elif len(parts) == 6 and parts[2] == "sub_projects" and parts[4] == "bullets":
                sp = next((s for s in exp.sub_projects if s.id == parts[3]), None)
                if sp is not None:
                    b = next((item for item in sp.bullets if item.id == parts[5]), None)
                    if b is not None:
                        ctx = NodeContext(
                            node_id=node_id,
                            label=b.label,
                            text=b.text,
                            has_label=True,
                            editable=True,
                            claim_id=b.claim_id,
                            section_title="实习经历",
                            item_title=f"{exp_title} / {sp.name}",
                        )

    elif sec == "projects":
        proj = next((p for p in content.projects if p.id == parts[1]), None)
        if proj is not None and len(parts) == 4 and parts[2] == "bullets":
            b = next((item for item in proj.bullets if item.id == parts[3]), None)
            if b is not None:
                ctx = NodeContext(
                    node_id=node_id,
                    label=b.label,
                    text=b.text,
                    has_label=True,
                    editable=True,
                    claim_id=b.claim_id,
                    section_title="项目经历",
                    item_title=f"{proj.name}（{proj.subtitle}）" if proj.subtitle else proj.name,
                )

    elif sec in ("skills", "school", "self_evaluation"):
        title_map = {
            "skills": "技能与其他",
            "school": "校园经历",
            "self_evaluation": "自我评价",
        }
        items = getattr(content, sec)
        item = next((x for x in items if x.id == parts[1]), None)
        if item is not None:
            ctx = NodeContext(
                node_id=node_id,
                label=item.label,
                text=item.text,
                has_label=True,
                editable=True,
                claim_id=item.claim_id,
                section_title=title_map[sec],
                item_title=item.label.rstrip("：:") or title_map[sec],
            )

    if ctx is None:
        return None

    if override_label is not None and ctx.has_label:
        ctx.label = override_label
    if override_text is not None:
        ctx.text = override_text
    if override_claim_id is not None:
        ctx.claim_id = override_claim_id or None
    return ctx


def audit_candidate_metrics(
    candidate_text: str,
    allowed_sources: list[str],
) -> list[str]:
    """Return numeric/metric tokens introduced by the model that never appeared in allowed sources."""
    allowed: set[str] = set()
    for src in allowed_sources:
        if src:
            allowed.update(_extract_metrics(src))
    return [tok for tok in _extract_metrics(candidate_text) if tok not in allowed]


def _extract_json_object(raw: str) -> dict[str, Any]:
    cleaned = (raw or "").strip()
    m = _FENCED_JSON_RE.search(cleaned)
    candidate_str = m.group(1) if m else cleaned
    if not m:
        start = candidate_str.find("{")
        end = candidate_str.rfind("}")
        if start != -1 and end > start:
            candidate_str = candidate_str[start : end + 1]
    try:
        parsed = json.loads(candidate_str)
    except ValueError as exc:
        raise LlmClientError(f"模型输出未能解析为有效 JSON：{exc}", status_code=502) from exc
    if not isinstance(parsed, dict):
        raise LlmClientError("模型返回的 JSON 根节点必须是对象。", status_code=502)
    return parsed


def _parse_polish_payload(
    raw: str,
    *,
    default_label: str,
    has_label: bool,
) -> tuple[PolishCandidate, PolishCandidate]:
    data = _extract_json_object(raw)

    def read_variant(
        key: str,
        variant: Literal["conservative", "impactful"],
        title: str,
    ) -> PolishCandidate:
        block = data.get(key)
        if not isinstance(block, dict):
            raise LlmClientError(f"模型返回缺少 {key} 候选版本。", status_code=502)
        text = str(block.get("text") or "").strip()
        if not text:
            raise LlmClientError(f"模型返回的 {key}.text 为空。", status_code=502)
        raw_label = block.get("label")
        label = (
            str(raw_label).strip()
            if has_label and isinstance(raw_label, str)
            else (default_label if has_label else "")
        )
        rationale = str(block.get("rationale") or "").strip()
        return PolishCandidate(
            variant=variant,
            title=title,
            label=label,
            text=text,
            rationale=rationale,
        )

    conservative = read_variant("conservative", "conservative", "稳妥版")
    impactful = read_variant("impactful", "impactful", "进取版")
    return conservative, impactful


def _build_polish_messages(
    *,
    resume: ResumeRecord,
    node: NodeContext,
    claim: Optional[ClaimRecord],
    instruction: str,
    redactor: Optional[PiiRedactor],
    retry_violations: Optional[list[str]] = None,
) -> list[dict[str, str]]:
    def clean(val: str) -> str:
        return redactor.redact(val) if redactor else val

    audience_hint = _AUDIENCE_HINTS.get(resume.audience, _AUDIENCE_HINTS["general"])
    claim_block = "（当前条目未绑定事实账本 Claim，请严格仅基于原文改写，禁止新增任何数字、百分比、规模或未提及的技术细节。）"
    if claim is not None:
        details = claim.interview_details
        extra_bits: list[str] = []
        if details.decisions:
            extra_bits.append("关键决策：" + "；".join(details.decisions))
        if details.verification:
            extra_bits.append("验证方式：" + "；".join(details.verification))
        if details.result:
            extra_bits.append("验证结果：" + details.result)
        claim_block = (
            f"Claim ID：{claim.id}（状态：{claim.verification_status}，责任级别：{claim.responsibility_level}）\n"
            f"源事实：{clean(claim.source_fact)}\n"
            f"候选口径：{clean(claim.candidate_wording)}\n"
            f"责任边界：{clean(claim.boundary)}\n"
            + ("\n".join(clean(b) for b in extra_bits) if extra_bits else "")
        )

    system_prompt = (
        "你是 Resume_Workbench 的资深中文简历审稿编辑。你的任务是根据用户的修改意见与已核验事实，对单条简历文本输出「稳妥版」和「进取版」两个改写候选。\n"
        "必须严格遵守以下硬规则：\n"
        "1. 绝对禁止捏造任何未在原文、绑定 Claim 事实或用户意见中出现的数字、百分比、延迟、QPS、样本量、时间或头衔。\n"
        "2. 严格遵守责任边界，不把「参与 / 负责模块」夸大为「主导架构 / 全权负责」。\n"
        "3. 保留简洁高密度中文简历语体，可适度使用受限行内标记：**重点加粗** 与 `技术栈/代码词`，不要输出多余标题、列表符号或 Markdown 代码块包裹正文。\n"
        "4. 若原文有前缀标签（如「检索链路：」），label 保持带中文冒号的简短标签（2~5字），若 has_label=false 则 label 输出空字符串。\n"
        "5. 仅输出合法 JSON 对象，格式严格如下：\n"
        '{"conservative":{"label":"...","text":"...","rationale":"简述改动原因（20~50字）"},'
        '"impactful":{"label":"...","text":"...","rationale":"简述改动原因（20~50字）"}}'
    )

    user_prompt = (
        f"目标岗位：{clean(resume.target_role or resume.content.profile.target_role or '未指定')}\n"
        f"受众策略：{audience_hint}\n"
        f"所属模块：{node.section_title} / {clean(node.item_title)}\n"
        f"has_label：{'true' if node.has_label else 'false'}\n"
        f"当前前缀标签：{clean(node.label) or '（无）'}\n"
        f"当前正文：{clean(node.text)}\n\n"
        f"用户修改意见 / 批注：\n{clean(instruction)}\n\n"
        f"关联事实证据：\n{claim_block}"
    )

    messages: list[dict[str, str]] = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]

    if retry_violations:
        messages.append(
            {
                "role": "user",
                "content": (
                    f"【确定性审核未通过】你上一版输出引入了源事实与原文中未出现的数值/指标：{', '.join(retry_violations)}。"
                    "请立刻删除这些无来源数字，严格只保留原文、Claim 源事实或用户意见里明确出现的数值，并重新按要求输出纯 JSON。"
                ),
            }
        )
    return messages


def format_sse_event(event: str, data: dict[str, Any]) -> str:
    payload = json.dumps(data, ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


async def stream_polish_comment(
    *,
    llm_config: LlmRuntimeConfig,
    resume: ResumeRecord,
    node_id: str,
    claim: Optional[ClaimRecord],
    comment: Optional[ResumeCommentRecord],
    instruction: str,
    override_label: Optional[str] = None,
    override_text: Optional[str] = None,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> AsyncIterator[str]:
    """Run stateful anti-fabrication comment polish pipeline and stream SSE events."""
    yield format_sse_event(
        "stage",
        {"stage": "load_context", "label": "加载节点原文、事实证据与隐私脱敏规则"},
    )

    node = extract_node_context(
        resume.content,
        node_id,
        override_label=override_label,
        override_text=override_text,
        override_claim_id=claim.id if claim else None,
    )
    if node is None or not node.editable:
        yield format_sse_event(
            "error",
            {"message": f"节点 {node_id} 不存在或不支持直接文本改写（例如组合标题行）。"},
        )
        return

    effective_instruction = (instruction or "").strip()
    if not effective_instruction and comment is not None:
        effective_instruction = comment.body.strip()
    if not effective_instruction:
        effective_instruction = "在不捏造任何事实和指标的前提下，优化表达精炼度与岗位匹配度。"

    redactor = PiiRedactor.from_profile(resume.content.profile) if llm_config.redact_pii else None

    allowed_sources: list[str] = [
        f"{node.label}{node.text}",
        effective_instruction,
    ]
    if claim is not None:
        allowed_sources.extend(
            [
                claim.source_fact,
                claim.candidate_wording,
                claim.interview_details.result or "",
            ]
        )

    retry_violations: Optional[list[str]] = None
    retries_used = 0
    final_candidates: list[PolishCandidate] = []

    for attempt in range(_MAX_AUDIT_RETRIES + 1):
        stage_label = (
            f"调用模型生成稳妥版 / 进取版（{llm_config.model or '未配置模型'}）"
            if attempt == 0
            else f"正在重新生成并剔除未核实数值（第 {attempt}/{_MAX_AUDIT_RETRIES} 次重试）"
        )
        yield format_sse_event(
            "stage",
            {"stage": "generating", "attempt": attempt + 1, "label": stage_label},
        )

        messages = _build_polish_messages(
            resume=resume,
            node=node,
            claim=claim,
            instruction=effective_instruction,
            redactor=redactor,
            retry_violations=retry_violations,
        )
        try:
            raw_reply = await chat_completion(
                llm_config,
                messages,
                temperature=0.35 if attempt == 0 else 0.15,
                max_tokens=1400,
                transport=transport,
            )
            conservative, impactful = _parse_polish_payload(
                raw_reply,
                default_label=node.label,
                has_label=node.has_label,
            )
        except LlmClientError as exc:
            yield format_sse_event("error", {"message": exc.message, "status": exc.status_code})
            return

        yield format_sse_event(
            "stage",
            {"stage": "auditing", "attempt": attempt + 1, "label": "执行确定性数字防捏造审核"},
        )

        # Restore PII before auditing against original text so legitimate profile tokens don't drift.
        candidates = [conservative, impactful]
        combined_drift: list[str] = []
        for cand in candidates:
            if redactor is not None:
                cand.label = redactor.restore(cand.label)
                cand.text = redactor.restore(cand.text)
                cand.rationale = redactor.restore(cand.rationale)
            drifted = audit_candidate_metrics(f"{cand.label}{cand.text}", allowed_sources)
            cand.drifted_metrics = drifted
            cand.passed_audit = len(drifted) == 0
            for tok in drifted:
                if tok not in combined_drift:
                    combined_drift.append(tok)

        final_candidates = candidates
        if not combined_drift:
            break

        if attempt < _MAX_AUDIT_RETRIES:
            retries_used = attempt + 1
            retry_violations = combined_drift
            yield format_sse_event(
                "warning",
                {
                    "code": "NUMERIC_FABRICATION_RETRY",
                    "drifted_metrics": combined_drift,
                    "attempt": attempt + 1,
                    "max_retries": _MAX_AUDIT_RETRIES,
                    "message": (
                        f"确定性校验发现疑似无来源数值（{', '.join(combined_drift)}），"
                        f"已自动打回模型重写（第 {attempt + 1}/{_MAX_AUDIT_RETRIES} 次）。"
                    ),
                },
            )
        else:
            yield format_sse_event(
                "warning",
                {
                    "code": "NUMERIC_FABRICATION_REMAINING",
                    "drifted_metrics": combined_drift,
                    "message": (
                        f"重试后仍包含未在源事实中出现的数值（{', '.join(combined_drift)}），"
                        "请人工核实后再决定是否采纳。"
                    ),
                },
            )

    result = PolishResult(
        node_id=node.node_id,
        original_label=node.label,
        original_text=node.text,
        has_label=node.has_label,
        claim_id=claim.id if claim else node.claim_id,
        redacted_pii=bool(llm_config.redact_pii),
        retries_used=retries_used,
        model=llm_config.model,
        candidates=final_candidates,
    )
    yield format_sse_event("result", result.model_dump(mode="json"))
    yield format_sse_event("done", {"ok": True})
