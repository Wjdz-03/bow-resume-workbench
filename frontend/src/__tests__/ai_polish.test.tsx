import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiPolishDialog,
  computeInlineDiff,
} from "@/components/studio/AiPolishDialog";
import { SettingsPage } from "@/pages/SettingsPage";
import { api } from "@/lib/api";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type {
  AiPolishResult,
  AiPolishSseEvent,
  ClaimRecord,
  ResumeCommentRecord,
  ResumeRecord,
} from "@/types/api";

const SAMPLE_RESUME: ResumeRecord = {
  id: "demo-res-hr",
  title: "林知远 · HR 版",
  target_role: "AI 应用开发工程师",
  audience: "hr",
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
      email: "linzhiyuan@example.com",
      wechat_or_portfolio: "https://github.com/lin-demo",
      photo: "fictional-resume-photo.png",
    },
    education: [],
    experience: [],
    projects: [
      {
        id: "proj-1",
        organization: "示例开源项目",
        logo: "",
        name: "示例智能检索平台",
        subtitle: "端到端问答",
        dates: "2025.01 - 2025.06",
        url: "",
        bullets: [
          {
            id: "pb-1",
            label: "效率提升：",
            text: "将 P95 响应延迟由 1.8s 降至 650ms。",
            level: 0,
            claim_id: "demo-claim-001",
          },
        ],
      },
    ],
    skills: [],
    school: [],
    self_evaluation: [],
  },
};

const SAMPLE_CLAIM: ClaimRecord = {
  id: "demo-claim-001",
  category: "项目",
  tags: ["RAG"],
  source_fact: "在 3 项回归评测集上将 P95 延迟从 1.8s 降至 650ms。",
  candidate_wording: "将 P95 延迟由 1.8s 降至 650ms。",
  sources: [{ type: "repository", location: "https://example.com/repo", public: true }],
  responsibility_level: "主导方案或交付",
  verification_status: "已确认",
  allowed_uses: ["简历"],
  interview_details: { decisions: [], difficulties: [], verification: [], result: null },
  boundary: "负责检索服务，不涉及模型训练。",
  risk_notes: [],
  last_verified: "2026-12-01",
};

const SAMPLE_COMMENT: ResumeCommentRecord = {
  id: "cm-1",
  resume_id: "demo-res-hr",
  node_id: "projects.proj-1.bullets.pb-1",
  claim_id: "demo-claim-001",
  quote_text: "将 P95 响应延迟由 1.8s 降至 650ms。",
  author_type: "user",
  severity: "warning",
  body: "HR 版补充一句话概括业务收益场景。",
  status: "open",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("computeInlineDiff", () => {
  it("highlights Chinese and numeric edits cleanly", () => {
    const segs = computeInlineDiff(
      "延迟由 1.8s 降至 650ms。",
      "检索延迟由 1.8s 压缩至 650ms。",
    );
    expect(segs.some((s) => s.kind === "add" && s.text.includes("检索"))).toBe(true);
    expect(segs.some((s) => s.kind === "del" && s.text.includes("降"))).toBe(true);
    expect(segs.some((s) => s.kind === "equal" && s.text.includes("650ms"))).toBe(true);
  });
});

describe("SettingsPage Magpie LLM API configuration", () => {
  it("applies Magpie preset, fetches models, tests connection, and saves to .env", async () => {
    useWorkspaceStore.setState({
      mode: "demo",
      health: {
        status: "ok",
        mode: "demo",
        asu_assets_ok: true,
        asu_scripts_ok: true,
        node_ok: true,
        browser_path: "C:\\Edge\\msedge.exe",
        workspace_dir: "E:\\workspace_demo",
      },
      settings: {
        strict_evidence: false,
        browser_path: "",
        default_template_id: "asu-default",
        active_mode: "demo",
      },
      templates: { html: [], latex: [] },
      switchingMode: false,
      loading: false,
    });

    vi.spyOn(api, "getAiConfig").mockResolvedValue({
      base_url: "",
      model: "",
      has_api_key: false,
      api_key_masked: "",
      redact_pii: true,
      configured: false,
      env_file: "E:\\ideas\\Resume_Workbench\\.env",
    });
    const fetchModelsSpy = vi.spyOn(api, "fetchAiModels").mockResolvedValue({
      base_url: "http://127.0.0.1:3425/v1",
      models: ["claude-sonnet-4-5", "gpt-4o-mini"],
    });
    const testSpy = vi.spyOn(api, "testAiConnection").mockResolvedValue({
      ok: true,
      latency_ms: 142,
      base_url: "http://127.0.0.1:3425/v1",
      model: "claude-sonnet-4-5",
      reply_preview: "OK",
      available_models: ["claude-sonnet-4-5", "gpt-4o-mini"],
      error: null,
    });
    const saveSpy = vi.spyOn(api, "updateAiConfig").mockResolvedValue({
      base_url: "http://127.0.0.1:3425/v1",
      model: "claude-sonnet-4-5",
      has_api_key: false,
      api_key_masked: "",
      redact_pii: true,
      configured: true,
      env_file: "E:\\ideas\\Resume_Workbench\\.env",
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    );

    // Open Endpoint Dropdown and pick Magpie 本地网关
    const endpointTrigger = screen.getByLabelText("模型链接（快捷下拉选择）");
    fireEvent.keyDown(endpointTrigger, { key: "ArrowDown" });
    const magpieOption = await screen.findByRole("option", {
      name: /Magpie 本地网关/,
    });
    fireEvent.click(magpieOption);

    const baseUrlInput = screen.getByLabelText(
      "Base URL（填写至 /v1，支持自定义端口或中转站）",
    ) as HTMLInputElement;
    expect(baseUrlInput.value).toBe("http://127.0.0.1:3425/v1");

    fireEvent.click(screen.getByRole("button", { name: "拉取模型列表" }));
    await waitFor(() => expect(fetchModelsSpy).toHaveBeenCalledTimes(1));

    // Select model from the fetched model dropdown
    const modelDropdown = await screen.findByLabelText("已拉取模型下拉列表");
    expect(modelDropdown).toBeTruthy();
    expect(
      (screen.getByLabelText("模型名称（Model ID）") as HTMLInputElement).value,
    ).toBe("claude-sonnet-4-5");

    fireEvent.click(screen.getByRole("button", { name: "测试连通性" }));
    await waitFor(() => expect(testSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(/连通成功/)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "保存模型配置" }));
    await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        base_url: "http://127.0.0.1:3425/v1",
        model: "claude-sonnet-4-5",
        redact_pii: true,
      }),
    );
  });
});

describe("AiPolishDialog SSE flow and candidate adoption", () => {
  it("streams candidates from comment, displays audit badge, and adopts selected candidate", async () => {
    const polishResult: AiPolishResult = {
      node_id: "projects.proj-1.bullets.pb-1",
      original_label: "效率提升：",
      original_text: "将 P95 响应延迟由 1.8s 降至 650ms。",
      has_label: true,
      claim_id: "demo-claim-001",
      redacted_pii: true,
      retries_used: 0,
      model: "gpt-4o-mini",
      candidates: [
        {
          variant: "conservative",
          title: "稳妥版",
          label: "效率提升：",
          text: "面向文档问答场景改造检索链路，将 P95 响应延迟由 **1.8s 降至 650ms**。",
          rationale: "补充了业务问答场景，严格保留已核验延迟口径。",
          drifted_metrics: [],
          passed_audit: true,
        },
        {
          variant: "impactful",
          title: "进取版",
          label: "检索提效：",
          text: "重构知识库混合检索链路以支撑高频问答，在 3 项回归集上将 P95 延迟由 **1.8s 压缩至 650ms**。",
          rationale: "强化动作动词并突出业务价值与评测依据。",
          drifted_metrics: [],
          passed_audit: true,
        },
      ],
    };

    const streamSpy = vi
      .spyOn(api, "streamPolishComment")
      .mockImplementation(async (_req, onEvent: (e: AiPolishSseEvent) => void) => {
        onEvent({ event: "stage", data: { stage: "generating", label: "调用模型生成双版本" } });
        onEvent({ event: "result", data: polishResult });
        onEvent({ event: "done", data: { ok: true } });
      });

    const onAdopt = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();

    render(
      <MemoryRouter>
        <AiPolishDialog
          open={true}
          onOpenChange={onOpenChange}
          resume={SAMPLE_RESUME}
          claims={[SAMPLE_CLAIM]}
          target={{ nodeId: SAMPLE_COMMENT.node_id, comment: SAMPLE_COMMENT }}
          onAdopt={onAdopt}
        />
      </MemoryRouter>,
    );

    await waitFor(() => expect(streamSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText("稳妥版")).toBeTruthy());
    expect(screen.getByText("进取版")).toBeTruthy();
    expect(screen.getAllByText("数值校验通过")).toHaveLength(2);

    const adoptButtons = screen.getAllByRole("button", { name: "采纳并解决此批注" });
    fireEvent.click(adoptButtons[1]);

    await waitFor(() => expect(onAdopt).toHaveBeenCalledTimes(1));
    expect(onAdopt).toHaveBeenCalledWith({
      nodeId: "projects.proj-1.bullets.pb-1",
      hasLabel: true,
      candidate: polishResult.candidates[1],
      commentId: "cm-1",
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
