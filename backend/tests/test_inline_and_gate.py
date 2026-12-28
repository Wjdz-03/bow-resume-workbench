from app.schemas.claims import ClaimRecord, ClaimSource, InterviewDetails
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
from app.services.gate_validator import evaluate_resume_gates, validate_claim_ledger_dict
from app.services.inline_markup import extract_links, parse_inline, render_inline_html


def _make_claim(
    claim_id: str = "claim-001",
    *,
    source_fact: str = "搭建异步解析流水线，P95 延迟从 1.8s 降至 650ms，沉淀 3 项回归用例。",
    candidate_wording: str = "构建异步解析链路，将 P95 延迟由 1.8s 降至 650ms。",
    status: str = "已确认",
    sources: list[ClaimSource] | None = None,
    last_verified: str | None = "2026-12-01",
) -> ClaimRecord:
    return ClaimRecord(
        id=claim_id,
        category="项目",
        tags=["rag"],
        source_fact=source_fact,
        candidate_wording=candidate_wording,
        sources=(
            sources
            if sources is not None
            else [ClaimSource(type="repo", location="https://example.com/org/repo", public=True)]
        ),
        responsibility_level="负责模块",
        verification_status=status,
        allowed_uses=["简历"],
        interview_details=InterviewDetails(
            decisions=["采用异步队列"],
            difficulties=["解析超时重试"],
            verification=["压测记录"],
            result="稳定运行",
        ),
        boundary="仅负责解析与编排模块。",
        risk_notes=[],
        last_verified=last_verified,
    )


def _make_valid_ledger_dict() -> dict:
    return {
        "schema_version": 1,
        "profile": {
            "candidate_id": "cand-demo-01",
            "target_roles": ["AI 应用开发工程师"],
            "updated_at": "2026-12-01",
        },
        "claims": [
            {
                "id": "claim-001",
                "source_fact": "实现混合检索并完成回归测试。",
                "candidate_wording": "落地混合检索流水线并完成回归测试。",
                "sources": [
                    {
                        "type": "pull_request",
                        "location": "https://example.com/repo/pull/1",
                        "public": True,
                        "note": "示例来源",
                    }
                ],
                "responsibility_level": "负责模块",
                "verification_status": "已确认",
                "allowed_uses": ["简历", "面试"],
                "interview_details": {
                    "decisions": ["双路召回融合"],
                    "difficulties": ["长文档切分"],
                    "verification": ["对比评测集"],
                    "result": "PR 已合并",
                },
                "boundary": "仅负责检索模块。",
                "risk_notes": [],
                "last_verified": "2026-12-01",
            }
        ],
    }


def _make_base_resume(**overrides) -> ResumeRecord:
    content = overrides.pop(
        "content",
        CanonicalResumeContent(
            profile=ProfileInfo(name="林知远", target_role="AI 应用开发工程师"),
            education=[
                EducationItem(
                    id="edu-1",
                    school="示例大学",
                    major_degree="软件工程 · 硕士",
                    dates="2024.09 - 2027.06",
                )
            ],
            experience=[
                ExperienceItem(
                    id="exp-1",
                    organization="示例科技",
                    role="AI 工程实习生",
                    dates="2025.07 - 2025.11",
                    sub_projects=[
                        SubProjectItem(
                            id="sub-1",
                            name="文档解析服务",
                            bullets=[
                                BulletItem(
                                    id="sb-1",
                                    label="性能：",
                                    text="将 P95 延迟从 1.8s 降至 650ms。",
                                    claim_id="claim-001",
                                )
                            ],
                        )
                    ],
                )
            ],
            projects=[
                ProjectItem(
                    id="proj-1",
                    name="示例智能检索平台",
                    dates="2025.01 - 2025.06",
                    bullets=[
                        BulletItem(
                            id="pb-1",
                            text="完成 3 项回归用例并输出评测报告。",
                            claim_id="claim-001",
                        )
                    ],
                )
            ],
            skills=[SkillItem(id="sk-1", label="语言：", text="Python、SQL")],
            school=[SchoolItem(id="sc-1", text="示例奖学金")],
            self_evaluation=[SelfEvaluationItem(id="se-1", text="重视工程验证")],
        ),
    )
    return ResumeRecord(
        id=overrides.pop("id", "res-1"),
        title=overrides.pop("title", "主简历"),
        target_role=overrides.pop("target_role", "AI 应用开发工程师"),
        content=content,
        **overrides,
    )


# --- Inline markup tests ---


def test_parse_inline_and_render_html_supports_bold_code_link_and_bare_url():
    raw = (
        "使用 **FastAPI** 与 `LangGraph` 构建，参见 "
        "[示例仓库](https://example.com/repo) 或 https://example.com/docs。"
    )
    tokens = parse_inline(raw)
    assert any(t.kind == "bold" and t.text == "FastAPI" for t in tokens)
    assert any(t.kind == "code" and t.text == "LangGraph" for t in tokens)
    assert any(
        t.kind == "link" and t.text == "示例仓库" and t.url == "https://example.com/repo"
        for t in tokens
    )
    assert any(
        t.kind == "link" and t.url == "https://example.com/docs" for t in tokens
    )

    rendered = render_inline_html(raw)
    assert "<strong>FastAPI</strong>" in rendered
    assert '<span class="code">LangGraph</span>' in rendered
    assert 'href="https://example.com/repo"' in rendered
    assert 'href="https://example.com/docs"' in rendered
    assert "docs。</a>" not in rendered

    links = extract_links(raw)
    assert len(links) == 2
    assert links[0].label == "示例仓库"
    assert links[0].is_bare is False
    assert links[1].url == "https://example.com/docs"
    assert links[1].is_bare is True


def test_render_inline_html_escapes_xss_and_rejects_javascript_links():
    raw = '<script>alert(1)</script> [恶意链接](javascript:alert(1)) [data](data:text/html,hi)'
    rendered = render_inline_html(raw)
    assert "<script>" not in rendered
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in rendered
    assert "<a " not in rendered
    assert 'href="javascript:' not in rendered
    assert 'href="data:' not in rendered
    assert extract_links(raw) == []


def test_parse_inline_degrades_unclosed_markers_to_plain_text():
    raw = "未闭合 **加粗 与 `代码 与 [链接](https://example.com"
    tokens = parse_inline(raw)
    assert all(t.kind == "text" for t in tokens)
    assert "".join(t.text for t in tokens) == raw

    rendered = render_inline_html(raw)
    assert "<strong>" not in rendered
    assert "<span class=" not in rendered
    assert "<a " not in rendered


def test_parse_inline_keeps_markers_inside_code_literal():
    raw = "命令 `**not_bold** https://example.com/x` 已记录"
    tokens = parse_inline(raw)
    assert [t.kind for t in tokens] == ["text", "code", "text"]
    assert tokens[1].text == "**not_bold** https://example.com/x"
    assert extract_links(raw) == []


# --- Claim ledger validator tests ---


def test_validate_claim_ledger_dict_accepts_valid_and_rejects_invalid():
    valid = _make_valid_ledger_dict()
    assert validate_claim_ledger_dict(valid) == []

    # Duplicate IDs
    dup = _make_valid_ledger_dict()
    dup["claims"].append(dict(dup["claims"][0]))
    dup_errors = validate_claim_ledger_dict(dup)
    assert any("重复" in err for err in dup_errors)

    # Bad date
    bad_date = _make_valid_ledger_dict()
    bad_date["profile"]["updated_at"] = "2026-13-45"
    bad_date["claims"][0]["last_verified"] = "2026/12/01"
    date_errors = validate_claim_ledger_dict(bad_date)
    assert any("profile.updated_at" in err for err in date_errors)
    assert any("last_verified" in err for err in date_errors)

    # Confirmed without sources or last_verified
    no_src = _make_valid_ledger_dict()
    no_src["claims"][0]["sources"] = []
    no_src["claims"][0]["last_verified"] = None
    src_errors = validate_claim_ledger_dict(no_src)
    assert any("sources" in err for err in src_errors)
    assert any("last_verified" in err for err in src_errors)

    # Bad schema version & bad enums
    bad_schema = _make_valid_ledger_dict()
    bad_schema["schema_version"] = 2
    bad_schema["claims"][0]["verification_status"] = "未知状态"
    bad_schema["claims"][0]["responsibility_level"] = "未知职责"
    schema_errors = validate_claim_ledger_dict(bad_schema)
    assert any("schema_version" in err for err in schema_errors)
    assert any("verification_status" in err for err in schema_errors)
    assert any("responsibility_level" in err for err in schema_errors)


# --- Gate validator tests (all 7 codes) ---


def test_gate_passes_clean_resume():
    resume = _make_base_resume()
    report = evaluate_resume_gates(resume, {"claim-001": _make_claim()})
    assert report.can_export_final is True
    assert report.blocker_count == 0
    assert report.warning_count == 0
    assert report.issues == []


def test_gate_flags_unconfirmed_claim_and_missing_claim_as_blocker():
    resume = _make_base_resume()
    resume.content.projects[0].bullets[0].claim_id = "claim-missing"
    resume.content.skills[0].claim_id = "claim-pending"
    claims = {
        "claim-001": _make_claim(),
        "claim-pending": _make_claim("claim-pending", status="待确认", last_verified=None, sources=[]),
    }
    report = evaluate_resume_gates(resume, claims)
    unconfirmed = [i for i in report.issues if i.code == "UNCONFIRMED_CLAIM"]
    assert len(unconfirmed) == 2
    assert all(i.severity == "blocker" for i in unconfirmed)
    assert report.can_export_final is False


def test_gate_flags_placeholder_text_as_blocker():
    resume = _make_base_resume()
    resume.content.experience[0].dates = "YYYY.MM - 20XX.MM"
    resume.content.projects[0].bullets[0].text = "【待补：具体指标】"
    resume.content.self_evaluation[0].text = "示例描述虚构示例"
    report = evaluate_resume_gates(resume, {"claim-001": _make_claim()})
    placeholders = [i for i in report.issues if i.code == "PLACEHOLDER_TEXT"]
    assert len(placeholders) >= 3
    assert all(i.severity == "blocker" for i in placeholders)
    assert report.can_export_final is False


def test_gate_flags_unbound_bullet_warning_vs_strict_blocker():
    resume = _make_base_resume()
    resume.content.experience[0].sub_projects[0].bullets.append(
        BulletItem(id="sb-2", text="未绑定主张的经历要点。", claim_id=None)
    )
    resume.content.projects[0].bullets.append(
        BulletItem(id="pb-2", text="未绑定主张的项目要点。", claim_id=None)
    )
    claims = {"claim-001": _make_claim()}

    normal = evaluate_resume_gates(resume, claims, strict_evidence=False)
    unbound_normal = [i for i in normal.issues if i.code == "UNBOUND_BULLET"]
    assert len(unbound_normal) == 2
    assert all(i.severity == "warning" for i in unbound_normal)
    assert normal.can_export_final is True

    strict = evaluate_resume_gates(resume, claims, strict_evidence=True)
    unbound_strict = [i for i in strict.issues if i.code == "UNBOUND_BULLET"]
    assert len(unbound_strict) == 2
    assert all(i.severity == "blocker" for i in unbound_strict)
    assert strict.can_export_final is False


def test_gate_flags_numeric_drift_warning():
    resume = _make_base_resume()
    resume.content.experience[0].sub_projects[0].bullets[0].text = (
        "将 P95 延迟从 1.8s 降至 420ms，命中率提升 35%，于 2025.08 落地。"
    )
    report = evaluate_resume_gates(resume, {"claim-001": _make_claim()})
    drift = [i for i in report.issues if i.code == "NUMERIC_DRIFT"]
    assert len(drift) == 1
    assert drift[0].severity == "warning"
    assert "420ms" in drift[0].message
    assert "35%" in drift[0].message
    assert "2025" not in drift[0].message
    assert report.can_export_final is True


def test_gate_flags_weak_link_label_and_tracking_param_url():
    resume = _make_base_resume()
    resume.content.projects[0].url = "https://example.com/demo?utm_source=resume"
    resume.content.projects[0].bullets[0].text = (
        "详见 [点击查看](https://example.com/a?fbclid=123) 与 [REPO](https://example.com/r) "
        "和 [示例检索平台源码](https://example.com/clean?spm=abc)"
    )
    report = evaluate_resume_gates(resume, {"claim-001": _make_claim()})
    weak = [i for i in report.issues if i.code == "WEAK_LINK_LABEL"]
    tracking = [i for i in report.issues if i.code == "TRACKING_PARAM_URL"]
    assert len(weak) == 2
    assert all(i.severity == "warning" for i in weak)
    assert len(tracking) == 3
    assert all(i.severity == "warning" for i in tracking)


def test_gate_flags_paired_mismatch_for_dates_and_role():
    main_resume = _make_base_resume(id="res-hr", audience="hr")
    paired = _make_base_resume(id="res-tech", audience="tech")
    paired.content.experience[0].role = "后端开发实习生"
    paired.content.experience[0].dates = "2025.06 - 2025.12"
    paired.content.projects[0].dates = "2025.02 - 2025.06"

    report = evaluate_resume_gates(
        main_resume,
        {"claim-001": _make_claim()},
        paired_resume=paired,
    )
    mismatches = [i for i in report.issues if i.code == "PAIRED_MISMATCH"]
    assert len(mismatches) >= 2
    assert all(i.severity == "warning" for i in mismatches)
    combined = "\n".join(i.message for i in mismatches)
    assert "role" in combined.lower() or "角色" in combined or "岗位" in combined
    assert "date" in combined.lower() or "时间" in combined


def test_parse_inline_and_gate_handle_cjk_adjacent_bare_urls():
    clean_raw = "详见https://example.com/repo。"
    clean_links = extract_links(clean_raw)
    assert len(clean_links) == 1
    assert clean_links[0].url == "https://example.com/repo"
    assert clean_links[0].is_bare is True
    assert 'href="https://example.com/repo"' in render_inline_html(clean_raw)

    assert extract_links("foohttps://example.com/repo") == []

    tracked_raw = "详见https://example.com/repo?utm_source=abc，完成检索验证。"
    tracked_links = extract_links(tracked_raw)
    assert len(tracked_links) == 1
    assert tracked_links[0].url == "https://example.com/repo?utm_source=abc"

    resume = _make_base_resume()
    resume.content.projects[0].bullets[0].text = tracked_raw
    report = evaluate_resume_gates(resume, {"claim-001": _make_claim()})
    tracking = [i for i in report.issues if i.code == "TRACKING_PARAM_URL"]
    assert len(tracking) == 1
    assert tracking[0].severity == "warning"


def test_gate_numeric_drift_preserves_chinese_metrics_after_bare_url():
    resume = _make_base_resume()
    resume.content.projects[0].bullets[0].text = (
        "详见 https://example.com/repo?v=9，延迟降低50%。"
    )
    report = evaluate_resume_gates(resume, {"claim-001": _make_claim()})
    drift = [i for i in report.issues if i.code == "NUMERIC_DRIFT"]
    assert len(drift) == 1
    assert drift[0].severity == "warning"
    assert "50%" in drift[0].message
    assert "9" not in drift[0].message


def test_bare_url_stops_at_cjk_punctuation_and_unbalanced_paren():
    cases = [
        ("详见https://example.com/repo延迟降低50%", "https://example.com/repo"),
        ("项目地址：https://example.com/repo：延迟降低50%", "https://example.com/repo"),
        ("(https://example.com/repo)延迟降低50%", "https://example.com/repo"),
    ]
    for raw, expected_url in cases:
        links = extract_links(raw)
        assert len(links) == 1, raw
        assert links[0].url == expected_url, raw
        assert links[0].is_bare is True, raw

        resume = _make_base_resume()
        resume.content.projects[0].bullets[0].text = raw
        report = evaluate_resume_gates(resume, {"claim-001": _make_claim()})
        drift = [i for i in report.issues if i.code == "NUMERIC_DRIFT"]
        assert len(drift) == 1, raw
        assert drift[0].severity == "warning", raw
        assert "50%" in drift[0].message, raw
