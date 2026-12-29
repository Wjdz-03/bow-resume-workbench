import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ExportGateError } from "@/lib/api";
import { LedgerPage } from "@/pages/LedgerPage";
import {
  registerWorkspaceResetHook,
  useWorkspaceStore,
} from "@/stores/useWorkspaceStore";
import type { ClaimRecord, GateReport, HealthResponse } from "@/types/api";

const mockClaims: ClaimRecord[] = [
  {
    id: "fx-claim-001",
    category: "项目",
    tags: ["检索", "Python", "缓存"],
    source_fact:
      "在虚构项目「星云文档助手」中搭建混合检索管线，基于 5 组合成回归用例将查询 P95 从 1.6s 降至 520ms。",
    candidate_wording:
      "负责星云文档助手混合检索管线，在 5 组回归用例下将查询 P95 由 1.6s 优化至 520ms。",
    sources: [
      {
        type: "repository",
        location: "https://example.invalid/nebula-doc/search-pipeline",
        public: true,
        note: "合成测试记录",
      },
    ],
    responsibility_level: "主导方案或交付",
    verification_status: "已确认",
    allowed_uses: ["简历", "面试"],
    interview_details: {
      decisions: ["将离线文档切分与在线查询拆分为独立入口"],
      difficulties: ["长表格跨页切片导致上下文缺失"],
      verification: ["固定合成基准脚本对比前后耗时"],
      result: "完成内部演示验收",
    },
    boundary: "仅负责检索编排与缓存策略，不涉及底座模型训练。",
    risk_notes: [],
    last_verified: "2026-12-01",
  },
  {
    id: "fx-claim-002",
    category: "实习",
    tags: ["队列", "重试"],
    source_fact:
      "在虚构团队「青禾云」参与延迟任务调度器开发，实现指数退避重试与死信告警。",
    candidate_wording: "实现青禾云延迟任务指数退避重试机制与死信告警通知。",
    sources: [
      {
        type: "design_doc",
        location: "docs/queue-retry-spec.md",
        public: false,
        note: "虚构设计文档",
      },
    ],
    responsibility_level: "负责模块",
    verification_status: "待确认",
    allowed_uses: ["面试"],
    interview_details: {
      decisions: ["采用状态表配合去重键保障幂等"],
      difficulties: ["消费端超时导致的重复投递"],
      verification: ["单元测试模拟网络超时"],
      result: null,
    },
    boundary: "仅覆盖任务重试逻辑，未参与集群扩容。",
    risk_notes: ["上线峰值数据尚待复核"],
    last_verified: null,
  },
  {
    id: "fx-claim-003",
    category: "项目",
    tags: ["图表", "前端"],
    source_fact:
      "在虚构校园活动统计工具中接入折线图与筛选栏，展示每周报名趋势。",
    candidate_wording: "开发活动统计看板，支持按周期筛选每周报名趋势。",
    sources: [],
    responsibility_level: "参与",
    verification_status: "已过期",
    allowed_uses: [],
    interview_details: {
      decisions: ["复用统一时间区间筛选器"],
      difficulties: [],
      verification: ["手工回归浏览器桌面端"],
      result: "课程展示完成",
    },
    boundary: "仅负责前端图表组件接入。",
    risk_notes: ["旧仓库已归档，需重新确认截图来源"],
    last_verified: "2024-06-15",
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("LedgerPage, workspace reset hooks, and ExportGateError", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useWorkspaceStore.setState({
      mode: "real",
      health: {
        status: "ok",
        mode: "real",
        asu_assets_ok: true,
        asu_scripts_ok: true,
        node_ok: true,
        browser_path: "C:/mock/chrome.exe",
        workspace_dir: "E:/mock/workspace",
      },
      settings: {
        strict_evidence: false,
        browser_path: "C:/mock/chrome.exe",
        default_template_id: "asu-default",
        active_mode: "real",
      },
      templates: { html: [], latex: [] },
      claims: mockClaims,
      resumes: [],
      initialized: true,
      loading: false,
      switchingMode: false,
      error: null,
    });
  });

  it("renders claims, filters by verification status and search query, and opens detail drawer with boundary and interview details", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/references")) {
        return jsonResponse({
          claim_id: "fx-claim-001",
          references: [
            {
              resume_id: "fx-res-01",
              resume_title: "虚构岗位简历 V1",
              node_id: "projects.p1.bullets.b1",
              text: "负责星云文档助手混合检索管线",
            },
          ],
        });
      }
      return jsonResponse(mockClaims);
    });

    render(
      <MemoryRouter>
        <LedgerPage />
      </MemoryRouter>,
    );

    // All three claims visible initially
    expect(screen.getByText("fx-claim-001")).toBeInTheDocument();
    expect(screen.getByText("fx-claim-002")).toBeInTheDocument();
    expect(screen.getByText("fx-claim-003")).toBeInTheDocument();

    // Filter by status using keyboard-accessible summary card & status bar
    const statusBar = screen.getByRole("group", { name: "按核验状态筛选" });
    const kpiPendingCard = screen.getByRole("button", { name: /待确认.*需补全证据/ });
    expect(kpiPendingCard).toHaveAttribute("aria-pressed", "false");
    kpiPendingCard.focus();
    await user.keyboard("{Enter}");
    expect(kpiPendingCard).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("fx-claim-002")).toBeInTheDocument();
    expect(screen.queryByText("fx-claim-001")).not.toBeInTheDocument();
    expect(screen.queryByText("fx-claim-003")).not.toBeInTheDocument();

    // Filter by status: 已过期
    await user.click(within(statusBar).getByRole("button", { name: "已过期" }));
    expect(screen.getByText("fx-claim-003")).toBeInTheDocument();
    expect(screen.queryByText("fx-claim-002")).not.toBeInTheDocument();

    // Filter by status: 已确认 and narrow by search query
    await user.click(within(statusBar).getByRole("button", { name: "已确认" }));
    expect(screen.getByText("fx-claim-001")).toBeInTheDocument();

    await user.click(within(statusBar).getByRole("button", { name: "全部状态" }));
    const searchInput = screen.getByPlaceholderText(/搜索/);
    await user.type(searchInput, "星云文档助手");
    expect(screen.getByText("fx-claim-001")).toBeInTheDocument();
    expect(screen.queryByText("fx-claim-002")).not.toBeInTheDocument();
    expect(screen.queryByText("fx-claim-003")).not.toBeInTheDocument();

    // Open editor drawer by clicking row
    await user.click(screen.getByText("fx-claim-001"));
    const drawer = await screen.findByRole("dialog");
    expect(
      within(drawer).getByDisplayValue(/仅负责检索编排与缓存策略/),
    ).toBeInTheDocument();
    expect(
      within(drawer).getByDisplayValue(/将离线文档切分与在线查询拆分为独立入口/),
    ).toBeInTheDocument();
    expect(
      within(drawer).getByDisplayValue(/长表格跨页切片导致上下文缺失/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(within(drawer).getByText("虚构岗位简历 V1")).toBeInTheDocument();
    });

    // Switching workspace mode closes open claim drawer to avoid cross-mode stale writes
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/workspace/switch-mode")) {
        return jsonResponse({ mode: "demo", workspace_dir: "E:/mock/workspace_demo" });
      }
      if (url.endsWith("/api/health")) {
        return jsonResponse({
          status: "ok",
          mode: "demo",
          asu_assets_ok: true,
          asu_scripts_ok: true,
          node_ok: true,
          browser_path: null,
          workspace_dir: "E:/mock/workspace_demo",
        });
      }
      if (url.endsWith("/api/settings")) {
        return jsonResponse({
          strict_evidence: false,
          browser_path: "",
          default_template_id: "asu-default",
          active_mode: "demo",
        });
      }
      return jsonResponse([]);
    });
    await act(async () => {
      await useWorkspaceStore.getState().switchMode("demo");
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("invokes registered workspace reset hooks BEFORE calling switch-mode API", async () => {
    const events: string[] = [];
    const unregister = registerWorkspaceResetHook(() => {
      events.push("reset-hook-called");
    });

    const demoHealth: HealthResponse = {
      status: "ok",
      mode: "demo",
      asu_assets_ok: true,
      asu_scripts_ok: true,
      node_ok: true,
      browser_path: null,
      workspace_dir: "E:/mock/workspace_demo",
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/workspace/switch-mode")) {
        events.push("api-switch-mode-called");
        return jsonResponse({
          mode: "demo",
          workspace_dir: "E:/mock/workspace_demo",
        });
      }
      if (url.endsWith("/api/health")) {
        return jsonResponse(demoHealth);
      }
      if (url.endsWith("/api/settings")) {
        return jsonResponse({
          strict_evidence: false,
          browser_path: "",
          default_template_id: "asu-default",
          active_mode: "demo",
        });
      }
      if (url.endsWith("/api/claims")) {
        return jsonResponse([]);
      }
      if (url.endsWith("/api/resumes")) {
        return jsonResponse([]);
      }
      return jsonResponse({});
    });

    try {
      await act(async () => {
      await useWorkspaceStore.getState().switchMode("demo");
    });
      expect(events).toEqual(["reset-hook-called", "api-switch-mode-called"]);
      expect(useWorkspaceStore.getState().mode).toBe("demo");
    } finally {
      unregister();
    }
  });

  it("throws ExportGateError with structured gateReport on HTTP 422 EXPORT_BLOCKED", async () => {
    const gateReport: GateReport = {
      can_export_final: false,
      blocker_count: 1,
      warning_count: 1,
      issues: [
        {
          code: "PLACEHOLDER_DETECTED",
          severity: "blocker",
          node_id: "projects.p1.bullets.b1",
          claim_id: "fx-claim-002",
          message: "检测到待补充占位文本",
        },
        {
          code: "CLAIM_UNVERIFIED",
          severity: "warning",
          node_id: "projects.p1.bullets.b2",
          claim_id: "fx-claim-002",
          message: "关联 Claim 尚未确认",
        },
      ],
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          detail: "正式导出被门禁拦截",
          code: "EXPORT_BLOCKED",
          gate_report: gateReport,
        },
        422,
      ),
    );

    let caught: unknown;
    try {
      await api.exportResume("fx-res-01", { format: "pdf", mode: "final" });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ExportGateError);
    const gateErr = caught as ExportGateError;
    expect(gateErr.status).toBe(422);
    expect(gateErr.gateReport).toEqual(gateReport);
    expect(gateErr.gateReport.issues[0]?.code).toBe("PLACEHOLDER_DETECTED");
  });

  it("preserves prior mode and records when switch-mode API fails, without rejecting unhandled", async () => {
    const events: string[] = [];
    const unregister = registerWorkspaceResetHook(() => {
      events.push("reset-hook-called");
    });

    const priorResumes = [
      {
        id: "fx-res-keep",
        title: "虚构保留简历",
        target_role: "测试岗位",
        audience: "general" as const,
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
            section_order: [],
            hidden_sections: [],
            sidebar_sections: [],
            page_break_before: [],
          },
          profile: {
            name: "林测试",
            target_role: "测试岗位",
            headline_items: [],
            city: "",
            birth_date: "",
            political_status: "",
            language: "",
            phone: "",
            email: "",
            wechat_or_portfolio: "",
            photo: "",
          },
          education: [],
          experience: [],
          projects: [],
          skills: [],
          school: [],
          self_evaluation: [],
        },
      },
    ];
    useWorkspaceStore.setState({ resumes: priorResumes });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "后端切换失败" }, 500),
    );

    try {
      const ok = await useWorkspaceStore.getState().switchMode("demo");
      expect(ok).toBe(false);
      expect(events).toEqual(["reset-hook-called"]);
      const state = useWorkspaceStore.getState();
      expect(state.mode).toBe("real");
      expect(state.claims).toEqual(mockClaims);
      expect(state.resumes).toEqual(priorResumes);
      expect(state.error).toBe("后端切换失败");
      expect(state.switchingMode).toBe(false);
      expect(state.loading).toBe(false);
    } finally {
      unregister();
    }
  });

  it("syncs mode and clears old data when switch-mode succeeds but subsequent getClaims fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/workspace/switch-mode")) {
        return jsonResponse({
          mode: "demo",
          workspace_dir: "E:/mock/workspace_demo",
        });
      }
      if (url.endsWith("/api/health")) {
        return jsonResponse({
          status: "ok",
          mode: "demo",
          asu_assets_ok: true,
          asu_scripts_ok: true,
          node_ok: true,
          browser_path: null,
          workspace_dir: "E:/mock/workspace_demo",
        });
      }
      if (url.endsWith("/api/settings")) {
        return jsonResponse({
          strict_evidence: false,
          browser_path: "",
          default_template_id: "asu-default",
          active_mode: "demo",
        });
      }
      if (url.endsWith("/api/claims")) {
        return jsonResponse({ detail: "读取演示账本失败" }, 500);
      }
      if (url.endsWith("/api/resumes")) {
        return jsonResponse([]);
      }
      return jsonResponse({});
    });

    const ok = await useWorkspaceStore.getState().switchMode("demo");
    expect(ok).toBe(false);
    const state = useWorkspaceStore.getState();
    expect(state.mode).toBe("demo");
    expect(state.claims).toEqual([]);
    expect(state.resumes).toEqual([]);
    expect(state.health).toBeNull();
    expect(state.settings).toBeNull();
    expect(state.error).toBe("读取演示账本失败");
    expect(state.switchingMode).toBe(false);
    expect(state.loading).toBe(false);
  });

  it("refreshes health on updateSettings and scopes resetDemo epoch/hook reset to demo mode", async () => {
    const resetHook = vi.fn();
    const unsubscribe = registerWorkspaceResetHook(resetHook);
    try {
      useWorkspaceStore.setState({
        mode: "real",
        health: {
          status: "ok",
          mode: "real",
          asu_assets_ok: true,
          asu_scripts_ok: true,
          node_ok: true,
          browser_path: "/old/chrome",
          workspace_dir: "/ws",
        },
        settings: {
          strict_evidence: false,
          browser_path: "/old/chrome",
          default_template_id: "asu-default",
          active_mode: "real",
        },
        claims: [mockClaims[0]],
        resumes: [],
      });

      vi.spyOn(api, "updateSettings").mockResolvedValue({
        strict_evidence: false,
        browser_path: "/new/chrome",
        default_template_id: "asu-default",
        active_mode: "real",
      });
      const healthSpy = vi.spyOn(api, "getHealth").mockResolvedValue({
        status: "ok",
        mode: "real",
        asu_assets_ok: true,
        asu_scripts_ok: true,
        node_ok: true,
        browser_path: "/new/chrome",
        workspace_dir: "/ws",
      });

      await act(async () => {
        await useWorkspaceStore
          .getState()
          .updateSettings({ browser_path: "/new/chrome" });
      });
      expect(healthSpy).toHaveBeenCalledTimes(1);
      expect(useWorkspaceStore.getState().health?.browser_path).toBe("/new/chrome");

      // In real mode, resetDemo should NOT run reset hooks or invalidate real data.
      vi.spyOn(api, "resetDemo").mockResolvedValue({ status: "ok" });
      await act(async () => {
        await useWorkspaceStore.getState().resetDemo();
      });
      expect(resetHook).not.toHaveBeenCalled();
      expect(useWorkspaceStore.getState().claims).toHaveLength(1);

      // In demo mode, resetDemo clears settings/health alongside claims/resumes before refreshing.
      useWorkspaceStore.setState({ mode: "demo" });
      let resolveHealth!: (val: HealthResponse) => void;
      healthSpy.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveHealth = resolve;
          }),
      );
      vi.spyOn(api, "getSettings").mockResolvedValue({
        strict_evidence: false,
        browser_path: "/new/chrome",
        default_template_id: "asu-default",
        active_mode: "demo",
      });
      vi.spyOn(api, "getClaims").mockResolvedValue([]);
      vi.spyOn(api, "getResumes").mockResolvedValue([]);

      const demoResetPromise = useWorkspaceStore.getState().resetDemo();
      await waitFor(() => {
        expect(resetHook).toHaveBeenCalledTimes(1);
        expect(useWorkspaceStore.getState().settings).toBeNull();
        expect(useWorkspaceStore.getState().health).toBeNull();
      });
      resolveHealth({
        status: "ok",
        mode: "demo",
        asu_assets_ok: true,
        asu_scripts_ok: true,
        node_ok: true,
        browser_path: "/new/chrome",
        workspace_dir: "/demo",
      });
      await act(async () => {
        await demoResetPromise;
      });
    } finally {
      unsubscribe();
    }
  });
});
