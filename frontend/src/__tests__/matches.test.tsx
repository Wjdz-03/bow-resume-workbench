import fs from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatchesPage } from "@/pages/MatchesPage";
import { api } from "@/lib/api";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type {
  AiJobMatchSseEvent,
  ClaimRecord,
  JobMatchRecord,
  ResumeRecord,
} from "@/types/api";

const SAMPLE_CLAIMS: ClaimRecord[] = [
  {
    id: "demo-claim-001",
    category: "项目",
    tags: ["RAG"],
    source_fact: "混合检索 P95 延迟从 1.8s 降至 650ms。",
    candidate_wording: "主导混合检索链路优化，P95 延迟由 1.8s 降至 650ms。",
    sources: [{ type: "repository", location: "https://example.com/repo", public: true }],
    responsibility_level: "主导方案或交付",
    verification_status: "已确认",
    allowed_uses: ["简历"],
    interview_details: { decisions: [], difficulties: [], verification: [], result: null },
    boundary: "负责检索服务。",
    risk_notes: [],
    last_verified: "2026-12-01",
  },
];

const SAMPLE_RESUME: ResumeRecord = {
  id: "demo-res-main",
  title: "林知远 · ASu 默认主简历",
  target_role: "AI 应用开发工程师",
  audience: "general",
  template_family: "asu",
  template_id: "asu-default",
  content: {
    schema_version: 1,
    template: {
      family: "asu",
      template_id: "asu-default",
      page_mode: "paged",
      layout: "one-page",
      fit: { spacing: "normal", line_height: "normal", scale: 1 },
      section_order: ["education", "experience", "projects", "skills", "school"],
      hidden_sections: [],
      sidebar_sections: ["education", "skills", "school"],
      page_break_before: [],
    },
    profile: {
      name: "林知远",
      target_role: "AI 应用开发工程师",
      headline_items: ["2027 届硕士"],
      city: "杭州市",
      birth_date: "",
      political_status: "",
      language: "CET-6",
      phone: "138-0000-0001",
      email: "lin@example.com",
      wechat_or_portfolio: "https://github.com/lin-demo",
      photo: "",
    },
    education: [],
    experience: [],
    projects: [],
    skills: [],
    school: [],
    self_evaluation: [],
  },
};

const SAMPLE_MATCH: JobMatchRecord = {
  id: "demo-match-001",
  company: "示例星云科技",
  role: "AI 应用开发工程师",
  jd_text: "负责 RAG 混合检索与异步任务调度。",
  captured_at: "2026-12-15",
  verdict: "补充材料后投递",
  hard_requirements: [
    {
      id: "hr-1",
      requirement: "计算机相关硕士",
      status: "已满足",
      evidence: "示例大学软件工程硕士",
      note: "",
    },
  ],
  matrix: [
    {
      id: "mx-1",
      requirement: "RAG 混合检索优化",
      importance: "核心必备",
      status: "已匹配",
      claim_ids: ["demo-claim-001"],
      evidence: "P95 降至 650ms",
      risk_or_next_step: "置顶展示",
    },
    {
      id: "mx-2",
      requirement: "异步任务幂等重试",
      importance: "核心必备",
      status: "表达缺口",
      claim_ids: ["demo-claim-001"],
      evidence: "状态机重试",
      risk_or_next_step: "补充业务稳定性价值",
    },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MatchesPage JD analysis and resume derivation", () => {
  it("loads matches, streams AI analysis, and derives dual resumes", async () => {
    const fetchResumesMock = vi.fn().mockResolvedValue([SAMPLE_RESUME]);
    useWorkspaceStore.setState({
      mode: "demo",
      initialized: true,
      switchingMode: false,
      claims: SAMPLE_CLAIMS,
      resumes: [SAMPLE_RESUME],
      fetchResumes: fetchResumesMock,
    });

    vi.spyOn(api, "getMatches").mockResolvedValue([SAMPLE_MATCH]);
    const aiSpy = vi
      .spyOn(api, "streamJobMatchAnalysis")
      .mockImplementation(async (_req, onEvent: (e: AiJobMatchSseEvent) => void) => {
        onEvent({ event: "stage", data: { stage: "analyzing", label: "拆解要求—证据矩阵" } });
        onEvent({
          event: "result",
          data: {
            match: { ...SAMPLE_MATCH, verdict: "建议投递" },
            validation_notes: [],
            model: "gpt-4o-mini",
            redacted_pii: true,
          },
        });
        onEvent({ event: "done", data: { ok: true } });
      });

    const deriveSpy = vi.spyOn(api, "deriveResumeFromMatch").mockResolvedValue({
      created_resumes: [
        { ...SAMPLE_RESUME, id: "res-derived-hr", audience: "hr", match_id: "demo-match-001" },
        { ...SAMPLE_RESUME, id: "res-derived-tech", audience: "tech", match_id: "demo-match-001" },
      ],
      attached_comment_count: 2,
      reordered_experience: false,
      reordered_projects: true,
      recommended_claim_ids: [],
    });

    render(
      <MemoryRouter initialEntries={["/matches/demo-match-001"]}>
        <Routes>
          <Route path="/matches" element={<MatchesPage />} />
          <Route path="/matches/:matchId" element={<MatchesPage />} />
          <Route path="/studio/:resumeId" element={<div>Studio Landed</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.getByDisplayValue("示例星云科技")).toBeTruthy(),
    );
    expect(screen.getByDisplayValue("RAG 混合检索优化")).toBeTruthy();

    // Trigger AI analysis
    fireEvent.click(screen.getByRole("button", { name: "AI 智能分析 JD" }));
    await waitFor(() => expect(aiSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(/AI 匹配分析完成/)).toBeTruthy());

    // Open Derive dialog and submit dual derivation
    fireEvent.click(screen.getByRole("button", { name: "一键派生岗位简历" }));
    await waitFor(() =>
      expect(screen.getByText("一键派生岗位定制简历")).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole("button", { name: "确认派生并进入工作室" }));

    await waitFor(() => expect(deriveSpy).toHaveBeenCalledTimes(1));
    expect(deriveSpy).toHaveBeenCalledWith(
      "demo-match-001",
      expect.objectContaining({
        source_resume_id: "demo-res-main",
        edition: "dual",
        attach_gap_comments: true,
      }),
    );
    await waitFor(() => expect(screen.getByText("Studio Landed")).toBeTruthy());
  });

  it("enforces Apple HIG hygiene rules in MatchesPage.tsx (no duplicate logo, no glass on cards, no legacy neon buttons)", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../pages/MatchesPage.tsx"),
      "utf8",
    );
    for (const forbidden of [
      "BowRibbonIcon",
      "bow-cta-gradient",
      "bow-rose-pill",
      'variant="indigo"',
      "bow-glass",
      "backdrop-blur",
    ]) {
      expect(src).not.toContain(forbidden);
    }
  });
});
