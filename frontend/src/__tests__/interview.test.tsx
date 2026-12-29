import fs from "node:fs";
import path from "node:path";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { InterviewPage } from "@/pages/InterviewPage";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { InterviewSessionRecord } from "@/types/api";

function makeSampleSession(
  overrides: Partial<InterviewSessionRecord> = {},
): InterviewSessionRecord {
  return {
    id: "demo-interview-001",
    resume_id: "demo-res-tech",
    match_id: "demo-match-001",
    thread_id: "thread-demo-interview-001",
    mode: "grill",
    status: "completed",
    contract: {
      role: "AI 应用开发工程师",
      round: "技术面",
      duration_minutes: 30,
      question_budget: 6,
      max_followups_per_claim: 3,
      feedback_policy: "immediate",
      hint_policy: "on_request",
      focus_notes: "",
      source_session_id: null,
      claim_queue: ["demo-claim-001", "demo-claim-002"],
      language: "zh-CN",
    },
    jd_matrix: [
      {
        capability: "RAG 混合检索与离线评测",
        resume_evidence: "demo-claim-001",
        status: "有证据",
        interview_action: "深挖基线口径",
      },
    ],
    predicted_questions: [],
    pending_question: null,
    turns: [
      {
        turn_index: 1,
        question_id: "demo-claim-001-01",
        claim_id: "demo-claim-001",
        claim_type: "Metric",
        angle: "指标口径",
        question: "请说明 P95 延迟从 1.8s 降到 650ms 的评测口径？",
        answer: "120 条离线回归集同口径对比测得。",
        hints_used: [],
        assessment_status: "verified",
        evidence_found: ["明确 120 条离线回归样本集"],
        missing: [],
        contradictions: [],
        next_action: "next_claim",
        feedback: "指标口径清晰，已验证。",
        retry_delta: "",
        created_at: "2026-12-29T10:00:00Z",
      },
    ],
    claim_assessments: {
      "demo-claim-001": {
        claim_id: "demo-claim-001",
        claim_type: "Metric",
        source_label: "示例智能检索平台 · 混合检索优化",
        node_id: "projects.proj-1.bullets.pb-1",
        status: "verified",
        evidence_found: ["明确 120 条离线回归样本集"],
        missing: [],
        contradictions: [],
        followup_depth: 1,
        consecutive_no_new_evidence: 0,
        last_question_id: "demo-claim-001-01",
        previous_status: null,
        retry_delta: "",
      },
      "demo-claim-002": {
        claim_id: "demo-claim-002",
        claim_type: "Architecture",
        source_label: "示例云研发 · 异步任务状态机",
        node_id: "experience.exp-1.sub_projects.sub-1.bullets.sb-1",
        status: "partial",
        evidence_found: ["说明了状态表思路"],
        missing: ["缺少唯一幂等键与数据库 CAS 原子约束"],
        contradictions: [],
        followup_depth: 1,
        consecutive_no_new_evidence: 0,
        last_question_id: "demo-claim-002-02",
        previous_status: null,
        retry_delta: "",
      },
    },
    review_report: {
      scope_summary: "完成 1 轮示例问答，覆盖 2 条核心 Claim。",
      covered_claim_ids: ["demo-claim-001", "demo-claim-002"],
      uncovered_claim_ids: [],
      verified_items: [
        {
          claim_id: "demo-claim-001",
          source_label: "示例智能检索平台 · 混合检索优化",
          status: "verified",
          evidence_summary: "明确 120 条样本量与评测口径",
          missing: [],
          contradictions: [],
          action_advice: "保留",
          next_step: "准备 60 秒精炼口述版",
        },
      ],
      partial_items: [
        {
          claim_id: "demo-claim-002",
          source_label: "示例云研发 · 异步任务状态机",
          status: "partial",
          evidence_summary: "仅说明了状态表思路",
          missing: ["缺少唯一幂等键与数据库 CAS 原子约束"],
          contradictions: [],
          action_advice: "补知识",
          next_step: "补齐并发幂等键并复练变体故障题",
        },
      ],
      risk_items: [],
      next_layer_traps: ["高并发下 BGE 重排超时如何降级？"],
      priority_actions: ["补齐 demo-claim-002 并发原子约束细节"],
      retry_queue: [
        {
          claim_id: "demo-claim-002",
          source_label: "示例云研发 · 异步任务状态机",
          reason: "缺少并发幂等键细节",
          recommended_angle: "故障/竞态变体",
        },
      ],
      generated_at: "2026-12-29T10:15:00Z",
    },
    checkpoint_ready: false,
    created_at: "2026-12-29T10:00:00Z",
    updated_at: "2026-12-29T10:15:00Z",
    ...overrides,
  };
}

describe("InterviewPage Grill, Checkpoint Resume, Review & Push-to-Canvas", () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      initialized: true,
      mode: "demo",
      switchingMode: false,
      loading: false,
      error: null,
      resumes: [
        {
          id: "demo-res-tech",
          title: "林知远 · AI 应用开发（技术面版）",
          target_role: "AI 应用开发工程师",
          audience: "tech",
          paired_resume_id: null,
          match_id: "demo-match-001",
          template_family: "asu",
          template_id: "asu-default",
          content: {} as never,
          created_at: "2026-12-29T00:00:00Z",
          updated_at: "2026-12-29T00:00:00Z",
        },
      ],
      claims: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads seeded session, displays evidence review & claim ledger, pushes risk claim to canvas, and starts Retry drill", async () => {
    const initial = makeSampleSession();
    const retryActive = makeSampleSession({
      id: "int-retry-01",
      mode: "retry",
      status: "active",
      checkpoint_ready: true,
      turns: [],
      review_report: null,
      pending_question: {
        question_id: "demo-claim-002-01",
        claim_id: "demo-claim-002",
        claim_type: "Architecture",
        angle: "故障/竞态变体",
        question: "【复练变体】如果 Worker 写库后发 ACK 前崩溃，你的状态机如何保证零重复执行？",
        is_followup: false,
        is_retry_variant: true,
        scoring_contract: {
          intent: "核验并发幂等键与原子状态转移",
          required_evidence: ["唯一幂等键", "CAS 条件更新"],
          followup_triggers: [],
          stop_condition: "补齐并发原子约束",
        },
        hints_given: [],
      },
    });

    vi.spyOn(api, "getInterviews").mockResolvedValue([initial]);
    vi.spyOn(api, "getMatches").mockResolvedValue([]);
    const pushSpy = vi.spyOn(api, "pushInterviewComment").mockResolvedValue({
      resume_id: "demo-res-tech",
      node_id: "experience.exp-1.sub_projects.sub-1.bullets.sb-1",
      comment: {
        id: "cmt-1",
        resume_id: "demo-res-tech",
        node_id: "experience.exp-1.sub_projects.sub-1.bullets.sb-1",
        claim_id: "demo-claim-002",
        quote_text: "异步任务状态机",
        author_type: "user",
        severity: "warning",
        body: "[面试复盘 · 技术面] 缺失证据：缺少唯一幂等键与数据库 CAS 原子约束",
        suggested_text: null,
        status: "open",
        created_at: "2026-12-29T10:20:00Z",
        updated_at: "2026-12-29T10:20:00Z",
      },
    });
    const startSpy = vi
      .spyOn(api, "streamInterviewStart")
      .mockImplementation(async (_req, onEvent) => {
        onEvent({ event: "progress", data: { stage: "generating", message: "正在生成变体复练题..." } });
        onEvent({ event: "final", data: { session: retryActive, redacted_pii: false } });
      });
    const turnSpy = vi
      .spyOn(api, "streamInterviewTurn")
      .mockImplementation(async (_sid, req, onEvent) => {
        if (req.action === "hint") {
          onEvent({
            event: "final",
            data: {
              session: {
                ...retryActive,
                pending_question: {
                  ...retryActive.pending_question!,
                  hints_given: ["建议按『唯一幂等键 → 数据库唯一约束/CAS → 超时补偿』三步回答。"],
                },
              },
              redacted_pii: false,
            },
          });
          return;
        }
        onEvent({
          event: "final",
          data: {
            session: {
              ...retryActive,
              status: "completed",
              checkpoint_ready: false,
              pending_question: null,
              turns: [
                {
                  turn_index: 1,
                  question_id: "demo-claim-002-01",
                  claim_id: "demo-claim-002",
                  claim_type: "Architecture",
                  angle: "故障/竞态变体",
                  question: retryActive.pending_question!.question,
                  answer: req.answer ?? "",
                  hints_used: [],
                  assessment_status: "verified",
                  evidence_found: ["说明了唯一索引与 CAS 更新"],
                  missing: [],
                  contradictions: [],
                  next_action: "review",
                  feedback: "并发幂等细节已补齐。",
                  retry_delta: "已从部分验证升级为已验证。",
                  created_at: "2026-12-29T10:25:00Z",
                },
              ],
            },
            redacted_pii: false,
          },
        });
      });

    render(
      <MemoryRouter initialEntries={["/interview"]}>
        <Routes>
          <Route path="/interview" element={<InterviewPage />} />
          <Route path="/interview/:sessionId" element={<InterviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("模拟面试追问室")).toBeInTheDocument();
    expect(await screen.findByText(/完成 1 轮示例问答/)).toBeInTheDocument();

    // Ensure <= 2 prominent solid bg-brand buttons render simultaneously in completed review state
    const prominentButtons = screen
      .getAllByRole("button")
      .filter((btn) => btn.className.split(/\s+/).includes("bg-brand"));
    expect(prominentButtons.length).toBeLessThanOrEqual(2);

    // Push weak claim back to resume canvas comments
    const pushBtn = screen.getAllByRole("button", { name: /推回简历批注/ })[0];
    fireEvent.click(pushBtn);
    await waitFor(() => {
      expect(pushSpy).toHaveBeenCalledWith("demo-interview-001", {
        claim_id: "demo-claim-002",
      });
    });
    expect(await screen.findByText(/已写入简历画布批注/)).toBeInTheDocument();

    // Launch Retry drill from Review report
    fireEvent.click(
      screen.getByRole("button", { name: /一键发起弱项复练（变体\/反事实）/ }),
    );
    await waitFor(() => {
      expect(startSpy).toHaveBeenCalled();
    });
    expect(await screen.findByText(/LangGraph 断点已保护/)).toBeInTheDocument();
    expect(screen.getByText(/如果 Worker 写库后发 ACK 前崩溃/)).toBeInTheDocument();

    // Request hint
    fireEvent.click(screen.getByRole("button", { name: /答题结构提示/ }));
    expect(
      await screen.findByText(/唯一幂等键 → 数据库唯一约束\/CAS/),
    ).toBeInTheDocument();

    // Submit answer
    const textarea = screen.getByPlaceholderText(/像真实面试一样用自己的话作答/);
    fireEvent.change(textarea, {
      target: { value: "用 task_id+attempt 做唯一索引并在状态表用 CAS 原子更新。" },
    });
    fireEvent.click(screen.getByRole("button", { name: /提交回答/ }));

    await waitFor(() => {
      expect(turnSpy).toHaveBeenCalledWith(
        "int-retry-01",
        expect.objectContaining({ action: "answer" }),
        expect.any(Function),
        expect.any(AbortSignal),
      );
    });
    expect(await screen.findByText(/已从部分验证升级为已验证/)).toBeInTheDocument();
  });

  it("contains zero hardcoded dark hex patches, duplicated logos, or glass-on-content misuse in InterviewPage.tsx", () => {
    const file = fs.readFileSync(
      path.resolve(__dirname, "../pages/InterviewPage.tsx"),
      "utf8",
    );
    for (const forbidden of [
      "#232952",
      "#143937",
      "#202749",
      "#231f47",
      "text-[#38bdf8]",
      "accent-[#ec4899]",
      "BowRibbonIcon",
      "bow-glass",
      "backdrop-blur",
    ]) {
      expect(file).not.toContain(forbidden);
    }
  });
});
