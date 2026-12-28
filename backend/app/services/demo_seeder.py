from app.db.connection import DatabaseManager
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.resumes import ResumeRepository
from app.schemas.claims import ClaimRecord, ClaimSource, InterviewDetails
from app.schemas.comments import CommentCreateRequest, GateIssue
from app.schemas.resume import (
    BulletItem,
    CanonicalResumeContent,
    EducationItem,
    ExperienceItem,
    ProfileInfo,
    ProjectItem,
    ResumeRecord,
    SchoolItem,
    SkillItem,
    SubProjectItem,
    TemplateSettings,
)


def _demo_claims() -> list[ClaimRecord]:
    return [
        ClaimRecord(
            id="demo-claim-001",
            category="项目",
            tags=["RAG", "检索", "FastAPI"],
            source_fact=(
                "在示例智能检索平台中构建文档切片、混合召回与重排流水线，"
                "离线评测集包含 3 项核心回归用例，P95 延迟从 1.8s 降至 650ms。"
            ),
            candidate_wording=(
                "负责示例智能检索平台的文档解析与混合检索链路，"
                "基于 3 项核心回归用例将 P95 延迟由 1.8s 降至 650ms。"
            ),
            sources=[
                ClaimSource(
                    type="repository",
                    location="https://example.com/lin-demo/retrieval-platform",
                    public=True,
                    note="演示仓库记录",
                )
            ],
            responsibility_level="主导方案或交付",
            verification_status="已确认",
            allowed_uses=["简历", "面试"],
            interview_details=InterviewDetails(
                decisions=["拆分异步解析与在线检索两个入口"],
                difficulties=["长表格切片导致召回上下文断裂"],
                verification=["固定评测脚本复跑对比"],
                result="稳定支持示例知识库问答",
            ),
            boundary="负责检索与编排服务，不涉及底层模型训练。",
            risk_notes=[],
            last_verified="2026-12-01",
        ),
        ClaimRecord(
            id="demo-claim-002",
            category="实习",
            tags=["调度", "重试", "Redis"],
            source_fact=(
                "在示例云研发实习期间实现异步任务状态机，"
                "补充 3 次指数退避重试与 2 类超时分级策略。"
            ),
            candidate_wording=(
                "实现异步任务状态机，设计 3 次指数退避重试与 2 类超时分级策略。"
            ),
            sources=[
                ClaimSource(
                    type="design_doc",
                    location="docs/demo-task-state-machine.md",
                    public=False,
                    note="示例设计文档",
                )
            ],
            responsibility_level="负责模块",
            verification_status="已确认",
            allowed_uses=["简历", "面试"],
            interview_details=InterviewDetails(
                decisions=["以任务状态表兜底消息幂等"],
                difficulties=["超时重试引发重复执行"],
                verification=["本地故障注入演练"],
                result="通过内部验收",
            ),
            boundary="仅负责任务调度模块与重试策略。",
            risk_notes=[],
            last_verified="2026-12-02",
        ),
        ClaimRecord(
            id="demo-claim-003",
            category="项目",
            tags=["SSE", "前端", "Vue"],
            source_fact=(
                "搭建流式问答前端交互，统一约定 4 类 SSE 事件（progress/delta/final/error）"
                "并完成引用定位展示。"
            ),
            candidate_wording=(
                "构建 SSE 流式问答交互，定义 4 类事件协议并实现回答引用定位。"
            ),
            sources=[
                ClaimSource(
                    type="pull_request",
                    location="https://example.com/lin-demo/retrieval-platform/pull/12",
                    public=True,
                )
            ],
            responsibility_level="负责模块",
            verification_status="已确认",
            allowed_uses=["简历", "面试"],
            interview_details=InterviewDetails(
                decisions=["通过增量事件与终态事件解耦渲染"],
                difficulties=["流式中断后的状态清理"],
                verification=["浏览器端异常断连测试"],
                result="演示链路交互稳定",
            ),
            boundary="负责前端流式消费与引用高亮组件。",
            risk_notes=[],
            last_verified="2026-12-03",
        ),
        ClaimRecord(
            id="demo-claim-004",
            category="校园",
            tags=["分享", "竞赛"],
            source_fact="在校内软件协会组织 2 次检索工程专题分享，整理示例实践手册。",
            candidate_wording="组织 2 次校内检索工程技术分享并沉淀实践手册。",
            sources=[
                ClaimSource(
                    type="artifact",
                    location="https://example.com/lin-demo/campus-notes",
                    public=True,
                )
            ],
            responsibility_level="参与",
            verification_status="已确认",
            allowed_uses=["简历"],
            interview_details=InterviewDetails(
                decisions=["以可运行小案例为主线组织讲稿"],
                difficulties=["兼顾不同年级基础"],
                verification=["公开示例笔记仓库"],
                result="完成 2 场分享",
            ),
            boundary="负责材料整理与示例演示。",
            risk_notes=[],
            last_verified="2026-11-28",
        ),
        ClaimRecord(
            id="demo-claim-005",
            category="实习",
            tags=["灰度", "指标"],
            source_fact="灰度实验中观察到检索缓存命中率有所提升，待补充最终压测口径。",
            candidate_wording="优化检索缓存策略并跟进灰度验证表现。",
            sources=[],
            responsibility_level="参与",
            verification_status="待确认",
            allowed_uses=["草稿"],
            interview_details=InterviewDetails(),
            boundary="缺少完整压测报告支撑。",
            risk_notes=["未核验最终数值前不可用于正式导出"],
            last_verified=None,
        ),
        ClaimRecord(
            id="demo-claim-006",
            category="项目",
            tags=["原型", "归档"],
            source_fact="早期日志诊断原型工具支持 2 类常见错误规则匹配，现已归档。",
            candidate_wording="开发早期日志诊断原型，支持 2 类常见错误规则匹配。",
            sources=[
                ClaimSource(
                    type="repository",
                    location="https://example.com/lin-demo/log-proto",
                    public=True,
                )
            ],
            responsibility_level="负责模块",
            verification_status="已过期",
            allowed_uses=["面试参考"],
            interview_details=InterviewDetails(),
            boundary="原型已停止维护，仅供历史演进参考。",
            risk_notes=["记录时间较早，需重新确认仓库状态"],
            last_verified="2025-03-01",
        ),
    ]


def _shared_profile() -> ProfileInfo:
    return ProfileInfo(
        name="林知远",
        target_role="AI 应用开发工程师",
        headline_items=[
            "2027 届硕士 · AI 应用开发 · 检索增强与全栈工程",
            "示例主页：https://example.com/lin-demo",
        ],
        city="杭州市",
        phone="138-0000-0001",
        email="linzhiyuan@example.com",
        wechat_or_portfolio="lin-demo",
    )


def _shared_education() -> list[EducationItem]:
    return [
        EducationItem(
            id="edu-1",
            school="示例大学",
            major_degree="软件工程 · 硕士",
            dates="2024.09 - 2027.06",
        )
    ]


def _shared_skills() -> list[SkillItem]:
    return [
        SkillItem(id="sk-1", label="编程语言：", text="Python · TypeScript · Java · SQL"),
        SkillItem(id="sk-2", label="AI 工程：", text="RAG · LangGraph · 检索评测 · MCP"),
        SkillItem(id="sk-3", label="工程基础：", text="FastAPI · Vue 3 · Redis · Docker · Git"),
    ]


def seed_demo_workspace(db: DatabaseManager) -> None:
    """Idempotently seed purely fictional demo claims, resumes, and comments."""
    with db.connect() as conn:
        claim_count = conn.execute("SELECT COUNT(*) FROM claims").fetchone()[0]
        resume_count = conn.execute("SELECT COUNT(*) FROM resumes").fetchone()[0]
    if claim_count > 0 or resume_count > 0:
        return

    claims_repo = ClaimRepository(db)
    resumes_repo = ResumeRepository(db)
    comments_repo = CommentRepository(db)

    for claim in _demo_claims():
        claims_repo.upsert(claim)

    main_resume = ResumeRecord(
        id="demo-res-main",
        title="林知远 · ASu 默认主简历",
        target_role="AI 应用开发工程师",
        audience="general",
        template_family="asu",
        template_id="asu-default",
        content=CanonicalResumeContent(
            template=TemplateSettings(family="asu", template_id="asu-default"),
            profile=_shared_profile(),
            education=_shared_education(),
            experience=[
                ExperienceItem(
                    id="exp-1",
                    organization="示例云研发",
                    role="后端与 AI 工程实习生",
                    dates="2025.07 - 2025.11",
                    sub_projects=[
                        SubProjectItem(
                            id="sub-1",
                            name="异步任务调度模块",
                            subtitle="状态机 · 超时重试",
                            bullets=[
                                BulletItem(
                                    id="sb-1",
                                    label="可靠性：",
                                    text="实现异步任务状态机，设计 3 次指数退避重试与 2 类超时分级策略。",
                                    claim_id="demo-claim-002",
                                )
                            ],
                        )
                    ],
                )
            ],
            projects=[
                ProjectItem(
                    id="proj-1",
                    organization="示例开源项目",
                    name="示例智能检索平台",
                    subtitle="文档解析 · 混合检索 · 流式问答",
                    dates="2025.01 - 2025.06",
                    url="https://example.com/lin-demo/retrieval-platform",
                    bullets=[
                        BulletItem(
                            id="pb-1",
                            label="检索链路：",
                            text="负责文档解析与混合检索链路，基于 3 项核心回归用例将 P95 延迟由 1.8s 降至 650ms。",
                            claim_id="demo-claim-001",
                        ),
                        BulletItem(
                            id="pb-2",
                            label="流式交互：",
                            text="构建 SSE 流式问答交互，定义 4 类事件协议并实现回答引用定位。",
                            claim_id="demo-claim-003",
                        ),
                    ],
                )
            ],
            skills=_shared_skills(),
            school=[
                SchoolItem(
                    id="sc-1",
                    label="技术分享：",
                    text="组织 2 次校内检索工程技术分享并沉淀实践手册。",
                    claim_id="demo-claim-004",
                )
            ],
        ),
    )

    hr_resume = ResumeRecord(
        id="demo-res-hr",
        title="林知远 · AI 应用开发（HR 版）",
        target_role="AI 应用开发工程师",
        audience="hr",
        paired_resume_id="demo-res-tech",
        template_family="asu",
        template_id="asu-default",
        content=CanonicalResumeContent(
            template=TemplateSettings(family="asu", template_id="asu-default"),
            profile=_shared_profile(),
            education=_shared_education(),
            experience=[
                ExperienceItem(
                    id="exp-1",
                    organization="示例云研发",
                    role="后端与 AI 工程实习生",
                    dates="2025.07 - 2025.11",
                    sub_projects=[
                        SubProjectItem(
                            id="sub-1",
                            name="异步任务调度模块",
                            subtitle="稳定性建设",
                            bullets=[
                                BulletItem(
                                    id="sb-1",
                                    label="核心交付：",
                                    text="实现异步任务状态机，设计 3 次指数退避重试与 2 类超时分级策略。",
                                    claim_id="demo-claim-002",
                                ),
                                BulletItem(
                                    id="sb-2",
                                    label="灰度观察：",
                                    text="优化检索缓存策略并跟进灰度验证表现。",
                                    claim_id="demo-claim-005",
                                ),
                            ],
                        )
                    ],
                )
            ],
            projects=[
                ProjectItem(
                    id="proj-1",
                    organization="示例开源项目",
                    name="示例智能检索平台",
                    subtitle="端到端问答应用",
                    dates="2025.01 - 2025.06",
                    url="https://example.com/lin-demo/retrieval-platform",
                    bullets=[
                        BulletItem(
                            id="pb-1",
                            label="效率提升：",
                            text="基于 3 项核心回归用例将 P95 延迟由 1.8s 降至 650ms。",
                            claim_id="demo-claim-001",
                        )
                    ],
                )
            ],
            skills=_shared_skills(),
            school=[
                SchoolItem(
                    id="sc-1",
                    label="校园活动：",
                    text="组织 2 次校内检索工程技术分享并沉淀实践手册。",
                    claim_id="demo-claim-004",
                )
            ],
        ),
    )

    tech_resume = ResumeRecord(
        id="demo-res-tech",
        title="林知远 · AI 应用开发（技术面版）",
        target_role="AI 应用开发工程师",
        audience="tech",
        paired_resume_id="demo-res-hr",
        template_family="asu",
        template_id="asu-default",
        content=CanonicalResumeContent(
            template=TemplateSettings(family="asu", template_id="asu-default"),
            profile=_shared_profile(),
            education=_shared_education(),
            experience=[
                ExperienceItem(
                    id="exp-1",
                    organization="示例云研发",
                    role="后端与 AI 工程实习生",
                    dates="2025.07 - 2025.11",
                    sub_projects=[
                        SubProjectItem(
                            id="sub-1",
                            name="异步任务调度模块",
                            subtitle="状态机 · 故障注入验证",
                            bullets=[
                                BulletItem(
                                    id="sb-1",
                                    label="调度设计：",
                                    text="实现异步任务状态机，设计 3 次指数退避重试与 2 类超时分级策略。",
                                    claim_id="demo-claim-002",
                                ),
                                BulletItem(
                                    id="sb-2",
                                    label="边界说明：",
                                    text="通过任务状态表保障消息幂等，避免超时重放引发重复写入。",
                                    level=1,
                                    claim_id="demo-claim-002",
                                ),
                            ],
                        )
                    ],
                )
            ],
            projects=[
                ProjectItem(
                    id="proj-1",
                    organization="示例开源项目",
                    name="示例智能检索平台",
                    subtitle="FastAPI · 混合检索 · SSE",
                    dates="2025.01 - 2025.06",
                    url="https://example.com/lin-demo/retrieval-platform",
                    bullets=[
                        BulletItem(
                            id="pb-1",
                            label="架构拆分：",
                            text="负责文档解析与混合检索链路，基于 3 项核心回归用例将 P95 延迟由 1.8s 降至 650ms。",
                            claim_id="demo-claim-001",
                        ),
                        BulletItem(
                            id="pb-2",
                            label="协议设计：",
                            text="构建 SSE 流式问答交互，定义 4 类事件协议并实现回答引用定位。",
                            level=1,
                            claim_id="demo-claim-003",
                        ),
                    ],
                )
            ],
            skills=_shared_skills(),
            school=[
                SchoolItem(
                    id="sc-1",
                    label="技术分享：",
                    text="组织 2 次校内检索工程技术分享并沉淀实践手册。",
                    claim_id="demo-claim-004",
                )
            ],
        ),
    )

    resumes_repo.create(main_resume)
    # Create HR first without FK target, create Tech pointing to HR, then link HR -> Tech.
    resumes_repo.create(hr_resume.model_copy(update={"paired_resume_id": None}))
    resumes_repo.create(tech_resume)
    resumes_repo.update(hr_resume)

    comments_repo.create(
        main_resume.id,
        CommentCreateRequest(
            node_id="projects.proj-1.bullets.pb-1",
            claim_id="demo-claim-001",
            quote_text="将 P95 延迟由 1.8s 降至 650ms",
            author_type="user",
            severity="info",
            body="面试前确认离线评测脚本的样本量与硬件配置说明。",
        ),
    )
    comments_repo.create(
        hr_resume.id,
        CommentCreateRequest(
            node_id="projects.proj-1.bullets.pb-1",
            claim_id="demo-claim-001",
            author_type="user",
            severity="warning",
            body="HR 版可补充一句话概括业务收益场景。",
        ),
    )
    comments_repo.sync_gate_comments(
        hr_resume.id,
        [
            GateIssue(
                code="UNCONFIRMED_CLAIM",
                severity="blocker",
                node_id="experience.exp-1.sub_projects.sub-1.bullets.sb-2",
                claim_id="demo-claim-005",
                message="引用的 Claim 状态为「待确认」，不可用于最终导出。",
            )
        ],
    )
