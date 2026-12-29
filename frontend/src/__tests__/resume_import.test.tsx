import fs from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResumeImportDialog } from "@/components/import/ResumeImportDialog";
import { LedgerPage } from "@/pages/LedgerPage";
import { StudioPage } from "@/pages/StudioPage";
import { api } from "@/lib/api";
import { useStudioStore } from "@/stores/useStudioStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type {
  AiConfigResponse,
  AiResumeImportSseEvent,
  ResumeImportCommitResponse,
  ResumeImportPreview,
  TemplatesResponse,
} from "@/types/api";

const CONFIGURED_AI: AiConfigResponse = {
  base_url: "http://127.0.0.1:3425/v1",
  model: "gpt-4o-mini",
  has_api_key: true,
  api_key_masked: "sk-***",
  redact_pii: true,
  configured: true,
  env_file: ".env",
};

const UNCONFIGURED_AI: AiConfigResponse = {
  base_url: "",
  model: "",
  has_api_key: false,
  api_key_masked: "",
  redact_pii: true,
  configured: false,
  env_file: ".env",
};

const SAMPLE_TEMPLATES: TemplatesResponse = {
  html: [
    {
      id: "asu-default",
      name: "ASu 单栏高密度",
      family: "asu",
      category: "技术岗",
      body_classes: "",
      layout_mode: "asu-single",
      default_pages: "one-page",
      english_subtitles: false,
      source_relpath: "asu-resume/template.html",
      description: "默认技术岗单栏高密度模板",
    },
  ],
  latex: [],
};

const SAMPLE_PREVIEW: ResumeImportPreview = {
  source_format: "text",
  source_label: "直接粘贴文本",
  char_count: 145,
  page_count: null,
  truncated: false,
  model: "gpt-4o-mini",
  redacted_pii: true,
  retries_used: 0,
  warnings: [
    "确定性数字核验发现原文未出现的指标（99.9%），已标红警示，请核对修改后再入库。",
  ],
  suggested_title: "林知远 · AI 全栈主简历",
  suggested_target_role: "AI 全栈开发工程师",
  profile: {
    name: "林知远",
    target_role: "AI 全栈开发工程师",
    headline_items: [],
    city: "杭州",
    birth_date: "",
    political_status: "",
    language: "",
    phone: "13800138000",
    email: "lin@example.com",
    wechat_or_portfolio: "",
    photo: "",
  },
  claims: [
    {
      temp_id: "imp-1",
      selected: true,
      category: "项目",
      tags: ["FastAPI", "RAG"],
      source_fact: "构建 DocFlow 私有知识库，可用性 99.9%。",
      candidate_wording: "基于 FastAPI 构建 DocFlow 私有知识库，可用性 99.9%。",
      responsibility_level: "负责模块",
      verification_status: "待确认",
      allowed_uses: ["简历", "面试"],
      boundary: "后端检索与 API",
      risk_notes: ["检测到简历原文未出现的数字/指标（99.9%），请核对后再确认。"],
      drifted_metrics: ["99.9%"],
      duplicate_of_claim_id: null,
      duplicate_similarity: 0,
      duplicate_action: "create",
    },
    {
      temp_id: "imp-2",
      selected: true,
      category: "实习",
      tags: ["Redis"],
      source_fact: "负责缓存与限流模块维护",
      candidate_wording: "负责多级缓存与限流模块开发维护",
      responsibility_level: "负责模块",
      verification_status: "待确认",
      allowed_uses: ["简历", "面试"],
      boundary: "缓存模块",
      risk_notes: [],
      drifted_metrics: [],
      duplicate_of_claim_id: "claim-existing-01",
      duplicate_similarity: 0.88,
      duplicate_action: "skip",
    },
  ],
  resume_draft: {
    schema_version: 1,
    template: {
      family: "asu",
      template_id: "asu-default",
      page_mode: "paged",
      layout: "one-page",
      fit: { spacing: "normal", line_height: "normal", scale: 1 },
      section_order: ["education", "experience", "projects", "skills", "school"],
      hidden_sections: ["self_evaluation"],
      sidebar_sections: ["education", "skills", "school"],
      page_break_before: [],
    },
    profile: {
      name: "林知远",
      target_role: "AI 全栈开发工程师",
      headline_items: [],
      city: "杭州",
      birth_date: "",
      political_status: "",
      language: "",
      phone: "13800138000",
      email: "lin@example.com",
      wechat_or_portfolio: "",
      photo: "",
    },
    education: [],
    experience: [],
    projects: [
      {
        id: "proj-1",
        organization: "",
        logo: "",
        name: "DocFlow 私有知识库",
        subtitle: "",
        dates: "2025.03 - 2025.11",
        url: "",
        bullets: [
          {
            id: "proj-1-b1",
            label: "检索架构：",
            text: "基于 FastAPI 构建 DocFlow 私有知识库",
            level: 0,
            claim_id: "imp-1",
          },
        ],
      },
    ],
    skills: [],
    school: [],
    self_evaluation: [],
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ResumeImportDialog", () => {
  it("shows LLM API prerequisite gate with settings navigation when AI config is unconfigured", async () => {
    vi.spyOn(api, "getAiConfig").mockResolvedValue(UNCONFIGURED_AI);
    vi.spyOn(api, "getTemplates").mockResolvedValue(SAMPLE_TEMPLATES);

    render(
      <MemoryRouter initialEntries={["/ledger"]}>
        <Routes>
          <Route
            path="/ledger"
            element={
              <ResumeImportDialog
                open={true}
                onOpenChange={vi.fn()}
                defaultMode="ledger_only"
              />
            }
          />
          <Route path="/settings" element={<div>设置页已打开</div>} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/请先配置大模型 API/),
      ).toBeInTheDocument();
    });

    const gotoBtn = screen.getByRole("button", { name: /前往设置配置 API/ });
    fireEvent.click(gotoBtn);
    await waitFor(() => {
      expect(screen.getByText("设置页已打开")).toBeInTheDocument();
    });
  });

  it("streams resume parse stages and supports AbortController cancel without stuck loading state", async () => {
    vi.spyOn(api, "getAiConfig").mockResolvedValue(CONFIGURED_AI);
    vi.spyOn(api, "getTemplates").mockResolvedValue(SAMPLE_TEMPLATES);

    let aborted = false;
    vi.spyOn(api, "streamResumeImportParse").mockImplementation(
      async (_input, onEvent, signal) => {
        onEvent({
          event: "stage",
          data: { stage: "extract", message: "已完成原文提取" },
        });
        onEvent({
          event: "stage",
          data: { stage: "parse", message: "正在调用模型拆解简历..." },
        });
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      },
    );

    render(
      <MemoryRouter>
        <ResumeImportDialog
          open={true}
          onOpenChange={vi.fn()}
          defaultMode="ledger_only"
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "粘贴文本" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "粘贴文本" }));
    const textarea = screen.getByLabelText("粘贴简历全文");
    fireEvent.change(textarea, {
      target: {
        value:
          "林知远 AI 全栈工程师 负责基于 FastAPI 与 LangGraph 构建私有知识库与检索链路优化。",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /开始 AI 拆解/ }));

    await waitFor(() => {
      expect(screen.getByText("正在调用模型拆解简历...")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /取消解析/ }));

    await waitFor(() => {
      expect(aborted).toBe(true);
      expect(screen.getByRole("button", { name: /开始 AI 拆解/ })).toBeEnabled();
    });
  });

  it("renders preview with drifted metric warning, duplicate skip badge, inline editing, and commits selected mode", async () => {
    vi.spyOn(api, "getAiConfig").mockResolvedValue(CONFIGURED_AI);
    vi.spyOn(api, "getTemplates").mockResolvedValue(SAMPLE_TEMPLATES);

    vi.spyOn(api, "streamResumeImportParse").mockImplementation(
      async (_input, onEvent) => {
        const events: AiResumeImportSseEvent[] = [
          { event: "stage", data: { stage: "extract", message: "提取完成" } },
          { event: "final", data: SAMPLE_PREVIEW },
        ];
        for (const ev of events) onEvent(ev);
      },
    );

    const commitResult: ResumeImportCommitResponse = {
      mode: "ledger_and_resume",
      created_claims_count: 1,
      updated_claims_count: 0,
      skipped_claims_count: 1,
      claims: [],
      resume: {
        id: "resume-new-01",
        title: "林知远 · AI 全栈主简历",
        target_role: "AI 全栈开发工程师",
        audience: "general",
        template_family: "asu",
        template_id: "asu-default",
        content: SAMPLE_PREVIEW.resume_draft,
      },
      bound_nodes_count: 1,
    };
    const commitSpy = vi
      .spyOn(api, "commitResumeImport")
      .mockResolvedValue(commitResult);
    const onCompleted = vi.fn();

    render(
      <MemoryRouter>
        <ResumeImportDialog
          open={true}
          onOpenChange={vi.fn()}
          defaultMode="ledger_only"
          onCompleted={onCompleted}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "粘贴文本" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "粘贴文本" }));
    fireEvent.change(screen.getByLabelText("粘贴简历全文"), {
      target: {
        value:
          "林知远 AI 全栈工程师，负责 FastAPI 私有知识库检索链路与多级缓存开发。",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始 AI 拆解/ }));

    await waitFor(() => {
      expect(screen.getByText(/原文未见数字：99\.9%/)).toBeInTheDocument();
    });

    // Inline edit the candidate wording to fix the drifted metric
    const wordingBox = screen.getByDisplayValue(
      "基于 FastAPI 构建 DocFlow 私有知识库，可用性 99.9%。",
    );
    fireEvent.change(wordingBox, {
      target: { value: "基于 FastAPI 构建 DocFlow 私有知识库与检索链路。" },
    });

    expect(screen.getByText(/疑似重复.*claim-existing-01/)).toBeInTheDocument();

    // Switch commit mode from ledger_only -> ledger_and_resume using accessible radiogroup
    const modeGroup = screen.getByRole("radiogroup", { name: "选择入库方式" });
    expect(modeGroup).toBeInTheDocument();
    const bothRadio = screen.getByRole("radio", {
      name: /拆入事实账本 \+ 生成已关联主简历/,
    });
    fireEvent.click(bothRadio);
    expect(bothRadio).toHaveAttribute("aria-checked", "true");

    // Verify resume title input appears when ledger_and_resume is active
    const titleInput = screen.getByLabelText("新主简历标题") as HTMLInputElement;
    expect(titleInput.value).toBe("林知远 · AI 全栈主简历");

    fireEvent.click(screen.getByRole("button", { name: /确认入库并生成主简历/ }));

    await waitFor(() => {
      expect(commitSpy).toHaveBeenCalledTimes(1);
      expect(onCompleted).toHaveBeenCalledWith(commitResult);
    });

    const sentReq = commitSpy.mock.calls[0][0];
    expect(sentReq.mode).toBe("ledger_and_resume");
    expect(sentReq.claims).toHaveLength(2);
    expect(sentReq.claims[0].candidate_wording).toBe(
      "基于 FastAPI 构建 DocFlow 私有知识库与检索链路。",
    );
    expect(sentReq.claims[0].verification_status).toBe("待确认");
    expect(sentReq.claims[1].duplicate_action).toBe("skip");
  });

  it("enforces Apple HIG dialog rules in ResumeImportDialog source", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/import/ResumeImportDialog.tsx"),
      "utf-8",
    );
    expect(src).not.toContain("text-[10px]");
    expect(src).not.toMatch(/\bbg-white\b/);
    expect(src).not.toMatch(/bg-brand-soft[^\n"]*text-brand(?!-)/);
  });

  it("LedgerPage renders AI 导入简历 trigger, defaults to ledger_only, and refreshes workspace after commit", async () => {
    vi.spyOn(api, "getAiConfig").mockResolvedValue(CONFIGURED_AI);
    vi.spyOn(api, "getTemplates").mockResolvedValue(SAMPLE_TEMPLATES);
    const fetchClaims = vi.fn().mockResolvedValue(undefined);
    const fetchResumes = vi.fn().mockResolvedValue(undefined);

    useWorkspaceStore.setState({
      initialized: true,
      mode: "demo",
      claims: [],
      resumes: [],
      loading: false,
      switchingMode: false,
      fetchClaims,
      fetchResumes,
    });

    vi.spyOn(api, "streamResumeImportParse").mockImplementation(
      async (_input, onEvent) => {
        onEvent({ event: "final", data: SAMPLE_PREVIEW });
      },
    );
    vi.spyOn(api, "commitResumeImport").mockResolvedValue({
      mode: "ledger_only",
      created_claims_count: 1,
      updated_claims_count: 0,
      skipped_claims_count: 1,
      claims: [],
      resume: null,
      bound_nodes_count: 0,
    });

    render(
      <MemoryRouter initialEntries={["/ledger"]}>
        <Routes>
          <Route path="/ledger" element={<LedgerPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const trigger = screen.getByRole("button", { name: /AI 导入简历/ });
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "粘贴文本" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "粘贴文本" }));
    fireEvent.change(screen.getByLabelText("粘贴简历全文"), {
      target: {
        value:
          "林知远 AI 全栈工程师 负责基于 FastAPI 与 LangGraph 构建私有知识库与检索链路。",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始 AI 拆解/ }));

    await waitFor(() => {
      const ledgerOnlyRadio = screen.getByRole("radio", { name: /仅拆入事实账本/ });
      expect(ledgerOnlyRadio).toHaveAttribute("aria-checked", "true");
    });

    fireEvent.click(screen.getByRole("button", { name: /确认仅写入事实账本/ }));

    await waitFor(() => {
      expect(fetchClaims).toHaveBeenCalledTimes(1);
    });
  });

  it("StudioPage renders AI 导入简历 in empty state and Manage popover, defaulting to ledger_and_resume", async () => {
    vi.spyOn(api, "getAiConfig").mockResolvedValue(CONFIGURED_AI);
    vi.spyOn(api, "getTemplates").mockResolvedValue(SAMPLE_TEMPLATES);
    const fetchClaims = vi.fn().mockResolvedValue(undefined);
    const fetchResumes = vi.fn().mockResolvedValue(undefined);

    useWorkspaceStore.setState({
      initialized: true,
      mode: "demo",
      claims: [],
      resumes: [],
      templates: SAMPLE_TEMPLATES,
      loading: false,
      switchingMode: false,
      fetchClaims,
      fetchResumes,
    });
    useStudioStore.setState({ resume: null, loading: false, loadError: null });

    vi.spyOn(api, "streamResumeImportParse").mockImplementation(
      async (_input, onEvent) => {
        onEvent({ event: "final", data: SAMPLE_PREVIEW });
      },
    );

    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <Routes>
          <Route path="/studio" element={<StudioPage />} />
          <Route path="/studio/:resumeId" element={<StudioPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const trigger = screen.getByRole("button", { name: /AI 导入简历/ });
    fireEvent.click(trigger);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "粘贴文本" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "粘贴文本" }));
    fireEvent.change(screen.getByLabelText("粘贴简历全文"), {
      target: {
        value:
          "林知远 AI 全栈工程师 负责基于 FastAPI 与 LangGraph 构建私有知识库与检索链路。",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始 AI 拆解/ }));

    await waitFor(() => {
      const bothRadio = screen.getByRole("radio", {
        name: /拆入事实账本 \+ 生成已关联主简历/,
      });
      expect(bothRadio).toHaveAttribute("aria-checked", "true");
    });
  });

  it("recovers cleanly from premature SSE EOF without leaving dialog stuck in parsing state", async () => {
    vi.spyOn(api, "getAiConfig").mockResolvedValue(CONFIGURED_AI);
    vi.spyOn(api, "getTemplates").mockResolvedValue(SAMPLE_TEMPLATES);
    vi.spyOn(api, "streamResumeImportParse").mockImplementation(
      async (_input, onEvent) => {
        onEvent({
          event: "stage",
          data: { stage: "parse", message: "正在拆解..." },
        });
        // Stream resolves cleanly with EOF without emitting final or error
      },
    );

    render(
      <MemoryRouter>
        <ResumeImportDialog
          open={true}
          onOpenChange={vi.fn()}
          defaultMode="ledger_only"
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "粘贴文本" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "粘贴文本" }));
    fireEvent.change(screen.getByLabelText("粘贴简历全文"), {
      target: {
        value:
          "林知远 AI 全栈工程师 负责基于 FastAPI 与 LangGraph 构建私有知识库与检索链路。",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始 AI 拆解/ }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/中断|未收到/);
      expect(screen.getByRole("button", { name: /开始 AI 拆解/ })).toBeEnabled();
    });
  });

  it("shows retryable error when getAiConfig fails instead of falsely claiming API unconfigured", async () => {
    const cfgSpy = vi
      .spyOn(api, "getAiConfig")
      .mockRejectedValueOnce(new Error("后端暂不可用"))
      .mockResolvedValueOnce(CONFIGURED_AI);
    vi.spyOn(api, "getTemplates").mockResolvedValue(SAMPLE_TEMPLATES);

    render(
      <MemoryRouter>
        <ResumeImportDialog
          open={true}
          onOpenChange={vi.fn()}
          defaultMode="ledger_only"
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/检查大模型配置失败/)).toBeInTheDocument();
    });
    expect(screen.queryByText("请先配置大模型 API")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /重试检测/ }));

    await waitFor(() => {
      expect(cfgSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "粘贴文本" })).toBeInTheDocument();
    });
  });

  it("allows inline editing of claim.boundary and sends edited boundary on commit", async () => {
    vi.spyOn(api, "getAiConfig").mockResolvedValue(CONFIGURED_AI);
    vi.spyOn(api, "getTemplates").mockResolvedValue(SAMPLE_TEMPLATES);
    vi.spyOn(api, "streamResumeImportParse").mockImplementation(
      async (_input, onEvent) => {
        onEvent({ event: "final", data: SAMPLE_PREVIEW });
      },
    );
    const commitSpy = vi.spyOn(api, "commitResumeImport").mockResolvedValue({
      mode: "ledger_only",
      created_claims_count: 1,
      updated_claims_count: 0,
      skipped_claims_count: 1,
      claims: [],
      resume: null,
      bound_nodes_count: 0,
    });

    render(
      <MemoryRouter>
        <ResumeImportDialog
          open={true}
          onOpenChange={vi.fn()}
          defaultMode="ledger_only"
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "粘贴文本" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "粘贴文本" }));
    fireEvent.change(screen.getByLabelText("粘贴简历全文"), {
      target: {
        value:
          "林知远 AI 全栈工程师 负责基于 FastAPI 与 LangGraph 构建私有知识库与检索链路。",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /开始 AI 拆解/ }));

    await waitFor(() => {
      expect(screen.getByDisplayValue("后端检索与 API")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByDisplayValue("后端检索与 API"), {
      target: { value: "仅负责 FastAPI 检索与接口层，不含底层模型训练" },
    });

    fireEvent.click(screen.getByRole("button", { name: /确认仅写入事实账本/ }));

    await waitFor(() => {
      expect(commitSpy).toHaveBeenCalledTimes(1);
    });
    expect(commitSpy.mock.calls[0][0].claims[0].boundary).toBe(
      "仅负责 FastAPI 检索与接口层，不含底层模型训练",
    );
  });
});
