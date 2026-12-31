import fs from "node:fs";
import path from "node:path";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommentSidebar } from "@/components/studio/CommentSidebar";
import { ExportDialog } from "@/components/studio/ExportDialog";
import { FloatingNodeToolbar } from "@/components/studio/FloatingNodeToolbar";
import { ResumeEditorPanel } from "@/components/studio/ResumeEditorPanel";
import { api, ExportGateError } from "@/lib/api";
import {
  evaluateQaPageStatus,
  getNodeText,
  parsePreviewMessage,
  setNodeText,
} from "@/lib/previewProtocol";
import { useStudioStore } from "@/stores/useStudioStore";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type {
  CanonicalResumeContent,
  ExportResult,
  GateReport,
  ResumeCommentRecord,
  ResumeRecord,
} from "@/types/api";

function makeFictionalContent(): CanonicalResumeContent {
  return {
    schema_version: 1,
    template: {
      family: "asu",
      template_id: "asu-default",
      page_mode: "paged",
      layout: "one-page",
      fit: { spacing: "normal", line_height: "normal", scale: 1.0 },
      section_order: ["education", "experience", "projects", "skills", "school"],
      hidden_sections: ["self_evaluation"],
      sidebar_sections: ["education", "skills", "school"],
      page_break_before: [],
    },
    profile: {
      name: "林知行",
      target_role: "后端开发实习生",
      headline_items: ["2028 届硕士", "可实习 4 个月"],
      city: "杭州",
      birth_date: "2004-06",
      political_status: "",
      language: "英语六级",
      phone: "138 0000 1234",
      email: "linzhixing@demo-lab.invalid",
      wechat_or_portfolio: "https://github.com/example-lin",
      photo: "",
    },
    education: [
      {
        id: "edu-1",
        school: "江海理工大学",
        major_degree: "软件工程 · 硕士",
        dates: "2026.09 - 2029.06",
        logo: "",
        bullets: [],
      },
    ],
    experience: [
      {
        id: "exp-1",
        organization: "星河云计算",
        logo: "",
        role: "研发实习生",
        dates: "2025.06 - 2025.09",
        bullets: [],
        sub_projects: [
          {
            id: "sub-1",
            name: "任务调度网关",
            subtitle: "Go / Redis",
            url: "https://demo-lab.invalid/scheduler",
            bullets: [
              {
                id: "sb-1",
                label: "幂等重试：",
                text: "设计延迟队列与幂等键，降低重复执行。",
                level: 0,
                claim_id: "CLM-001",
              },
            ],
          },
        ],
      },
    ],
    projects: [
      {
        id: "proj-1",
        organization: "课程实验室",
        logo: "",
        name: "云帆日志检索平台",
        subtitle: "FastAPI / Vue3",
        dates: "2025.01 - 2025.05",
        url: "",
        bullets: [
          {
            id: "b-1",
            label: "流式查询：",
            text: "使用 SSE 分段推送匹配片段。",
            level: 0,
            claim_id: null,
          },
        ],
      },
    ],
    skills: [
      {
        id: "sk-1",
        label: "后端与存储：",
        text: "熟悉 Python、FastAPI、PostgreSQL 与 Redis。",
        claim_id: null,
      },
    ],
    school: [
      {
        id: "sc-1",
        label: "竞赛：",
        text: "程序设计校赛二等奖。",
        claim_id: null,
      },
    ],
    self_evaluation: [],
  };
}

function makeFictionalResume(overrides: Partial<ResumeRecord> = {}): ResumeRecord {
  return {
    id: "res-1",
    title: "星河后端实习简历",
    target_role: "后端开发实习生",
    audience: "general",
    paired_resume_id: null,
    match_id: null,
    template_family: "asu",
    template_id: "asu-default",
    content: makeFictionalContent(),
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.restoreAllMocks();
  useStudioStore.getState().resetStudio();
  useWorkspaceStore.setState({
    mode: "real",
    health: null,
    settings: null,
    templates: { html: [], latex: [] },
    claims: [],
    resumes: [],
    initialized: true,
    loading: false,
    switchingMode: false,
    error: null,
  });
});

describe("previewProtocol", () => {
  it("resolves and updates supported node_id patterns immutably", () => {
    const content = makeFictionalContent();

    expect(getNodeText(content, "profile.name")).toMatchObject({
      text: "林知行",
      editable: true,
      hasLabel: false,
    });
    const next1 = setNodeText(content, "profile.name", { text: "周明远" });
    expect(next1.profile.name).toBe("周明远");
    expect(content.profile.name).toBe("林知行");

    const subNodeId = "experience.exp-1.sub_projects.sub-1.bullets.sb-1";
    expect(getNodeText(content, subNodeId)).toMatchObject({
      label: "幂等重试：",
      text: "设计延迟队列与幂等键，降低重复执行。",
      claimId: "CLM-001",
      editable: true,
      hasLabel: true,
    });
    const next2 = setNodeText(next1, subNodeId, {
      label: "可靠投递：",
      text: "实现幂等令牌与退避重试。",
      claimId: "CLM-009",
    });
    expect(
      next2.experience[0].sub_projects[0].bullets[0],
    ).toMatchObject({
      label: "可靠投递：",
      text: "实现幂等令牌与退避重试。",
      claim_id: "CLM-009",
    });

    const projNodeId = "projects.proj-1.bullets.b-1";
    expect(getNodeText(content, projNodeId)).toMatchObject({
      label: "流式查询：",
      text: "使用 SSE 分段推送匹配片段。",
      claimId: null,
      editable: true,
    });
    const next3 = setNodeText(next2, projNodeId, {
      text: "通过 SSE 实时返回检索结果。",
    });
    expect(next3.projects[0].bullets[0].text).toBe("通过 SSE 实时返回检索结果。");

    expect(getNodeText(content, "skills.sk-1")).toMatchObject({
      label: "后端与存储：",
      text: "熟悉 Python、FastAPI、PostgreSQL 与 Redis。",
      editable: true,
    });
    const next4 = setNodeText(next3, "skills.sk-1", {
      label: "核心语言：",
      text: "Python / Go / SQL",
    });
    expect(next4.skills[0]).toMatchObject({
      label: "核心语言：",
      text: "Python / Go / SQL",
    });

    expect(getNodeText(content, "profile.wechat_or_portfolio")).toMatchObject({
      text: "https://github.com/example-lin",
      editable: true,
      hasLabel: false,
    });
    const next5 = setNodeText(next4, "profile.wechat_or_portfolio", {
      text: "lin_wechat_id",
    });
    expect(next5.profile.wechat_or_portfolio).toBe("lin_wechat_id");
    expect(next4.profile.wechat_or_portfolio).toBe("https://github.com/example-lin");
  });

  it("validates preview bridge postMessage source strictly", () => {
    expect(
      parsePreviewMessage({
        source: "evil-origin",
        type: "node-select",
        nodeId: "profile.name",
      }),
    ).toBeNull();

    expect(
      parsePreviewMessage({
        source: "resume-workbench-preview",
        type: "node-select",
        nodeId: "profile.name",
        claimId: null,
        text: "林知行",
        rect: { top: 10, left: 20, width: 100, height: 24, bottom: 34, right: 120 },
      }),
    ).toMatchObject({
      type: "node-select",
      nodeId: "profile.name",
    });

    expect(
      parsePreviewMessage({
        source: "resume-workbench-preview",
        type: "qa-metrics",
        pages: [{ page: 1, fill: 91, overflowPx: 0 }],
      }),
    ).toEqual({
      source: "resume-workbench-preview",
      type: "qa-metrics",
      pages: [{ page: 1, fill: 91, overflowPx: 0 }],
    });

    expect(
      parsePreviewMessage({
        source: "resume-workbench-preview",
        type: "qa-metrics",
        pages: [{ page: 1, fill: 91, overflowPx: 0 }],
        wrapIssues: [
          {
            nodeId: "education.edu-1.bullets.eb-1",
            lineCount: 2,
            lastLinePct: 5,
            tailText: "发。",
          },
          { invalid: true },
        ],
      }),
    ).toEqual({
      source: "resume-workbench-preview",
      type: "qa-metrics",
      pages: [{ page: 1, fill: 91, overflowPx: 0 }],
      wrapIssues: [
        {
          nodeId: "education.edu-1.bullets.eb-1",
          lineCount: 2,
          lastLinePct: 5,
          tailText: "发。",
        },
      ],
    });
  });

  it("classifies A4 page balance QA metrics accurately", () => {
    expect(evaluateQaPageStatus({ page: 1, fill: 91, overflowPx: 0 }, true, true)).toBe("ok");
    expect(evaluateQaPageStatus({ page: 1, fill: 76, overflowPx: 0 }, true, true)).toBe("warning");
    expect(evaluateQaPageStatus({ page: 1, fill: 98, overflowPx: 0 }, true, true)).toBe("error");
    expect(evaluateQaPageStatus({ page: 1, fill: 92, overflowPx: 14 }, true, true)).toBe("error");
    expect(evaluateQaPageStatus({ page: 1, fill: 90, overflowPx: 0 }, false, false)).toBe("ok");
    expect(evaluateQaPageStatus({ page: 2, fill: 65, overflowPx: 0 }, false, true)).toBe("warning");
    expect(evaluateQaPageStatus({ page: 2, fill: 75, overflowPx: 0 }, false, true)).toBe("ok");
  });
});

describe("useStudioStore concurrency & workspace isolation", () => {
  it("ignores stale save responses when an earlier persist resolves after a newer one", async () => {
    const resume = makeFictionalResume();
    useStudioStore.getState().loadResumeIntoState(resume);

    const firstUpdate = deferred<ResumeRecord>();
    const secondUpdate = deferred<ResumeRecord>();
    let callCount = 0;

    vi.spyOn(api, "updateResume").mockImplementation(() => {
      callCount += 1;
      return callCount === 1 ? firstUpdate.promise : secondUpdate.promise;
    });
    vi.spyOn(api, "previewResume").mockResolvedValue({
      html: "<html><body>ok</body></html>",
      gate_report: {
        can_export_final: true,
        blocker_count: 0,
        warning_count: 0,
        issues: [],
      },
      referenced_assets: [],
      referenced_media: [],
    });

    const p1 = useStudioStore.getState().persistCurrentResume();
    const p2 = useStudioStore.getState().persistCurrentResume();

    // Newer save resolves FIRST
    await act(async () => {
      secondUpdate.resolve(
        makeFictionalResume({ updated_at: "2026-12-01T10:02:00Z" }),
      );
      await p2;
    });
    expect(useStudioStore.getState().lastSavedAt).toBe("2026-12-01T10:02:00Z");

    // Stale first save resolves LATER — must NOT overwrite lastSavedAt
    await act(async () => {
      firstUpdate.resolve(
        makeFictionalResume({ updated_at: "2026-12-01T10:01:00Z" }),
      );
      await p1;
    });
    expect(useStudioStore.getState().lastSavedAt).toBe("2026-12-01T10:02:00Z");
    expect(useStudioStore.getState().saveStatus).toBe("saved");
  });

  it("aborts in-flight save and clears studio state when switching workspace mode", async () => {
    const resume = makeFictionalResume();
    useStudioStore.getState().loadResumeIntoState(resume);

    let capturedSignal: AbortSignal | undefined;
    const pendingUpdate = deferred<ResumeRecord>();
    vi.spyOn(api, "updateResume").mockImplementation((_id, _patch, signal) => {
      capturedSignal = signal;
      return pendingUpdate.promise;
    });
    vi.spyOn(api, "switchMode").mockResolvedValue({
      mode: "demo",
      workspace_dir: "/tmp/demo",
    });
    vi.spyOn(api, "getHealth").mockResolvedValue({
      status: "ok",
      mode: "demo",
      asu_assets_ok: true,
      asu_scripts_ok: true,
      node_ok: true,
      browser_path: "/usr/bin/chromium",
      workspace_dir: "/tmp/demo",
    });
    vi.spyOn(api, "getSettings").mockResolvedValue({
      strict_evidence: false,
      browser_path: "",
      default_template_id: "asu-default",
      active_mode: "demo",
    });
    vi.spyOn(api, "getClaims").mockResolvedValue([]);
    vi.spyOn(api, "getResumes").mockResolvedValue([]);

    const savePromise = useStudioStore.getState().persistCurrentResume();
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => {
      await useWorkspaceStore.getState().switchMode("demo");
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(useStudioStore.getState().resume).toBeNull();
    expect(useStudioStore.getState().saveStatus).toBe("idle");

    // Even if the stale promise resolves afterwards, studio stays empty
    await act(async () => {
      pendingUpdate.resolve(
        makeFictionalResume({ updated_at: "2026-12-01T11:00:00Z" }),
      );
      await savePromise;
    });
    expect(useStudioStore.getState().resume).toBeNull();
    expect(useStudioStore.getState().lastSavedAt).toBeNull();
  });

  it("keeps top-level template_id and template_family synced across switchTemplate, undo, and redo", async () => {
    useWorkspaceStore.setState({
      templates: {
        html: [
          {
            id: "asu-default",
            name: "ASu 默认",
            family: "asu",
            category: "ASu 默认",
            body_classes: "",
            layout_mode: "asu-single",
            default_pages: "adaptive",
            english_subtitles: false,
            source_relpath: "asu-resume/template.html",
            description: "",
          },
          {
            id: "classic-06",
            name: "06 · 双页",
            family: "classic-18",
            category: "双页单栏",
            body_classes: "variant-black variant-timeline variant-two-page",
            layout_mode: "single",
            default_pages: "two-page",
            english_subtitles: false,
            source_relpath: "templates-html/06.html",
            description: "",
          },
        ],
        latex: [],
      },
    });
    const resume = makeFictionalResume();
    useStudioStore.getState().loadResumeIntoState(resume);

    vi.spyOn(api, "updateResume").mockImplementation(async (_id, patch) =>
      makeFictionalResume({
        template_id: patch.template_id ?? "asu-default",
        template_family: patch.template_family ?? "asu",
        content: patch.content ?? resume.content,
      }),
    );
    vi.spyOn(api, "previewResume").mockResolvedValue({
      html: "<html><body>ok</body></html>",
      gate_report: {
        can_export_final: true,
        blocker_count: 0,
        warning_count: 0,
        issues: [],
      },
      referenced_assets: [],
      referenced_media: [],
    });

    await act(async () => {
      await useStudioStore.getState().switchTemplate("classic-06");
    });
    let current = useStudioStore.getState().resume!;
    expect(current.template_id).toBe("classic-06");
    expect(current.template_family).toBe("classic-18");
    expect(current.content.template.template_id).toBe("classic-06");
    expect(current.content.template.family).toBe("classic-18");
    // Must preserve strict one-page A4 layout instead of forcing two-page split
    expect(current.content.template.layout).toBe("one-page");

    act(() => {
      useStudioStore.getState().undo();
    });
    current = useStudioStore.getState().resume!;
    expect(current.template_id).toBe("asu-default");
    expect(current.template_family).toBe("asu");
    expect(current.content.template.template_id).toBe("asu-default");
    expect(current.content.template.family).toBe("asu");

    act(() => {
      useStudioStore.getState().redo();
    });
    current = useStudioStore.getState().resume!;
    expect(current.template_id).toBe("classic-06");
    expect(current.template_family).toBe("classic-18");
    expect(current.content.template.template_id).toBe("classic-06");
    expect(current.content.template.family).toBe("classic-18");
  });

  it("ignores stale addComment and createSnapshot responses after resetStudio / reload", async () => {
    const resume = makeFictionalResume();
    useStudioStore.getState().loadResumeIntoState(resume);

    const pendingComment = deferred<ResumeCommentRecord>();
    const pendingSnapshot = deferred<{
      id: string;
      trigger_type: "manual";
      label: string;
      content_hash: string;
      artifact_format: null;
      pdf_path: null;
      export_dir: null;
      created_at: string;
    }>();

    vi.spyOn(api, "createComment").mockReturnValue(pendingComment.promise);
    vi.spyOn(api, "createSnapshot").mockReturnValue(pendingSnapshot.promise);

    const commentPromise = useStudioStore.getState().addComment({
      node_id: "profile.name",
      body: "旧请求意见",
    });
    const snapshotPromise = useStudioStore.getState().createSnapshot("旧请求快照");

    // Reset and reload a resume with the SAME id (simulating mode switch / reload bump of loadSeq)
    act(() => {
      useStudioStore.getState().resetStudio();
      useStudioStore.getState().loadResumeIntoState(resume);
    });

    await act(async () => {
      pendingComment.resolve({
        id: "c-stale",
        resume_id: "res-1",
        node_id: "profile.name",
        quote_text: "林知行",
        author_type: "user",
        severity: "info",
        body: "旧请求意见",
        status: "open",
      });
      pendingSnapshot.resolve({
        id: "snap-stale",
        trigger_type: "manual",
        label: "旧请求快照",
        content_hash: "abc1234",
        artifact_format: null,
        pdf_path: null,
        export_dir: null,
        created_at: "2026-12-01T09:00:00Z",
      });
      const [commentRes, snapRes] = await Promise.all([commentPromise, snapshotPromise]);
      expect(commentRes).toBeNull();
      expect(snapRes).toBeNull();
    });

    expect(useStudioStore.getState().comments).toEqual([]);
    expect(useStudioStore.getState().snapshots).toEqual([]);
  });
});

describe("ExportDialog", () => {
  it("renders HTTP 422 gate blockers, locates node on click, and falls back to draft export", async () => {
    const user = userEvent.setup();
    const resume = makeFictionalResume();
    const onLocateNode = vi.fn();
    const onOpenChange = vi.fn();

    const gateReport: GateReport = {
      can_export_final: false,
      blocker_count: 1,
      warning_count: 0,
      issues: [
        {
          code: "UNCONFIRMED_CLAIM",
          severity: "blocker",
          node_id: "experience.exp-1.sub_projects.sub-1.bullets.sb-1",
          claim_id: "CLM-001",
          message: "引用的 Claim 状态为「待确认」，不可用于最终导出。",
        },
      ],
    };

    const draftResult: ExportResult = {
      snapshot_id: "snap-draft-1",
      format: "html",
      mode: "draft",
      filename: "林知行-后端开发实习生-DRAFT.html",
      export_dir: "/tmp/exports/snap-draft-1",
      download_url: "/api/exports/snap-draft-1/download",
      gate_report: gateReport,
    };

    const exportSpy = vi
      .spyOn(api, "exportResume")
      .mockRejectedValueOnce(
        new ExportGateError("存在门禁阻断项", gateReport, {
          code: "EXPORT_BLOCKED",
          gate_report: gateReport,
        }),
      )
      .mockResolvedValueOnce(draftResult);

    render(
      <ExportDialog
        open={true}
        onOpenChange={onOpenChange}
        resume={resume}
        gateReport={gateReport}
        onLocateNode={onLocateNode}
      />,
    );

    await user.click(screen.getByRole("button", { name: /开始导出/ }));

    expect(
      await screen.findByText(/引用的 Claim 状态为「待确认」/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /定位到画布/ }));
    expect(onLocateNode).toHaveBeenCalledWith(
      "experience.exp-1.sub_projects.sub-1.bullets.sb-1",
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);

    await user.click(screen.getByRole("button", { name: /改导出草稿版/ }));
    await waitFor(() => {
      expect(exportSpy).toHaveBeenLastCalledWith("res-1", {
        format: "html",
        mode: "draft",
      });
    });
    expect(
      await screen.findByText("林知行-后端开发实习生-DRAFT.html"),
    ).toBeInTheDocument();
  });

  it("clears stale export result when changing format, latex template, or mode", async () => {
    const user = userEvent.setup();
    const resume = makeFictionalResume();
    const okResult: ExportResult = {
      snapshot_id: "snap-ok-1",
      format: "html",
      mode: "final",
      filename: "林知行-后端开发实习生.html",
      export_dir: "/tmp/exports/snap-ok-1",
      download_url: "/api/exports/snap-ok-1/download",
      gate_report: {
        can_export_final: true,
        blocker_count: 0,
        warning_count: 0,
        issues: [],
      },
    };
    const exportSpy = vi.spyOn(api, "exportResume").mockResolvedValue(okResult);

    render(
      <ExportDialog
        open={true}
        onOpenChange={vi.fn()}
        resume={resume}
        gateReport={null}
        onLocateNode={vi.fn()}
      />,
    );

    // Export HTML -> result visible
    await user.click(screen.getByRole("button", { name: /开始导出/ }));
    expect(await screen.findByText("林知行-后端开发实习生.html")).toBeInTheDocument();

    // Switching format clears stale result
    await user.click(screen.getByRole("button", { name: /LaTeX/ }));
    expect(screen.queryByText("林知行-后端开发实习生.html")).not.toBeInTheDocument();

    // Export LaTeX -> switching latex template clears stale result
    await user.click(screen.getByRole("button", { name: /开始导出/ }));
    expect(await screen.findByText("林知行-后端开发实习生.html")).toBeInTheDocument();
    await user.click(screen.getByLabelText(/紧凑单栏色块/));
    expect(screen.queryByText("林知行-后端开发实习生.html")).not.toBeInTheDocument();

    // Export again -> switching mode clears stale result
    await user.click(screen.getByRole("button", { name: /开始导出/ }));
    expect(await screen.findByText("林知行-后端开发实习生.html")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /内部草稿版/ }));
    expect(screen.queryByText("林知行-后端开发实习生.html")).not.toBeInTheDocument();
    expect(exportSpy).toHaveBeenCalledTimes(3);
  });
});

describe("Studio store safety & FloatingNodeToolbar dangling claim", () => {
  it("cancels pending saves before calling api.restoreSnapshot", async () => {
    const resume = makeFictionalResume();
    useStudioStore.getState().loadResumeIntoState(resume);
    const callOrder: string[] = [];
    const origCancel = useStudioStore.getState().cancelPendingSaves;
    vi.spyOn(useStudioStore.getState(), "cancelPendingSaves").mockImplementation(() => {
      callOrder.push("cancelPendingSaves");
      origCancel();
    });
    vi.spyOn(api, "restoreSnapshot").mockImplementation(async () => {
      callOrder.push("api.restoreSnapshot");
      return resume;
    });
    vi.spyOn(api, "getSnapshots").mockResolvedValue([]);
    vi.spyOn(api, "getComments").mockResolvedValue([]);
    vi.spyOn(api, "previewResume").mockResolvedValue({
      html: "<main></main>",
      gate_report: {
        can_export_final: true,
        blocker_count: 0,
        warning_count: 0,
        issues: [],
      },
      referenced_assets: [],
      referenced_media: [],
    });

    await act(async () => {
      await useStudioStore.getState().restoreSnapshot("snap-1");
    });

    expect(callOrder.slice(0, 2)).toEqual([
      "cancelPendingSaves",
      "api.restoreSnapshot",
    ]);
  });

  it("clears stale resume immediately when loading a different resumeId", async () => {
    const resumeA = makeFictionalResume();
    useStudioStore.getState().loadResumeIntoState(resumeA);
    useStudioStore.setState({
      previewHtml: "<main>OLD</main>",
      comments: [
        {
          id: "c-old",
          resume_id: resumeA.id,
          node_id: "skills.sk-1",
          quote_text: "old",
          author_type: "user",
          severity: "info",
          body: "old",
          status: "open",
        },
      ],
    });

    let rejectResume!: (err: Error) => void;
    vi.spyOn(api, "getResume").mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectResume = reject;
        }),
    );
    vi.spyOn(api, "getComments").mockResolvedValue([]);
    vi.spyOn(api, "getSnapshots").mockResolvedValue([]);
    vi.spyOn(api, "previewResume").mockResolvedValue({
      html: "",
      gate_report: {
        can_export_final: true,
        blocker_count: 0,
        warning_count: 0,
        issues: [],
      },
      referenced_assets: [],
      referenced_media: [],
    });

    const loadPromise = useStudioStore.getState().loadResume("res-other");
    // While in flight, old resume data must already be cleared.
    expect(useStudioStore.getState().resume).toBeNull();
    expect(useStudioStore.getState().previewHtml).toBe("");
    expect(useStudioStore.getState().comments).toEqual([]);

    rejectResume(new Error("404 Not Found"));
    await act(async () => {
      await loadPromise;
    });
    expect(useStudioStore.getState().resume).toBeNull();
    expect(useStudioStore.getState().loadError).toContain("404");
  });

  it("shows dangling claim warning banner in FloatingNodeToolbar when claimId is missing", async () => {
    const user = userEvent.setup();
    const content = makeFictionalContent();
    const iframeRef = { current: null };
    render(
      <FloatingNodeToolbar
        iframeRef={iframeRef}
        zoom={0.9}
        selectedNode={{
          nodeId: "experience.exp-1.sub_projects.sub-1.bullets.sb-1",
          claimId: "CLM-001",
          text: "设计延迟队列与幂等键",
          rect: { top: 10, left: 10, width: 100, height: 20, right: 110, bottom: 30 },
        }}
        content={content}
        claims={[]}
        onClose={vi.fn()}
        onSaveText={vi.fn()}
        onBindClaim={vi.fn()}
        onAddComment={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: /CLM-001/ }));
    expect(
      await screen.findByText('引用的证据 ID "CLM-001" 在账本中不存在，正式导出将被拦截'),
    ).toBeInTheDocument();
  });
});

describe("CommentSidebar", () => {
  it("filters open/user/gate/resolved comments and highlights target node on click", async () => {
    const user = userEvent.setup();
    const onHighlightNode = vi.fn();

    const comments: ResumeCommentRecord[] = [
      {
        id: "c-1",
        resume_id: "res-1",
        node_id: "projects.proj-1.bullets.b-1",
        quote_text: "使用 SSE 分段推送匹配片段。",
        author_type: "user",
        severity: "info",
        body: "补充超时断连处理细节",
        status: "open",
      },
      {
        id: "c-2",
        resume_id: "res-1",
        node_id: "experience.exp-1.sub_projects.sub-1.bullets.sb-1",
        claim_id: "CLM-001",
        quote_text: "设计延迟队列",
        author_type: "gate",
        severity: "blocker",
        body: "Claim 尚未确认",
        status: "open",
      },
      {
        id: "c-3",
        resume_id: "res-1",
        node_id: "skills.sk-1",
        quote_text: "熟悉 Python",
        author_type: "user",
        severity: "warning",
        body: "已核对技能表述",
        status: "resolved",
      },
    ];

    render(
      <CommentSidebar
        comments={comments}
        onHighlightNode={onHighlightNode}
        onUpdateStatus={vi.fn()}
        onDelete={vi.fn()}
        onSyncGates={vi.fn()}
      />,
    );

    // Default tab: 全部未解决
    expect(screen.getByText("补充超时断连处理细节")).toBeInTheDocument();
    expect(screen.getByText("Claim 尚未确认")).toBeInTheDocument();
    expect(screen.queryByText("已核对技能表述")).not.toBeInTheDocument();

    // Clicking a comment card highlights the corresponding node
    await user.click(screen.getByText("补充超时断连处理细节"));
    expect(onHighlightNode).toHaveBeenCalledWith("projects.proj-1.bullets.b-1");

    // 人工意见 tab
    await user.click(screen.getByRole("tab", { name: /人工意见/ }));
    expect(screen.getByText("补充超时断连处理细节")).toBeInTheDocument();
    expect(screen.queryByText("Claim 尚未确认")).not.toBeInTheDocument();

    // 门禁拦截 tab
    await user.click(screen.getByRole("tab", { name: /门禁拦截/ }));
    expect(screen.getByText("Claim 尚未确认")).toBeInTheDocument();
    expect(screen.queryByText("补充超时断连处理细节")).not.toBeInTheDocument();

    // 已解决 tab
    await user.click(screen.getByRole("tab", { name: /已解决/ }));
    expect(screen.getByText("已核对技能表述")).toBeInTheDocument();
    expect(screen.queryByText("Claim 尚未确认")).not.toBeInTheDocument();
  });

  it("surfaces inline error without unhandled rejection when status update or delete fails", async () => {
    const user = userEvent.setup();
    const comments: ResumeCommentRecord[] = [
      {
        id: "c-1",
        resume_id: "res-1",
        node_id: "projects.proj-1.bullets.b-1",
        quote_text: "使用 SSE 分段推送匹配片段。",
        author_type: "user",
        severity: "info",
        body: "补充超时断连处理细节",
        status: "open",
      },
    ];

    render(
      <CommentSidebar
        comments={comments}
        onHighlightNode={vi.fn()}
        onUpdateStatus={vi.fn().mockRejectedValue(new Error("网络断开，状态更新失败"))}
        onDelete={vi.fn().mockRejectedValue(new Error("删除请求被拒绝"))}
        onSyncGates={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "标记已解决" }));
    expect(await screen.findByText("网络断开，状态更新失败")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "删除" }));
    expect(await screen.findByText("删除请求被拒绝")).toBeInTheDocument();
  });

  it("enforces Apple HIG material and hygiene rules across StudioPage and studio subcomponents", () => {
    const srcDir = path.resolve(__dirname, "..");
    const canvasSrc = fs.readFileSync(
      path.join(srcDir, "components/studio/CanvasPreview.tsx"),
      "utf8",
    );
    const toolbarSrc = fs.readFileSync(
      path.join(srcDir, "components/studio/FloatingNodeToolbar.tsx"),
      "utf8",
    );
    expect(canvasSrc).toContain("bow-glass-pill");
    expect(canvasSrc).not.toContain("BowRibbonIcon");
    expect(toolbarSrc).toContain("bow-glass");

    const studioFiles = [
      "pages/StudioPage.tsx",
      "components/studio/CanvasPreview.tsx",
      "components/studio/CommentSidebar.tsx",
      "components/studio/ResumeEditorPanel.tsx",
      "components/studio/FloatingNodeToolbar.tsx",
      "components/studio/TemplatePickerModal.tsx",
      "components/studio/ExportDialog.tsx",
      "components/studio/AiPolishDialog.tsx",
      "components/studio/SnapshotDrawer.tsx",
      "components/studio/ImportHtmlDialog.tsx",
    ];
    for (const rel of studioFiles) {
      const content = fs.readFileSync(path.join(srcDir, rel), "utf8");
      for (const forbidden of [
        "BowRibbonIcon",
        "bow-cta-gradient",
        "bow-rose-pill",
        "bow-cyan-btn",
        "bow-indigo-btn",
        "bow-ai-action-btn",
        "bow-resolve-btn",
      ]) {
        expect(content, `${rel} should not contain ${forbidden}`).not.toContain(
          forbidden,
        );
      }
    }
  });

  it("allows toggling between strict single-page A4 and multi-page layout in ResumeEditorPanel", async () => {
    const user = userEvent.setup();
    const resume = makeFictionalResume({
      template_family: "classic-18",
      template_id: "classic-06",
      content: {
        ...makeFictionalResume().content,
        template: {
          ...makeFictionalResume().content.template,
          family: "classic-18",
          template_id: "classic-06",
          layout: "two-page",
          page_break_before: ["skills"],
        },
      },
    });
    const onUpdateContent = vi.fn();

    render(
      <ResumeEditorPanel
        resume={resume}
        claims={[]}
        activeTemplateMeta={{
          id: "classic-06",
          name: "06 · 墨黑时间线",
          family: "classic-18",
          category: "双页单栏",
          body_classes: "variant-black variant-timeline variant-two-page",
          layout_mode: "single",
          default_pages: "two-page",
          english_subtitles: false,
          source_relpath: "templates-html/06.html",
          description: "",
        }}
        onUpdateMeta={vi.fn()}
        onUpdateContent={onUpdateContent}
      />,
    );

    await user.click(screen.getByRole("tab", { name: /排版与分页/ }));
    const onePageBtn = screen.getByRole("button", { name: /严格单页 A4/ });
    await user.click(onePageBtn);

    expect(onUpdateContent).toHaveBeenCalled();
    const updater = onUpdateContent.mock.calls[0][0] as (
      prev: typeof resume.content,
    ) => typeof resume.content;
    const updated = updater(resume.content);
    expect(updated.template.layout).toBe("one-page");
    expect(updated.template.page_mode).toBe("paged");
    expect(updated.template.page_break_before).toEqual([]);
  });

  it("displays node-scoped gate blockers, open comments, and line-wrap warnings directly on FloatingNodeToolbar", () => {
    const resume = makeFictionalResume();
    const iframeRef = { current: null };
    const selectedNode = {
      nodeId: "skills.sk-1",
      claimId: "CLM-001",
      text: "后端与存储：熟悉 Python、FastAPI、PostgreSQL 与 Redis。",
      rect: { top: 200, left: 40, width: 520, height: 34, bottom: 234, right: 560 },
    };
    render(
      <FloatingNodeToolbar
        iframeRef={iframeRef}
        zoom={1}
        selectedNode={selectedNode}
        content={resume.content}
        claims={[]}
        gateIssues={[
          {
            code: "UNCONFIRMED_CLAIM",
            severity: "blocker",
            node_id: "skills.sk-1",
            claim_id: "CLM-001",
            message: "引用的 Claim 状态为「待确认」，不可用于最终导出。",
          },
          {
            code: "UNBOUND_BULLET",
            severity: "warning",
            node_id: "projects.proj-1.bullets.b-1",
            claim_id: null,
            message: "其他节点告警，不应出现。",
          },
        ]}
        nodeComments={[
          {
            id: "cmt-1",
            resume_id: resume.id,
            node_id: "skills.sk-1",
            claim_id: "CLM-001",
            quote_text: "后端与存储",
            author_type: "user",
            severity: "info",
            body: "建议补充 MySQL 索引调优经历。",
            suggested_text: null,
            status: "open",
            created_at: "2026-12-01T09:00:00Z",
          },
        ]}
        wrapIssue={{
          nodeId: "skills.sk-1",
          lineCount: 2,
          lastLinePct: 24,
          tailText: "Redis。",
        }}
        onClose={vi.fn()}
        onSaveText={vi.fn()}
        onBindClaim={vi.fn()}
        onAddComment={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByText(/引用的 Claim 状态为「待确认」/)).toBeInTheDocument();
    expect(screen.getByText(/建议补充 MySQL 索引调优经历/)).toBeInTheDocument();
    expect(screen.getByText(/末行约占 24%/)).toBeInTheDocument();
    expect(screen.getByText(/Redis。/)).toBeInTheDocument();
    expect(screen.queryByText(/其他节点告警/)).not.toBeInTheDocument();
  });
});
