from __future__ import annotations

from pathlib import Path
import pytest

from app.db.connection import DatabaseManager
from app.db.repositories.interviews import InterviewSessionRepository
from app.db.repositories.resumes import ResumeRepository
from app.schemas.interviews import (
    ActiveInterviewQuestion,
    ClaimAssessment,
    InterviewContract,
    InterviewReviewReport,
    InterviewSessionRecord,
    InterviewTurn,
    QuestionScoringContract,
)
from app.schemas.resume import CanonicalResumeContent, ResumeRecord


def _seed_resume(db: DatabaseManager, resume_id: str = "res-1") -> ResumeRecord:
    repo = ResumeRepository(db)
    rec = ResumeRecord(
        id=resume_id,
        title="测试简历",
        target_role="AI 应用开发工程师",
        audience="tech",
        content=CanonicalResumeContent(),
    )
    return repo.create(rec)


def test_checkpoints_db_path_and_interview_repository_crud(tmp_path: Path) -> None:
    db = DatabaseManager(tmp_path / "ws")
    db.init_db()
    assert db.checkpoints_db_path == tmp_path / "ws" / "checkpoints.db"

    _seed_resume(db, "res-1")
    repo = InterviewSessionRepository(db)
    assert repo.list_all() == []

    session = InterviewSessionRecord(
        id="int-001",
        resume_id="res-1",
        match_id=None,
        thread_id="thread-int-001",
        mode="grill",
        status="active",
        contract=InterviewContract(
            role="AI 应用开发工程师",
            round="技术面",
            duration_minutes=30,
            question_budget=8,
            max_followups_per_claim=4,
            feedback_policy="immediate",
            hint_policy="on_request",
            claim_queue=["claim-1", "claim-2"],
        ),
        pending_question=ActiveInterviewQuestion(
            question_id="claim-1-01",
            claim_id="claim-1",
            claim_type="Metric",
            angle="指标口径",
            question="简历写 P95 延迟从 1.8s 降到 650ms，请说明优化前后的基线口径和样本量。",
            scoring_contract=QuestionScoringContract(
                intent="核验指标真实性与统计口径",
                required_evidence=["优化前基线", "样本量与评测集"],
                followup_triggers=["只说百分比不说样本量"],
                stop_condition="必要证据已覆盖并完成至多一个反事实追问",
            ),
        ),
        claim_assessments={
            "claim-1": ClaimAssessment(
                claim_id="claim-1",
                claim_type="Metric",
                source_label="P95 延迟 1.8s -> 650ms",
                status="not_covered",
            )
        },
    )

    created = repo.create(session)
    assert created.id == "int-001"
    assert created.created_at
    assert created.pending_question is not None
    assert created.pending_question.question_id == "claim-1-01"

    fetched = repo.get("int-001")
    assert fetched is not None
    assert fetched.thread_id == "thread-int-001"
    assert fetched.contract.feedback_policy == "immediate"
    assert fetched.claim_assessments["claim-1"].status == "not_covered"

    updated = repo.update(
        fetched.model_copy(
            update={
                "status": "completed",
                "pending_question": None,
                "turns": [
                    InterviewTurn(
                        turn_index=1,
                        question_id="claim-1-01",
                        claim_id="claim-1",
                        claim_type="Metric",
                        angle="指标口径",
                        question=fetched.pending_question.question,
                        answer="120 条离线回归集，单卡并发 4 测得。",
                        assessment_status="verified",
                        evidence_found=["给出 120 条样本量与测试环境"],
                        missing=[],
                        contradictions=[],
                        next_action="next_claim",
                        feedback="已给出清晰样本量与口径。",
                    )
                ],
                "claim_assessments": {
                    "claim-1": ClaimAssessment(
                        claim_id="claim-1",
                        claim_type="Metric",
                        source_label="P95 延迟 1.8s -> 650ms",
                        status="verified",
                        evidence_found=["给出 120 条样本量与测试环境"],
                        followup_depth=1,
                        last_question_id="claim-1-01",
                    )
                },
                "review_report": InterviewReviewReport(
                    scope_summary="本轮技术面覆盖 1 条核心指标 Claim。",
                    covered_claim_ids=["claim-1"],
                    uncovered_claim_ids=["claim-2"],
                    verified_items=[],
                    partial_items=[],
                    risk_items=[],
                    priority_actions=["补练 claim-2 故障排查细节"],
                    retry_queue=[],
                ),
            }
        )
    )
    assert updated.status == "completed"
    assert len(updated.turns) == 1
    assert updated.review_report is not None
    assert updated.review_report.covered_claim_ids == ["claim-1"]

    by_resume = repo.list_all(resume_id="res-1")
    assert [s.id for s in by_resume] == ["int-001"]
    assert repo.list_all(resume_id="other") == []

    assert repo.delete("int-001") is True
    assert repo.get("int-001") is None


def _parse_sse_events(raw_text: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in raw_text.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            import json

            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


def _make_test_config(tmp_path: Path):
    from app.config import AppConfig

    env_file = tmp_path / ".env"
    env_file.write_text(
        "LLM_BASE_URL=http://127.0.0.1:3425/v1\n"
        "LLM_API_KEY=sk-test\n"
        "LLM_MODEL=mock-interview-model\n"
        "LLM_REDACT_PII=true\n",
        encoding="utf-8",
    )
    return AppConfig(
        workspace_dir=tmp_path / "workspace",
        demo_workspace_dir=tmp_path / "workspace_demo",
        env_file=env_file,
    )


def _seed_rich_workspace(app) -> tuple[str, str]:
    from app.db.repositories.claims import ClaimRepository
    from app.db.repositories.matches import JobMatchRepository
    from app.schemas.claims import ClaimRecord, ClaimSource
    from app.schemas.matches import HardRequirementItem, JobMatchRecord, MatchMatrixItem
    from app.schemas.resume import (
        BulletItem,
        ProfileInfo,
        ProjectItem,
        ResumeRecord,
    )

    db = app.state.workspace.active_db()
    claim_repo = ClaimRepository(db)
    claim_repo.upsert(
        ClaimRecord(
            id="claim-rag-01",
            category="核心项目",
            tags=["RAG", "检索"],
            source_fact="在 120 条离线回归评测集上将 P95 延迟从 1.8s 降到 650ms，Top-5 命中率 91%。",
            candidate_wording="主导混合检索优化，P95 延迟由 1.8s 降至 650ms，Top-5 命中率 91%。",
            sources=[ClaimSource(type="repo", location="rag-eval-report.md", public=True)],
            responsibility_level="主导方案或交付",
            verification_status="已确认",
            boundary="个人负责检索与重排链路，前端 UI 由同伴配合。",
        )
    )
    claim_repo.upsert(
        ClaimRecord(
            id="claim-queue-02",
            category="工程稳定性",
            tags=["状态机", "幂等"],
            source_fact="设计异步任务状态机与 3 次指数退避重试，12 组故障注入演练重复执行率为 0。",
            candidate_wording="设计异步任务调度状态机，3 次退避重试保证重复执行率为 0。",
            sources=[ClaimSource(type="doc", location="fsm-design.md", public=False)],
            responsibility_level="负责模块",
            verification_status="已确认",
            boundary="个人负责核心状态机，MQ 集群由运维维护。",
        )
    )

    match_repo = JobMatchRepository(db)
    match = match_repo.create(
        JobMatchRecord(
            id="match-01",
            company="星云测试科技",
            role="AI 应用开发工程师",
            jd_text="负责 RAG 检索优化、Agent 工作流编排与异步任务稳定性建设。",
            verdict="建议投递",
            hard_requirements=[
                HardRequirementItem(
                    id="hr-1",
                    requirement="硕士在读或本科以上",
                    status="已满足",
                    evidence="教育经历已匹配",
                )
            ],
            matrix=[
                MatchMatrixItem(
                    id="mx-1",
                    requirement="RAG 检索链路优化与评测",
                    importance="核心必备",
                    status="已匹配",
                    claim_ids=["claim-rag-01"],
                    evidence="claim-rag-01",
                ),
                MatchMatrixItem(
                    id="mx-2",
                    requirement="异步任务高可用与幂等设计",
                    importance="核心必备",
                    status="表达缺口",
                    claim_ids=["claim-queue-02"],
                    evidence="claim-queue-02",
                ),
            ],
        )
    )

    resume_repo = ResumeRepository(db)
    resume = resume_repo.create(
        ResumeRecord(
            id="res-rich-1",
            title="林测试 · AI 工程简历",
            target_role="AI 应用开发工程师",
            audience="tech",
            match_id=match.id,
            content=CanonicalResumeContent(
                profile=ProfileInfo(
                    name="林测试",
                    phone="13800138000",
                    email="lintest@example.com",
                    target_role="AI 应用开发工程师",
                ),
                projects=[
                    ProjectItem(
                        id="proj-1",
                        name="智能检索平台",
                        bullets=[
                            BulletItem(
                                id="pb-1",
                                label="检索优化：",
                                text="主导混合检索优化，P95 延迟由 1.8s 降至 650ms。",
                                claim_id="claim-rag-01",
                            ),
                            BulletItem(
                                id="pb-2",
                                label="异步状态机：",
                                text="设计异步任务状态机，3 次退避重试保证重复执行率为 0。",
                                claim_id="claim-queue-02",
                            ),
                        ],
                    )
                ],
            ),
        )
    )
    return resume.id, match.id


def test_predict_mode_sse_sanitizes_hallucinated_claim_ids(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import json
    from fastapi.testclient import TestClient
    from app.main import create_app
    from app.services import interview_graph

    async def fake_chat(cfg, messages, **kwargs):
        return json.dumps(
            {
                "jd_matrix": [
                    {
                        "capability": "RAG 混合检索与评测",
                        "resume_evidence": "claim-rag-01",
                        "status": "有证据",
                        "interview_action": "深挖基线口径与重排取舍",
                    },
                    {
                        "capability": "分布式任务幂等",
                        "resume_evidence": "claim-queue-02",
                        "status": "部分证据",
                        "interview_action": "追问故障注入与幂等键设计",
                    },
                ],
                "predicted_questions": [
                    {
                        "id": "pq-1",
                        "claim_id": "claim-rag-01",
                        "claim_type": "Metric",
                        "priority": "high",
                        "question": "你的 P95 延迟 1.8s 降到 650ms 是如何测量基线的？",
                        "source": "智能检索平台 · 检索优化",
                        "intent": "验证指标口径与归因",
                        "must_cover": ["基线环境", "样本集规模", "关键瓶颈定位"],
                        "followup": "如果并发翻倍到 20 QPS，最先出现什么瓶颈？",
                    },
                    {
                        "id": "pq-2",
                        "claim_id": "fake-claim-999",
                        "claim_type": "Architecture",
                        "priority": "pressure",
                        "question": "如果幂等表写入成功但回调超时，状态机怎么恢复？",
                        "source": "异步状态机",
                        "intent": "验证异常与回滚边界",
                        "must_cover": ["幂等键", "补偿扫描"],
                        "followup": "会不会产生幽灵任务？",
                    },
                ],
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr(interview_graph, "chat_completion", fake_chat)

    cfg = _make_test_config(tmp_path)
    app = create_app(config=cfg)
    resume_id, match_id = _seed_rich_workspace(app)
    client = TestClient(app)

    resp = client.post(
        "/api/ai/interview/start",
        json={
            "resume_id": resume_id,
            "match_id": match_id,
            "mode": "predict",
            "round": "技术面",
        },
    )
    assert resp.status_code == 200
    events = _parse_sse_events(resp.text)
    final_events = [data for name, data in events if name == "final"]
    assert len(final_events) == 1
    session = final_events[0]["session"]
    assert session["mode"] == "predict"
    assert session["status"] == "completed"
    assert len(session["jd_matrix"]) == 2
    assert len(session["predicted_questions"]) == 2
    # Hallucinated claim ID must be sanitized to a valid claim ID in session
    valid_ids = set(session["claim_assessments"].keys())
    for q in session["predicted_questions"]:
        assert q["claim_id"] in valid_ids


def test_grill_langgraph_checkpoint_survives_server_restart_retry_and_push_comment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import json
    from fastapi.testclient import TestClient
    from app.main import create_app
    from app.services import interview_graph

    call_log: list[str] = []

    async def fake_chat(cfg, messages, **kwargs):
        sys_msg = messages[0]["content"]
        call_log.append(sys_msg[:40])

        # 1) Hint generation
        if "只提供答题结构提示" in sys_msg:
            return json.dumps(
                {
                    "hint": "建议按『优化前基线口径 → 瓶颈定位 → 核心改动 → 评测样本量』四步组织真实事实。"
                },
                ensure_ascii=False,
            )

        # 2) Review generation (intentionally includes a fake score to verify deterministic stripping!)
        if "Resume Mastery Review" in sys_msg or "生成面试证据复盘" in sys_msg:
            return json.dumps(
                {
                    "scope_summary": "本轮技术面覆盖 2 条核心 Claim（综合评分：78分）。",
                    "next_layer_traps": ["高并发下混合检索向量索引刷新与重排超时兜底"],
                    "priority_actions": [
                        "核对 claim-rag-01 的真实基线数字，消除与简历的口径冲突",
                        "补充 claim-queue-02 故障注入用例与幂等锁细节",
                    ],
                    "claim_advice": {
                        "claim-rag-01": {
                            "action_advice": "补事实",
                            "next_step": "确认离线评测集 P95 具体数值并与简历对齐",
                        },
                        "claim-queue-02": {
                            "action_advice": "补知识",
                            "next_step": "梳理回调超时后的补偿状态迁移流程",
                        },
                    },
                },
                ensure_ascii=False,
            )

        # 3) Evaluate answer
        if "评估候选人本轮回答的真实证据" in sys_msg:
            user_msg = messages[-1]["content"]
            if "其实延迟是 3 秒" in user_msg:
                return json.dumps(
                    {
                        "assessment_status": "contradictory",
                        "evidence_found": ["承认了本地实测环境"],
                        "missing": ["1.8s 降至 650ms 的真实测量依据"],
                        "contradictions": ["口述延迟为 3 秒，与简历所写 650ms 直接矛盾"],
                        "has_new_evidence": True,
                        "next_action": "next_claim",
                        "feedback": "口述延迟与简历数据存在直接冲突，需要核对真实口径。",
                        "retry_delta": "",
                    },
                    ensure_ascii=False,
                )
            if "幂等键用任务ID加版本号" in user_msg:
                return json.dumps(
                    {
                        "assessment_status": "verified",
                        "evidence_found": ["说明了 task_id+version 唯一索引与状态 CAS"],
                        "missing": [],
                        "contradictions": [],
                        "has_new_evidence": True,
                        "next_action": "review",
                        "feedback": "本次补充了幂等键与状态转移细节，证据充分。",
                        "retry_delta": "上次缺少幂等键与故障恢复细节；本次已补齐并升级为已验证。",
                    },
                    ensure_ascii=False,
                )
            return json.dumps(
                {
                    "assessment_status": "partial",
                    "evidence_found": ["说明了使用混合检索与重排"],
                    "missing": ["未说明优化前基线测量口径与样本量"],
                    "contradictions": [],
                    "has_new_evidence": True,
                    "next_action": "followup_deep",
                    "feedback": "说明了方案思路，但缺少 P95 基线与样本口径。",
                    "retry_delta": "",
                },
                ensure_ascii=False,
            )

        # 4) Question generation
        user_msg = messages[-1]["content"]
        if "Retry 弱项复练" in user_msg:
            return json.dumps(
                {
                    "claim_type": "Architecture",
                    "angle": "变体故障",
                    "question": "【复练变体】如果 Worker 在写入数据库后、发送 ACK 前进程崩溃，你的状态机如何防止任务重复执行？",
                    "intent": "验证幂等键与故障恢复细节",
                    "required_evidence": ["唯一幂等键设计", "状态机 CAS 转移条件"],
                    "followup_triggers": ["只说重试不讲幂等键"],
                    "stop_condition": "补齐幂等键与崩溃恢复路径",
                },
                ensure_ascii=False,
            )
        if "followup_deep" in user_msg or "已追问深度" in user_msg and "深度=1" in user_msg:
            return json.dumps(
                {
                    "claim_type": "Metric",
                    "angle": "指标口径",
                    "question": "你刚才没讲基线口径，1.8s 到 650ms 具体是在多少条样本、什么并发下测出来的？",
                    "intent": "深挖基线测量与样本量",
                    "required_evidence": ["样本量", "测试并发与环境"],
                    "followup_triggers": ["回避基线"],
                    "stop_condition": "说清基线口径或确认矛盾",
                },
                ensure_ascii=False,
            )
        if "claim-queue-02" in user_msg and "当前锁定考察 Claim ID：claim-queue-02" in user_msg:
            return json.dumps(
                {
                    "claim_type": "Architecture",
                    "angle": "故障处理",
                    "question": "请讲一下异步任务状态机做 3 次退避重试时，如何保证重复执行率为 0？",
                    "intent": "核验幂等与故障注入",
                    "required_evidence": ["幂等键", "故障注入验证方式"],
                    "followup_triggers": ["仅背概念"],
                    "stop_condition": "讲清状态机幂等与验证过程",
                },
                ensure_ascii=False,
            )
        return json.dumps(
            {
                "claim_type": "Metric",
                "angle": "方案与指标",
                "question": "请介绍你在智能检索平台里主导的混合检索优化，为什么能把 P95 压到 650ms？",
                "intent": "验证架构改动与指标归因",
                "required_evidence": ["瓶颈定位", "基线与样本口径", "个人负责范围"],
                "followup_triggers": ["只说名词不讲数据流"],
                "stop_condition": "覆盖核心证据并完成反事实追问",
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr(interview_graph, "chat_completion", fake_chat)

    cfg = _make_test_config(tmp_path)
    app1 = create_app(config=cfg)
    resume_id, match_id = _seed_rich_workspace(app1)
    client1 = TestClient(app1)

    # Start Grill session -> pauses at LangGraph interrupt() in checkpoints.db
    start_resp = client1.post(
        "/api/ai/interview/start",
        json={
            "resume_id": resume_id,
            "match_id": match_id,
            "mode": "grill",
            "round": "技术面",
            "feedback_policy": "immediate",
            "question_budget": 6,
        },
    )
    assert start_resp.status_code == 200
    start_events = _parse_sse_events(start_resp.text)
    session = [d for n, d in start_events if n == "final"][0]["session"]
    sid = session["id"]
    assert session["status"] == "active"
    assert session["checkpoint_ready"] is True
    assert session["pending_question"] is not None
    assert (cfg.workspace_dir / "checkpoints.db").exists()

    # Request hint without consuming turn count
    hint_resp = client1.post(
        f"/api/ai/interview/{sid}/turn",
        json={"action": "hint"},
    )
    assert hint_resp.status_code == 200
    hint_events = _parse_sse_events(hint_resp.text)
    hint_session = [d for n, d in hint_events if n == "final"][0]["session"]
    assert len(hint_session["turns"]) == 0
    assert len(hint_session["pending_question"]["hints_given"]) == 1

    # Turn 1 answer -> partial -> triggers followup_deep on same claim
    turn1_resp = client1.post(
        f"/api/ai/interview/{sid}/turn",
        json={"action": "answer", "answer": "我用了向量和关键词混合检索加 BGE 重排。"},
    )
    assert turn1_resp.status_code == 200
    turn1_session = [d for n, d in _parse_sse_events(turn1_resp.text) if n == "final"][0]["session"]
    assert len(turn1_session["turns"]) == 1
    assert turn1_session["turns"][0]["assessment_status"] == "partial"
    assert turn1_session["pending_question"] is not None
    assert turn1_session["pending_question"]["is_followup"] is True

    # === SIMULATE FULL BACKEND SERVER RESTART ===
    app2 = create_app(config=cfg)
    client2 = TestClient(app2)

    loaded = client2.get(f"/api/interviews/{sid}")
    assert loaded.status_code == 200
    loaded_data = loaded.json()
    assert loaded_data["checkpoint_ready"] is True
    assert len(loaded_data["turns"]) == 1
    assert loaded_data["pending_question"]["question_id"] == turn1_session["pending_question"]["question_id"]

    # Turn 2 answer AFTER restart -> contradictory -> advances to next claim
    turn2_resp = client2.post(
        f"/api/ai/interview/{sid}/turn",
        json={"action": "answer", "answer": "其实延迟是 3 秒左右，650ms 是我估算的。"},
    )
    assert turn2_resp.status_code == 200
    turn2_session = [d for n, d in _parse_sse_events(turn2_resp.text) if n == "final"][0]["session"]
    assert len(turn2_session["turns"]) == 2
    assert turn2_session["claim_assessments"]["claim-rag-01"]["status"] == "contradictory"
    assert turn2_session["pending_question"]["claim_id"] == "claim-queue-02"

    # Trigger Review from paused state -> resumes interrupt with action="finish"
    review_resp = client2.post(f"/api/ai/interview/{sid}/review")
    assert review_resp.status_code == 200
    reviewed = [d for n, d in _parse_sse_events(review_resp.text) if n == "final"][0]["session"]
    assert reviewed["status"] == "completed"
    assert reviewed["checkpoint_ready"] is False
    assert reviewed["review_report"] is not None
    # Deterministic fake-score stripping
    assert "78分" not in reviewed["review_report"]["scope_summary"]
    assert any(item["claim_id"] == "claim-rag-01" for item in reviewed["review_report"]["risk_items"])

    # Push contradictory claim back to Resume Canvas comments!
    push_resp = client2.post(
        f"/api/interviews/{sid}/push-comment",
        json={"claim_id": "claim-rag-01"},
    )
    assert push_resp.status_code == 201
    pushed = push_resp.json()
    assert pushed["node_id"] == "projects.proj-1.bullets.pb-1"
    assert pushed["comment"]["severity"] == "blocker"
    assert "面试复盘" in pushed["comment"]["body"]

    # Launch Retry session from completed session -> targets weak/contradictory claims
    retry_resp = client2.post(
        "/api/ai/interview/start",
        json={
            "resume_id": resume_id,
            "match_id": match_id,
            "mode": "retry",
            "source_session_id": sid,
            "target_claim_ids": ["claim-queue-02"],
        },
    )
    assert retry_resp.status_code == 200
    retry_session = [d for n, d in _parse_sse_events(retry_resp.text) if n == "final"][0]["session"]
    assert retry_session["mode"] == "retry"
    assert retry_session["contract"]["claim_queue"] == ["claim-queue-02"]
    assert retry_session["pending_question"]["is_retry_variant"] is True

    # Answer Retry question -> upgraded to verified with retry_delta
    retry_turn = client2.post(
        f"/api/ai/interview/{retry_session['id']}/turn",
        json={"action": "answer", "answer": "幂等键用任务ID加版本号做唯一约束，崩溃后由扫描补偿重试。"},
    )
    assert retry_turn.status_code == 200
    retry_done = [d for n, d in _parse_sse_events(retry_turn.text) if n == "final"][0]["session"]
    assert retry_done["claim_assessments"]["claim-queue-02"]["status"] == "verified"
    assert "升级为已验证" in retry_done["claim_assessments"]["claim-queue-02"]["retry_delta"]
    assert retry_done["status"] == "completed"


def test_demo_workspace_seeds_demo_interview_session(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from app.main import create_app

    cfg = _make_test_config(tmp_path)
    app = create_app(config=cfg)
    client = TestClient(app)

    switch = client.post("/api/workspace/switch-mode", json={"mode": "demo"})
    assert switch.status_code == 200

    res = client.get("/api/interviews")
    assert res.status_code == 200
    sessions = res.json()
    assert any(item["id"] == "demo-interview-001" for item in sessions)
    demo = next(item for item in sessions if item["id"] == "demo-interview-001")
    assert len(demo["turns"]) >= 2
    assert demo["review_report"] is not None


def test_two_consecutive_no_new_evidence_stops_claim_branch(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import json
    from fastapi.testclient import TestClient
    from app.main import create_app
    from app.services import interview_graph

    async def fake_chat(cfg, messages, **kwargs):
        sys_msg = messages[0]["content"]
        if "评估候选人本轮回答的真实证据" in sys_msg:
            # Model tries to keep asking followup_deep, but reports has_new_evidence=False twice!
            return json.dumps(
                {
                    "assessment_status": "unverified",
                    "evidence_found": [],
                    "missing": ["未说明具体实现细节"],
                    "contradictions": [],
                    "has_new_evidence": False,
                    "next_action": "followup_deep",
                    "feedback": "回答没有新增事实证据。",
                    "retry_delta": "",
                },
                ensure_ascii=False,
            )
        if "Resume Mastery Review" in sys_msg or "生成面试证据复盘" in sys_msg:
            return json.dumps({"scope_summary": "完成止损测试。"}, ensure_ascii=False)
        return json.dumps(
            {
                "claim_type": "Technical",
                "angle": "实现下钻",
                "question": "请说明具体实现步骤？",
                "intent": "验证基础事实",
                "required_evidence": ["具体实现步骤"],
                "followup_triggers": ["空泛回答"],
                "stop_condition": "给出事实或止损切换",
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr(interview_graph, "chat_completion", fake_chat)

    cfg = _make_test_config(tmp_path)
    app = create_app(config=cfg)
    resume_id, match_id = _seed_rich_workspace(app)
    client = TestClient(app)

    start_resp = client.post(
        "/api/ai/interview/start",
        json={
            "resume_id": resume_id,
            "match_id": match_id,
            "mode": "grill",
            "max_followups_per_claim": 5,
            "question_budget": 6,
        },
    )
    sid = [d for n, d in _parse_sse_events(start_resp.text) if n == "final"][0]["session"]["id"]

    # Turn 1: no new evidence (streak=1) -> stays on claim-rag-01
    t1 = client.post(f"/api/ai/interview/{sid}/turn", json={"action": "answer", "answer": "就是优化了一下"})
    s1 = [d for n, d in _parse_sse_events(t1.text) if n == "final"][0]["session"]
    assert s1["pending_question"]["claim_id"] == "claim-rag-01"

    # Turn 2: no new evidence again (streak=2) -> deterministic stop rule forces switch to claim-queue-02!
    t2 = client.post(f"/api/ai/interview/{sid}/turn", json={"action": "answer", "answer": "还是优化了一下"})
    s2 = [d for n, d in _parse_sse_events(t2.text) if n == "final"][0]["session"]
    assert s2["claim_assessments"]["claim-rag-01"]["consecutive_no_new_evidence"] == 2
    assert s2["pending_question"]["claim_id"] == "claim-queue-02"
