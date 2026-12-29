from app.db.connection import DatabaseManager
from app.db.repositories.applications import ApplicationRepository
from app.db.repositories.claims import ClaimRepository
from app.db.repositories.comments import CommentRepository
from app.db.repositories.interviews import InterviewSessionRepository
from app.db.repositories.matches import JobMatchRepository
from app.db.repositories.resumes import ResumeRepository
from app.db.repositories.snapshots import SnapshotRepository
from app.schemas.applications import (
    ApplicationRecord,
    OfferDetails,
    OfferDimensionEntry,
)
from app.schemas.claims import ClaimRecord, ClaimSource, InterviewDetails
from app.schemas.comments import CommentCreateRequest, GateIssue
from app.schemas.interviews import (
    ClaimAssessment,
    InterviewContract,
    InterviewReviewReport,
    InterviewSessionRecord,
    InterviewTurn,
    JdCapabilityItem,
    RetryQueueItem,
    ReviewClaimItem,
)
from app.schemas.matches import HardRequirementItem, JobMatchRecord, MatchMatrixItem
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
                "在示例智能检索平台中负责文档解析切分、向量与关键词混合召回、重排及引用溯源流水线；"
                "拆分异步解析与在线检索双入口，在 3 项核心回归评测集（120 条技术文档问答样本）上"
                "将 P95 检索延迟从 1.8s 降至 650ms，Top-5 命中率提升至 91%。"
            ),
            candidate_wording=(
                "主导文档解析与混合检索链路改造，拆分异步入库与在线检索入口，"
                "在 3 项回归评测集（120 条样本）上将 P95 延迟由 1.8s 降至 650ms，Top-5 命中率达 91%。"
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
                decisions=[
                    "拆分异步解析入库与在线检索双入口，隔离解析耗时对查询尾延迟的影响",
                    "采用向量与关键词混合召回加轻量重排，提升长技术文档片段精准度",
                ],
                difficulties=["长表格与多级标题切片易造成上下文断裂"],
                verification=["固定 3 项回归评测集（120 条样本）复跑对比延迟与 Top-5 命中率"],
                result="P95 延迟由 1.8s 降至 650ms，Top-5 命中率稳定在 91%",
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
                "在示例云研发实习期间实现异步任务调度状态机与幂等执行保障，"
                "设计 3 次指数退避重试、2 类超时分级策略与任务状态表防重机制，"
                "补充 12 组故障注入用例覆盖网络抖动与 Worker 异常重启，验证重试重复执行率为 0。"
            ),
            candidate_wording=(
                "负责异步任务调度状态机与幂等保障，设计 3 次指数退避重试、2 类超时分级与状态表防重，"
                "通过 12 组故障注入用例验证重复执行率为 0。"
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
                decisions=["以任务状态表与租约校验兜底消息幂等"],
                difficulties=["超时重试与 Worker 异常重启易引发重复执行"],
                verification=["本地 12 组故障注入演练验证重复执行率为 0"],
                result="稳定通过内部验收并沉淀排障日志规范",
            ),
            boundary="仅负责任务调度模块、重试策略与状态观测，不涉及底层集群编排。",
            risk_notes=[],
            last_verified="2026-12-02",
        ),
        ClaimRecord(
            id="demo-claim-003",
            category="项目",
            tags=["SSE", "前端", "Vue"],
            source_fact=(
                "搭建知识库流式问答前端与引用溯源组件，统一约定 4 类 SSE 事件协议"
                "（progress/delta/final/error），完成增量渲染、流式中断状态清理、"
                "来源片段高亮定位与 2 套响应式阅读视图。"
            ),
            candidate_wording=(
                "构建 SSE 流式问答交互与引用溯源组件，约定 4 类事件协议，"
                "完成增量渲染、异常断连清理及 2 套响应式阅读视图。"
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
                decisions=["通过增量帧与终态帧解耦渲染，隔离流式内容与引用角标状态"],
                difficulties=["流式中断与快速切换会话后的状态清理"],
                verification=["浏览器端异常断连回归测试与 2 套视口响应式验收"],
                result="演示链路流式交互与引用定位稳定",
            ),
            boundary="负责前端流式消费与引用高亮组件。",
            risk_notes=[],
            last_verified="2026-12-03",
        ),
        ClaimRecord(
            id="demo-claim-004",
            category="校园",
            tags=["分享", "竞赛", "开源"],
            source_fact=(
                "在示例大学软件协会组织 2 次检索工程专题技术分享，"
                "整理 1 份可运行示例实践手册并开源在校园笔记仓库，获校级工程创新实践二等奖。"
            ),
            candidate_wording=(
                "组织 2 次校内检索工程技术分享并沉淀 1 份实践手册，获校级工程创新实践二等奖。"
            ),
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
                decisions=["以可运行小案例为主线组织讲稿与演示环境"],
                difficulties=["兼顾不同年级成员的工程基础"],
                verification=["公开示例笔记仓库与校级竞赛获奖记录"],
                result="完成 2 场分享并获校级工程创新实践二等奖",
            ),
            boundary="负责材料整理、示例演示与竞赛工程模块交付。",
            risk_notes=[],
            last_verified="2026-11-28",
        ),
        ClaimRecord(
            id="demo-claim-005",
            category="实习",
            tags=["灰度", "缓存", "指标"],
            source_fact=(
                "在示例云研发灰度实验中重构检索结果二级缓存键结构，"
                "观察到命中率有所提升，待补充最终压测口径与线上归因报告。"
            ),
            candidate_wording="重构检索结果二级缓存键结构并跟进灰度验证表现。",
            sources=[],
            responsibility_level="参与",
            verification_status="待确认",
            allowed_uses=["草稿"],
            interview_details=InterviewDetails(),
            boundary="缺少完整压测报告支撑。",
            risk_notes=["未核验最终压测数值前不可用于正式导出"],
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
            "2027 届硕士",
            "检索增强与全栈工程",
        ],
        city="杭州市",
        language="CET-6",
        phone="138-0000-0001",
        email="linzhiyuan@example.com",
        wechat_or_portfolio="https://github.com/lin-demo",
        photo="fictional-resume-photo.png",
    )


def _shared_education() -> list[EducationItem]:
    return [
        EducationItem(
            id="edu-1",
            school="示例大学",
            major_degree="软件工程 · 硕士",
            dates="2024.09 - 2027.06",
            bullets=[
                BulletItem(
                    id="eb-1",
                    label="研究方向：",
                    text="面向技术文档的检索增强生成（RAG）、多步工作流编排与分布式后端工程。",
                ),
            ],
        ),
        EducationItem(
            id="edu-2",
            school="示例理工大学",
            major_degree="计算机科学与技术 · 本科",
            dates="2020.09 - 2024.06",
            bullets=[
                BulletItem(
                    id="eb-2",
                    label="学业表现：",
                    text="连续两年获校级学业奖学金，完成分布式存储与数据库内核课程实践。",
                ),
            ],
        ),
    ]


def _shared_skills() -> list[SkillItem]:
    return [
        SkillItem(
            id="sk-1",
            label="编程语言：",
            text="Python · TypeScript · Java · SQL（熟悉异步并发编程与静态类型约束）",
        ),
        SkillItem(
            id="sk-2",
            label="AI 与检索工程：",
            text="RAG 混合检索 · Rerank 重排 · LangGraph 工作流编排 · MCP 工具协议 · 离线回归评测",
        ),
        SkillItem(
            id="sk-3",
            label="后端与存储：",
            text="FastAPI · Spring Boot · Redis · SQLite / PostgreSQL · 幂等状态机与重试治理",
        ),
        SkillItem(
            id="sk-4",
            label="前端与工程化：",
            text="Vue 3 · React · SSE 流式交互 · Docker · Git · 自动化测试与 CI/CD",
        ),
    ]


def _shared_school() -> list[SchoolItem]:
    return [
        SchoolItem(
            id="sc-1",
            label="技术分享：",
            text="在示例大学软件协会组织 2 次检索工程专题技术分享，沉淀 1 份可运行实践手册并公开维护示例仓库。",
            claim_id="demo-claim-004",
        ),
        SchoolItem(
            id="sc-2",
            label="竞赛与荣誉：",
            text="获示例大学校级工程创新实践二等奖；参与校园开源文档工具协作，维护回归测试用例与部署文档。",
            claim_id="demo-claim-004",
        ),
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
    matches_repo = JobMatchRepository(db)

    for claim in _demo_claims():
        claims_repo.upsert(claim)

    matches_repo.create(
        JobMatchRecord(
            id="demo-match-001",
            company="示例星云科技",
            role="AI 应用开发工程师（RAG 与 Agent 方向）",
            captured_at="2026-12-15",
            verdict="补充材料后投递",
            jd_text=(
                "【岗位职责】\n"
                "1. 负责企业知识库 RAG 检索问答系统与多步工作流编排的研发与性能优化；\n"
                "2. 设计高可靠异步任务调度与重试机制，保障长耗时文档解析任务稳定交付；\n"
                "3. 参与流式问答前端交互与引用溯源体验建设，提升研发与业务使用效率；\n"
                "4. 建立离线回归评测体系，持续跟踪检索命中率与响应延迟指标。\n\n"
                "【任职要求】\n"
                "1. 计算机、软件工程相关专业本科及以上学历，2027 届硕士优先，可连续实习 4 个月以上；\n"
                "2. 熟练掌握 Python / FastAPI 及常见前后端工程化工具（Vue / React / Redis / Docker）；\n"
                "3. 具备 RAG 混合检索、重排及 SSE 流式交互实际项目落地经验；\n"
                "4. 加分项：具备多节点缓存治理经验、开源贡献或大规模 Kubernetes 集群运维经验。"
            ),
            hard_requirements=[
                HardRequirementItem(
                    id="hr-1",
                    requirement="计算机 / 软件工程相关专业本科及以上，2027 届硕士优先",
                    status="已满足",
                    evidence="示例大学软件工程硕士（2024.09 - 2027.06）+ 示例理工大学计算机科学与技术本科",
                    note="学历与届别完全匹配优先条件",
                ),
                HardRequirementItem(
                    id="hr-2",
                    requirement="可连续实习 4 个月以上（杭州现场）",
                    status="待确认",
                    evidence="简历标注常驻杭州市，未明确写清可到岗时间与实习时长",
                    note="建议投递前在简历页眉或求职沟通中补齐可实习时长与到岗日期",
                ),
                HardRequirementItem(
                    id="hr-3",
                    requirement="熟练掌握 Python / FastAPI 及主流前后端工程栈",
                    status="已满足",
                    evidence="技能栏与示例智能检索平台（FastAPI + SSE + Redis + Docker）均有直接证据",
                    note="",
                ),
            ],
            matrix=[
                MatchMatrixItem(
                    id="mx-1",
                    requirement="RAG 文档解析、混合检索与离线回归评测优化",
                    importance="核心必备",
                    status="已匹配",
                    claim_ids=["demo-claim-001"],
                    evidence="示例智能检索平台：3 项回归评测集（120 条样本）将 P95 延迟从 1.8s 降至 650ms，Top-5 命中率达 91%。",
                    risk_or_next_step="核心强项，派生简历时置顶展示并提前准备评测样本构建细节。",
                ),
                MatchMatrixItem(
                    id="mx-2",
                    requirement="高可靠异步任务调度、超时分级与幂等重试治理",
                    importance="核心必备",
                    status="表达缺口",
                    claim_ids=["demo-claim-002"],
                    evidence="示例云研发实习实现状态机、3 次指数退避、2 类超时分级与 12 组故障注入验证重复执行率为 0。",
                    risk_or_next_step="调整表达：在简历要点中显式突出「长耗时解析任务稳定性保障」与业务价值，便于对接 JD 第 2 条职责。",
                ),
                MatchMatrixItem(
                    id="mx-3",
                    requirement="SSE 流式问答前端交互与引用溯源体验建设",
                    importance="核心必备",
                    status="表达缺口",
                    claim_ids=["demo-claim-003"],
                    evidence="独立构建 4 类 SSE 事件协议（progress/delta/final/error）及 2 套响应式阅读视图与原文引用高亮。",
                    risk_or_next_step="调整表达：补充流式断连恢复对问答体验稳定性的直接作用，并把引用溯源放到更醒目位置。",
                ),
                MatchMatrixItem(
                    id="mx-4",
                    requirement="检索结果多级缓存治理与灰度验证",
                    importance="重要加分",
                    status="证据不足",
                    claim_ids=["demo-claim-005"],
                    evidence="demo-claim-005 记录了二级缓存键重构灰度观察，但缺少压测基线与归因报告（状态：待确认）。",
                    risk_or_next_step="补证据：核实最终压测口径并转为「已确认」前，勿在正式投递简历中写入具体命中率数值。",
                ),
                MatchMatrixItem(
                    id="mx-5",
                    requirement="大规模 Kubernetes 集群运维经验",
                    importance="一般参考",
                    status="真实缺口",
                    claim_ids=[],
                    evidence="未提供",
                    risk_or_next_step="属加分项非硬门槛，保持诚实边界不硬写；可补充本地 Docker 容器编排理解作为迁移说明。",
                ),
            ],
        )
    )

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
                            name="异步任务调度与重试引擎",
                            subtitle="状态机 · 超时分级 · 幂等执行",
                            bullets=[
                                BulletItem(
                                    id="sb-1",
                                    label="架构职责：",
                                    text="负责异步任务调度状态机与执行生命周期管理，解耦任务入队、调度派发与终态回写链路。",
                                    claim_id="demo-claim-002",
                                ),
                                BulletItem(
                                    id="sb-2",
                                    label="容错策略：",
                                    text="设计 **3 次指数退避重试** 与 **2 类超时分级策略**，结合 `Redis` 租约与状态表防重避免重复消费。",
                                    level=1,
                                    claim_id="demo-claim-002",
                                ),
                                BulletItem(
                                    id="sb-3",
                                    label="稳定性验证：",
                                    text="补充 **12 组故障注入用例** 覆盖网络抖动与 Worker 异常重启场景，验证重试重复执行率为 **0**。",
                                    level=1,
                                    claim_id="demo-claim-002",
                                ),
                            ],
                        ),
                        SubProjectItem(
                            id="sub-2",
                            name="任务可观测与异常回放",
                            subtitle="结构化日志 · 排障规范",
                            bullets=[
                                BulletItem(
                                    id="sb-4",
                                    label="工程沉淀：",
                                    text="统一任务状态流转日志与失败分类字段，支持按任务 ID 回放重试轨迹，顺利通过内部验收。",
                                    claim_id="demo-claim-002",
                                ),
                            ],
                        ),
                    ],
                )
            ],
            projects=[
                ProjectItem(
                    id="proj-1",
                    organization="示例开源项目",
                    logo="logos/github.svg",
                    name="示例智能检索平台",
                    subtitle="文档解析 · 混合检索 · 流式问答",
                    dates="2025.01 - 2025.06",
                    url="https://example.com/lin-demo/retrieval-platform",
                    bullets=[
                        BulletItem(
                            id="pb-1",
                            label="检索链路：",
                            text="主导文档解析切片与向量/关键词混合检索链路，基于 **3 项核心回归评测集（120 条样本）** 将 P95 延迟由 **1.8s 降至 650ms**，**Top-5 命中率达 91%**。",
                            claim_id="demo-claim-001",
                        ),
                        BulletItem(
                            id="pb-2",
                            label="架构拆分：",
                            text="将耗时的异步解析入库与在线检索拆分为独立 `FastAPI` 入口，针对长表格切分导致的上下文断裂补充标题锚点与重排兜底。",
                            level=1,
                            claim_id="demo-claim-001",
                        ),
                        BulletItem(
                            id="pb-3",
                            label="流式交互：",
                            text="构建 `SSE` 流式问答前端交互，统一约定 **4 类事件协议**（`progress / delta / final / error`），完成增量渲染与异常断连状态清理。",
                            claim_id="demo-claim-003",
                        ),
                        BulletItem(
                            id="pb-4",
                            label="引用溯源：",
                            text="实现回答引用片段高亮定位与 **2 套响应式阅读视图**，支持点击角标回跳原文核对依据。",
                            level=1,
                            claim_id="demo-claim-003",
                        ),
                    ],
                )
            ],
            skills=_shared_skills(),
            school=_shared_school(),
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
                            name="异步任务调度与稳定性建设",
                            subtitle="核心交付 · 故障演练",
                            bullets=[
                                BulletItem(
                                    id="sb-1",
                                    label="核心交付：",
                                    text="负责异步任务调度状态机落地，设计 **3 次指数退避重试** 与 **2 类超时分级策略**，通过 **12 组故障注入演练** 保障重试重复执行率为 **0**。",
                                    claim_id="demo-claim-002",
                                ),
                                BulletItem(
                                    id="sb-2",
                                    label="灰度观察：",
                                    text="重构检索结果二级缓存键结构并跟进灰度验证表现。",
                                    claim_id="demo-claim-005",
                                ),
                            ],
                        ),
                        SubProjectItem(
                            id="sub-2",
                            name="研发协作与排障效率提升",
                            subtitle="状态可观测 · 文档沉淀",
                            bullets=[
                                BulletItem(
                                    id="sb-3",
                                    label="协作交付：",
                                    text="整理任务状态机设计文档与异常回放规范，补齐幂等状态表校验流程，协助团队顺利完成内部验收。",
                                    claim_id="demo-claim-002",
                                ),
                            ],
                        ),
                    ],
                )
            ],
            projects=[
                ProjectItem(
                    id="proj-1",
                    organization="示例开源项目",
                    logo="logos/github.svg",
                    name="示例智能检索平台",
                    subtitle="端到端知识库问答应用",
                    dates="2025.01 - 2025.06",
                    url="https://example.com/lin-demo/retrieval-platform",
                    bullets=[
                        BulletItem(
                            id="pb-1",
                            label="效率提升：",
                            text="主导知识库文档解析与混合检索链路改造，基于 **3 项回归评测集（120 条样本）** 将 P95 响应延迟由 **1.8s 降至 650ms**，**Top-5 命中率提升至 91%**。",
                            claim_id="demo-claim-001",
                        ),
                        BulletItem(
                            id="pb-2",
                            label="系统落地：",
                            text="将文档解析入库与在线检索拆分为独立入口，解决长表格检索上下文断裂，稳定支撑知识库问答。",
                            claim_id="demo-claim-001",
                        ),
                        BulletItem(
                            id="pb-3",
                            label="体验优化：",
                            text="构建 `SSE` 流式问答前端交互与引用定位功能，统一 **4 类事件协议** 并适配 **2 套响应式阅读视图**，让回答支持一键追溯原文。",
                            claim_id="demo-claim-003",
                        ),
                    ],
                )
            ],
            skills=_shared_skills(),
            school=_shared_school(),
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
                            name="异步任务调度与重试引擎",
                            subtitle="状态机 · 幂等控制 · 故障注入",
                            bullets=[
                                BulletItem(
                                    id="sb-1",
                                    label="调度设计：",
                                    text="实现异步任务全生命周期状态机，设计 **3 次指数退避重试** 与 **2 类超时分级策略**，解耦长耗时任务执行与接口响应。",
                                    claim_id="demo-claim-002",
                                ),
                                BulletItem(
                                    id="sb-2",
                                    label="幂等与边界：",
                                    text="以任务状态表与 `Redis` 租约兜底消息幂等，防止超时重放触发重复写入；个人边界聚焦调度模块与重试治理，不涉及底层集群编排。",
                                    level=1,
                                    claim_id="demo-claim-002",
                                ),
                                BulletItem(
                                    id="sb-3",
                                    label="验证闭环：",
                                    text="搭建本地故障注入测试集（**12 组用例**），覆盖网络抖动、进程中断与重复投递，重复执行率为 **0**。",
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
                    logo="logos/github.svg",
                    name="示例智能检索平台",
                    subtitle="FastAPI · 混合检索 · Rerank · SSE",
                    dates="2025.01 - 2025.06",
                    url="https://example.com/lin-demo/retrieval-platform",
                    bullets=[
                        BulletItem(
                            id="pb-1",
                            label="架构拆分：",
                            text="将离线文档解析切片与在线混合检索拆分为独立 `FastAPI` 入口，结合向量召回与重排流水线，在 **3 项回归评测集（120 条样本）** 上将 P95 延迟从 **1.8s 降至 650ms**，**Top-5 命中率达 91%**。",
                            claim_id="demo-claim-001",
                        ),
                        BulletItem(
                            id="pb-2",
                            label="难点与边界：",
                            text="针对长表格切分引发的语义断裂补齐结构化分段策略并固定回归脚本复跑对比；个人负责检索与编排服务，不涉及底层模型训练。",
                            level=1,
                            claim_id="demo-claim-001",
                        ),
                        BulletItem(
                            id="pb-3",
                            label="协议设计：",
                            text="设计 `SSE` **4 类事件协议**（`progress / delta / final / error`），以增量帧与终态帧解耦渲染，消除流式中断后的前端状态残留。",
                            claim_id="demo-claim-003",
                        ),
                        BulletItem(
                            id="pb-4",
                            label="溯源与验证：",
                            text="实现回答引用片段高亮定位与 **2 套响应式阅读视图**，完成浏览器端异常断连回归测试。",
                            level=1,
                            claim_id="demo-claim-003",
                        ),
                    ],
                )
            ],
            skills=_shared_skills(),
            school=_shared_school(),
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
            body="面试前确认离线评测脚本的样本量（120 条）与硬件配置口径。",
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

    interviews_repo = InterviewSessionRepository(db)
    if interviews_repo.get("demo-interview-001") is None:
        interviews_repo.create(
            InterviewSessionRecord(
                id="demo-interview-001",
                resume_id=tech_resume.id,
                match_id="demo-match-001",
                thread_id="thread-demo-interview-001",
                mode="grill",
                status="completed",
                contract=InterviewContract(
                    role="AI 应用开发工程师",
                    round="技术面",
                    duration_minutes=30,
                    question_budget=6,
                    max_followups_per_claim=3,
                    feedback_policy="immediate",
                    hint_policy="on_request",
                    claim_queue=["demo-claim-001", "demo-claim-002", "demo-claim-003"],
                ),
                jd_matrix=[
                    JdCapabilityItem(
                        capability="RAG 混合检索与离线评测",
                        resume_evidence="demo-claim-001（120 条样本，P95 1.8s → 650ms）",
                        status="有证据",
                        interview_action="深挖基线口径、长表格切分取舍与个人边界",
                    ),
                    JdCapabilityItem(
                        capability="异步任务状态机与故障容错",
                        resume_evidence="demo-claim-002（3 次退避重试，12 组故障注入）",
                        status="部分证据",
                        interview_action="追问幂等键设计与回调超时补偿路径",
                    ),
                ],
                turns=[
                    InterviewTurn(
                        turn_index=1,
                        question_id="demo-claim-001-01",
                        claim_id="demo-claim-001",
                        claim_type="Metric",
                        angle="指标口径",
                        question="简历中提到混合检索把 P95 延迟从 1.8s 降到 650ms、Top-5 命中率 91%，请说明优化前后的评测口径、样本量以及你亲自负责的范围。",
                        answer="基线与优化后都跑在同一套 3 项回归评测集共 120 条样本上；我把耗时的离线文档解析和在线检索拆成独立 FastAPI 入口，先粗排再做 BGE 重排，个人负责检索与重排链路，不涉及底层模型训练。",
                        assessment_status="verified",
                        evidence_found=[
                            "明确了 120 条离线回归样本集与前后同口径对比",
                            "清晰划清个人负责检索与重排链路，不越界认领模型训练",
                        ],
                        missing=[],
                        contradictions=[],
                        next_action="next_claim",
                        feedback="指标口径、拆分动作与个人边界都很扎实，该 Claim 已通过验证。",
                    ),
                    InterviewTurn(
                        turn_index=2,
                        question_id="demo-claim-002-02",
                        claim_id="demo-claim-002",
                        claim_type="Architecture",
                        angle="故障与幂等",
                        question="你在异步任务调度状态机中做了 3 次指数退避重试，如果 Worker 写库后发 ACK 前崩溃，怎么保证重复执行率为 0？",
                        answer="我们在任务表里记录了状态字段，重试的时候会检查是不是已经完成了，然后用 12 组故障注入脚本跑了一遍。",
                        assessment_status="partial",
                        evidence_found=[
                            "说明了借助任务状态表做幂等检查与 12 组故障注入演练",
                        ],
                        missing=[
                            "未说明唯一幂等键构造与并发竞争下的数据库 CAS / 唯一索引约束",
                            "未说明假死/超长任务的租约回收机制",
                        ],
                        contradictions=[],
                        next_action="review",
                        feedback="方向正确，但高并发下仅靠先查后改会有竞态，建议补齐唯一幂等键与状态流转原子约束细节。",
                    ),
                ],
                claim_assessments={
                    "demo-claim-001": ClaimAssessment(
                        claim_id="demo-claim-001",
                        claim_type="Metric",
                        source_label="示例智能检索平台 · 混合检索 P95 1.8s → 650ms",
                        node_id="projects.proj-1.bullets.pb-1",
                        status="verified",
                        evidence_found=[
                            "明确 120 条离线回归集同口径评测",
                            "清晰划分个人职责边界（检索与重排链路）",
                        ],
                        followup_depth=1,
                        last_question_id="demo-claim-001-01",
                    ),
                    "demo-claim-002": ClaimAssessment(
                        claim_id="demo-claim-002",
                        claim_type="Architecture",
                        source_label="示例云研发 · 异步任务状态机与 3 次退避重试",
                        node_id="experience.exp-1.sub_projects.sub-1.bullets.sb-1",
                        status="partial",
                        evidence_found=["说明了任务状态表幂等思路与 12 组故障注入演练"],
                        missing=[
                            "缺少并发场景下的唯一幂等键与状态转移原子性（CAS/唯一约束）说明",
                            "缺少 Worker 失联后的超时租约回收细节",
                        ],
                        followup_depth=1,
                        last_question_id="demo-claim-002-02",
                    ),
                    "demo-claim-003": ClaimAssessment(
                        claim_id="demo-claim-003",
                        claim_type="Technical",
                        source_label="示例智能检索平台 · SSE 4 类事件协议与引用溯源",
                        node_id="projects.proj-1.bullets.pb-3",
                        status="not_covered",
                    ),
                },
                review_report=InterviewReviewReport(
                    scope_summary="本轮示例技术面完成了 2 轮问答：覆盖 2 条核心 Claim（1 条已验证、1 条部分验证），另有 demo-claim-003 未覆盖。",
                    covered_claim_ids=["demo-claim-001", "demo-claim-002"],
                    uncovered_claim_ids=["demo-claim-003"],
                    verified_items=[
                        ReviewClaimItem(
                            claim_id="demo-claim-001",
                            source_label="示例智能检索平台 · 混合检索 P95 1.8s → 650ms",
                            status="verified",
                            evidence_summary="说清 120 条同口径评测样本、读写拆分动作与个人边界。",
                            action_advice="保留",
                            next_step="可进一步准备 60 秒精炼口述版，应对快节奏初面。",
                        )
                    ],
                    partial_items=[
                        ReviewClaimItem(
                            claim_id="demo-claim-002",
                            source_label="示例云研发 · 异步任务状态机与 3 次退避重试",
                            status="partial",
                            evidence_summary="说明了状态表思路与故障注入演练，但并发原子约束细节不足。",
                            missing=[
                                "唯一幂等键构造与数据库 CAS 条件更新",
                                "Worker 失联后的超时租约回收流程",
                            ],
                            action_advice="补知识",
                            next_step="复盘状态机 SQL 原子转移条件，并用「弱项复练」验证变体故障题。",
                        )
                    ],
                    risk_items=[],
                    next_layer_traps=[
                        "如果 RAG 并发翻倍到 20 QPS，BGE 重排阶段成为瓶颈时如何做降级？",
                        "如果异步任务回调乱序到达，状态机如何避免终态被旧消息覆盖？",
                    ],
                    priority_actions=[
                        "[补知识] demo-claim-002：补齐状态机唯一幂等键与 CAS 转移条件，避免被二面深挖并发竞态。",
                        "[待覆盖] demo-claim-003：下轮补充演练 SSE 断连重连与前端增量状态清理。",
                    ],
                    retry_queue=[
                        RetryQueueItem(
                            claim_id="demo-claim-002",
                            source_label="示例云研发 · 异步任务状态机与 3 次退避重试",
                            reason="并发原子约束与超时租约回收细节未展开",
                            recommended_angle="故障/竞态变体",
                        )
                    ],
                ),
            )
        )

    apps_repo = ApplicationRepository(db)
    snap_repo = SnapshotRepository(db)
    if apps_repo.get("demo-app-001") is None:
        import hashlib, json

        def _seed_app_snap(resume_obj: ResumeRecord, label: str) -> str:
            dump = resume_obj.content.model_dump(mode="json")
            c_json = json.dumps(dump, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            c_hash = hashlib.sha256(c_json.encode("utf-8")).hexdigest()
            snap = snap_repo.create(
                resume_id=resume_obj.id,
                trigger_type="application",
                label=label,
                content_json=c_json,
                content_hash=c_hash,
            )
            return str(snap["id"])

        snap_nebula = _seed_app_snap(tech_resume, "投递冻结：示例星云科技 · AI 应用开发工程师")
        snap_qinghe = _seed_app_snap(hr_resume, "投递冻结：示例青禾数科 · 智能金融研发工程师")
        snap_chenxing = _seed_app_snap(main_resume, "投递冻结：示例辰星智算 · 后端与 Agent 工程师")

        apps_repo.create(
            ApplicationRecord(
                id="demo-app-001",
                company="示例星云科技",
                role="AI 应用开发工程师",
                applied_date="2026-11-18",
                status="Offer",
                resume_id=tech_resume.id,
                snapshot_id=snap_nebula,
                match_id="demo-match-001",
                evidence_note="已收到正式电子 Offer 邮件，需在 2027-01-08 前书面答复。",
                next_step="向 HR 确认该 AI 平台产品线年度编制与团队稳定性后，再与青禾数科对比拍板。",
                offer_details=OfferDetails(
                    city="杭州 · 滨江",
                    deadline="2027-01-08",
                    compensation_summary="月薪 24k × 15 薪 + 签字费 1.5w；五险一金按实缴 12%，含餐饮与房补",
                    probation_note="试用期 3 个月，薪资不打折",
                    benefits_note="弹性打卡、年度体检、技术会议差旅报销",
                    uncertainties=[
                        "企业级 RAG 产品线处于商业化爬坡期，长期组织稳定性需结合财报与 HR 沟通进一步观察"
                    ],
                    negotiation_points=[
                        "可尝试以同梯队 Offer 沟通签字费或入职时间弹性",
                        "明确绩效年终奖保底月数写入补充条款",
                    ],
                    dimensions={
                        "compensation": OfferDimensionEntry(
                            fact="总包现金占比高，月薪 24k × 15 含签字费，公积金 12%",
                            score=5,
                            evidence="Offer 正式邮件正文",
                        ),
                        "growth": OfferDimensionEntry(
                            fact="核心 AI Agent/RAG 平台组，技术栈与个人方向高度吻合，直属架构师带教",
                            score=4,
                            evidence="技术二面主管交流记录",
                        ),
                        "team": OfferDimensionEntry(
                            fact="工程节奏紧凑，晚 8 点左右下班，代码评审规范",
                            score=3,
                            evidence="团队同学交流反馈",
                        ),
                        "stability": OfferDimensionEntry(
                            fact="",
                            score=None,
                            evidence="",
                            pending_question="向 HR 核实该 AI 平台产品线 2027 预算规模及近一年团队流动情况",
                        ),
                        "personal_cost": OfferDimensionEntry(
                            fact="杭州生活与租房成本适中，地铁通勤约 35 分钟",
                            score=4,
                            evidence="个人租房与通勤实测",
                        ),
                    },
                ),
            )
        )
        apps_repo.create(
            ApplicationRecord(
                id="demo-app-002",
                company="示例青禾数科",
                role="智能金融研发工程师",
                applied_date="2026-11-22",
                status="Offer",
                resume_id=hr_resume.id,
                snapshot_id=snap_qinghe,
                evidence_note="已收到 HR 电话谈薪与录用意向书，待确认具体落部门时间。",
                next_step="确认入职后是否进入知识库问答与风控 AI 小组，并与星云科技做加权取舍。",
                offer_details=OfferDetails(
                    city="上海 · 张江",
                    deadline="2027-01-10",
                    compensation_summary="月薪 19k × 14 薪 + 补充公积金 + 餐补与交通补贴",
                    probation_note="试用期 6 个月，全额薪资",
                    benefits_note="965 规律作息、免费三餐、员工过渡宿舍",
                    uncertainties=[
                        "具体业务小组需入职培训结束后双选分配，AI 相关业务占比存在不确定性"
                    ],
                    negotiation_points=[
                        "定级薪资较固定，重点争取提前锁定 AI 研发方向部门意向"
                    ],
                    dimensions={
                        "compensation": OfferDimensionEntry(
                            fact="现金总包较星云低约 20%，但福利与补充公积金较全",
                            score=3,
                            evidence="HR 录用意向书",
                        ),
                        "growth": OfferDimensionEntry(
                            fact="大平台工程规范扎实，但 AI 业务前沿度与自由度弱于初创/垂类 AI 团队",
                            score=3,
                            evidence="终面部门介绍",
                        ),
                        "team": OfferDimensionEntry(
                            fact="965 作息规律，团队协作稳定，极少无意义加班",
                            score=5,
                            evidence="往届入职学长反馈",
                        ),
                        "stability": OfferDimensionEntry(
                            fact="国有控股数科子公司，主营金融科技核心底座，抗周期极强",
                            score=5,
                            evidence="企业公开股权结构与年报",
                        ),
                        "personal_cost": OfferDimensionEntry(
                            fact="上海房租偏高，但首年提供员工宿舍缓解过渡成本",
                            score=3,
                            evidence="HR 福利说明与个人测算",
                        ),
                    },
                ),
            )
        )
        apps_repo.create(
            ApplicationRecord(
                id="demo-app-003",
                company="示例辰星智算",
                role="后端与 Agent 工程实习生",
                applied_date="2026-12-05",
                status="面试",
                resume_id=main_resume.id,
                snapshot_id=snap_chenxing,
                evidence_note="已通过在线笔试，收到技术一面视频面试邀请。",
                next_step="在「面试追问」室针对 demo-claim-002 状态机幂等细节做一轮变体复练。",
            )
        )
        apps_repo.create(
            ApplicationRecord(
                id="demo-app-004",
                company="示例远帆互联",
                role="全栈应用开发工程师",
                applied_date="2026-12-12",
                status="筛选中",
                resume_id=hr_resume.id,
                snapshot_id=snap_qinghe,
                evidence_note="官网投递系统显示「简历初筛中」。",
                next_step="若一周内无推进，补充投递同方向岗位。",
            )
        )
