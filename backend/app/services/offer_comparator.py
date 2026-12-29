from __future__ import annotations

from app.schemas.applications import (
    OFFER_DIMENSION_KEYS,
    OFFER_DIMENSION_LABELS,
    ApplicationRecord,
    OfferCompareEntry,
    OfferCompareResponse,
    OfferDimensionBreakdown,
    OfferDimensionEntry,
    OfferDimensionKey,
    OfferTradeoffItem,
    PendingConfirmationItem,
)

_CLOSE_MARGIN_THRESHOLD = 0.35


def compare_offers(
    offers: list[ApplicationRecord],
    raw_weights: dict[OfferDimensionKey, float],
) -> OfferCompareResponse:
    """Deterministic ASu /offer multi-Offer comparison engine.

    Enforces ASu fact boundaries:
    - Missing dimensions (score is None) are NEVER treated as 0 or 3; they are excluded
      from the weighted denominator and reported explicitly in pending_confirmations.
    - User weights are normalized transparently to 100% across active weights (> 0).
    - Close margins (< 0.35 on 1-5 scale) or missing high-weight dimensions trigger an
      explicit `insufficient_or_close` status instead of an absolute recommendation.
    """
    cleaned_weights: dict[OfferDimensionKey, float] = {
        key: max(0.0, float(raw_weights.get(key, 0.0))) for key in OFFER_DIMENSION_KEYS
    }
    raw_sum = sum(cleaned_weights.values())
    if raw_sum <= 0:
        cleaned_weights = {key: 20.0 for key in OFFER_DIMENSION_KEYS}
        raw_sum = 100.0
        weight_note = "所有权重为 0，已回退为五维度均等权重（各 20%）。"
    elif abs(raw_sum - 100.0) > 0.01:
        weight_note = f"原始权重之和为 {raw_sum:.1f}，已按比例透明归一化至 100%。"
    else:
        weight_note = "已按你设定的 100% 权重计算，仅对已确认维度求加权平均。"

    normalized: dict[OfferDimensionKey, float] = {
        key: round((cleaned_weights[key] / raw_sum) * 100.0, 2)
        for key in OFFER_DIMENSION_KEYS
    }

    entries: list[OfferCompareEntry] = []
    pending_items: list[PendingConfirmationItem] = []

    for app in offers:
        details = app.offer_details
        dims = details.dimensions or {}
        covered_dims: list[OfferDimensionKey] = []
        missing_dims: list[OfferDimensionKey] = []
        breakdown: list[OfferDimensionBreakdown] = []

        weighted_numerator = 0.0
        covered_weight = 0.0

        for key in OFFER_DIMENSION_KEYS:
            label = OFFER_DIMENSION_LABELS[key]
            w_pct = normalized[key]
            dim_entry = dims.get(key) or OfferDimensionEntry()
            warning = ""

            if dim_entry.score is not None:
                if not dim_entry.evidence.strip():
                    warning = "已打分但缺少来源依据，建议补充 Offer 原文或 HR 回复记录。"
                if w_pct > 0:
                    covered_dims.append(key)
                    weighted_numerator += w_pct * float(dim_entry.score)
                    covered_weight += w_pct
            else:
                if w_pct > 0:
                    missing_dims.append(key)
                    pending_items.append(
                        PendingConfirmationItem(
                            application_id=app.id,
                            company=app.company,
                            dimension=key,
                            dimension_label=label,
                            weight_pct=w_pct,
                            question=(
                                dim_entry.pending_question.strip()
                                or f"向 {app.company} HR / 面试官核实「{label}」具体事实"
                            ),
                            impact_note=f"该维度权重占 {w_pct:.0f}%，当前已排除出加权分母，补齐后可能影响排序。",
                        )
                    )

            breakdown.append(
                OfferDimensionBreakdown(
                    dimension=key,
                    label=label,
                    weight_pct=w_pct,
                    fact=dim_entry.fact,
                    score=dim_entry.score,
                    evidence=dim_entry.evidence,
                    pending_question=dim_entry.pending_question,
                    warning=warning,
                )
            )

        weighted_score = (
            round(weighted_numerator / covered_weight, 2)
            if covered_weight > 0
            else None
        )

        entries.append(
            OfferCompareEntry(
                application_id=app.id,
                company=app.company,
                role=app.role,
                city=details.city,
                deadline=details.deadline,
                compensation_summary=details.compensation_summary,
                weighted_score=weighted_score,
                covered_dimensions=covered_dims,
                missing_dimensions=missing_dims,
                covered_weight_pct=round(covered_weight, 1),
                breakdown=breakdown,
                uncertainties=list(details.uncertainties),
                negotiation_points=list(details.negotiation_points),
            )
        )

    # Sort descending by weighted_score (None last)
    sorted_entries = sorted(
        entries,
        key=lambda e: (e.weighted_score is not None, e.weighted_score or -1.0),
        reverse=True,
    )

    # Build "选 A 放弃什么" tradeoffs
    tradeoffs: list[OfferTradeoffItem] = []
    for chosen in sorted_entries:
        chosen_scores = {b.dimension: b for b in chosen.breakdown}
        kept: list[str] = []
        given_up: list[str] = []

        for other in sorted_entries:
            if other.application_id == chosen.application_id:
                continue
            other_scores = {b.dimension: b for b in other.breakdown}
            for key in OFFER_DIMENSION_KEYS:
                cb = chosen_scores[key]
                ob = other_scores[key]
                if cb.score is not None and ob.score is not None:
                    if cb.score > ob.score:
                        kept.append(
                            f"{cb.label}优于 {other.company}（{cb.score} vs {ob.score}）：{cb.fact or '已确认优势'}"
                        )
                    elif ob.score > cb.score:
                        given_up.append(
                            f"放弃 {other.company} 的{ob.label}优势（{ob.score} vs {cb.score}）：{ob.fact or '对方已确认优势'}"
                        )
                elif cb.score is None and ob.score is not None and ob.score >= 4:
                    given_up.append(
                        f"放弃 {other.company} 已确认的{ob.label}高分（{ob.score} 分，而 {chosen.company} 该项待确认）：{ob.fact or '对方已核实'}"
                    )

        tradeoffs.append(
            OfferTradeoffItem(
                chosen_id=chosen.application_id,
                chosen_label=f"{chosen.company} · {chosen.role}",
                kept_advantages=kept or ["各维度与备选方案持平或尚未补全评分依据"],
                given_up=given_up or ["在当前已确认维度上未发现明显劣势（仍需关注下方待确认项）"],
            )
        )

    # Ranking confidence assessment
    scored_entries = [e for e in sorted_entries if e.weighted_score is not None]
    if len(scored_entries) < 2:
        ranking_status = "insufficient_or_close"
        ranking_summary = "已评分的 Offer 不足 2 个，当前无法进行有效加权排序，请先补齐各维度已确认事实与 1–5 评分。"
    else:
        top1, top2 = scored_entries[0], scored_entries[1]
        assert top1.weighted_score is not None and top2.weighted_score is not None
        diff = round(top1.weighted_score - top2.weighted_score, 2)
        if diff < _CLOSE_MARGIN_THRESHOLD:
            ranking_status = "insufficient_or_close"
            ranking_summary = (
                f"{top1.company}（{top1.weighted_score:.2f}，覆盖权重 {top1.covered_weight_pct:.0f}%）与 "
                f"{top2.company}（{top2.weighted_score:.2f}，覆盖权重 {top2.covered_weight_pct:.0f}%）"
                f"分差仅 {diff:.2f}（不足一档），在当前信息下无法拉开显著差距，建议优先核实待确认项并对照下方放弃清单权衡。"
            )
        elif pending_items:
            ranking_status = "ranked"
            ranking_summary = (
                f"按当前已确认维度，{top1.company} 暂居首位（{top1.weighted_score:.2f}，覆盖权重 {top1.covered_weight_pct:.0f}%），"
                f"领先 {top2.company}（{top2.weighted_score:.2f}）{diff:.2f} 分；但仍有 {len(pending_items)} 项关键维度待确认，请核实后再做最终答复。"
            )
        else:
            ranking_status = "ranked"
            ranking_summary = (
                f"五维度事实已齐全：{top1.company} 加权得分 {top1.weighted_score:.2f}，"
                f"领先 {top2.company}（{top2.weighted_score:.2f}）{diff:.2f} 分；请结合下方「放弃清单」与不确定因素做最终取舍。"
            )

    return OfferCompareResponse(
        scale_note="统一 1–5 分尺度（5 明显优于 / 4 高于预期 / 3 符合预期 / 2 低于预期 / 1 触碰底线）；待确认项绝不按 0 分混算。",
        normalized_weights=normalized,
        weight_note=weight_note,
        ranking_status=ranking_status,
        ranking_summary=ranking_summary,
        offers=sorted_entries,
        pending_confirmations=pending_items,
        tradeoffs=tradeoffs,
    )
