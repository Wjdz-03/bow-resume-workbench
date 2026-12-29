import fs from "node:fs";
import path from "node:path";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { TrackerPage } from "@/pages/TrackerPage";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { ApplicationRecord, OfferCompareResponse } from "@/types/api";

function makeOfferApp(
  id: string,
  company: string,
  role: string,
  city: string,
  missingStability = false,
): ApplicationRecord {
  return {
    id,
    company,
    role,
    applied_date: "2026-12-01",
    status: "Offer",
    resume_id: "demo-res-tech",
    snapshot_id: `snap-${id}`,
    match_id: null,
    evidence_note: "收到正式电子 Offer 邮件",
    next_step: "核实待确认项后答复",
    offer_details: {
      city,
      deadline: "2027-01-08",
      compensation_summary: company === "示例星云科技" ? "24k × 15 薪" : "19k × 14 薪",
      probation_note: "试用期 3 个月全额",
      benefits_note: "五险一金 12%",
      uncertainties: ["业务线商业化节奏待观察"],
      negotiation_points: ["可沟通签字费与入职时间"],
      decision_conclusion: "",
      dimensions: {
        compensation: { fact: "现金占比高", score: company === "示例星云科技" ? 5 : 3, evidence: "Offer 原文", pending_question: "" },
        growth: { fact: "核心 AI 平台", score: 4, evidence: "二面主管交流", pending_question: "" },
        team: { fact: "工程规范好", score: 4, evidence: "团队反馈", pending_question: "" },
        stability: missingStability
          ? { fact: "", score: null, evidence: "", pending_question: "向 HR 确认预算与编制" }
          : { fact: "国企控股抗周期", score: 5, evidence: "年报", pending_question: "" },
        personal_cost: { fact: "通勤 35 分钟", score: 4, evidence: "个人测算", pending_question: "" },
      },
    },
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
  };
}

describe("TrackerPage funnel, frozen snapshot preview, and multi-Offer decision comparison", () => {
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
          title: "林知远 · 技术面版",
          target_role: "AI 应用开发工程师",
          audience: "tech",
          paired_resume_id: null,
          match_id: null,
          template_family: "asu",
          template_id: "asu-default",
          content: {} as never,
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
      claims: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders funnel counts, previews immutable snapshot, and runs multi-Offer weighted comparison", async () => {
    const appA = makeOfferApp("app-1", "示例星云科技", "AI 应用开发工程师", "杭州", true);
    const appB = makeOfferApp("app-2", "示例青禾数科", "智能金融研发工程师", "上海", false);

    vi.spyOn(api, "getApplications").mockResolvedValue({
      items: [appA, appB],
      funnel_counts: {
        已投递: 0,
        筛选中: 0,
        测评中: 0,
        面试: 0,
        Offer: 2,
        "拒绝/已结束": 0,
        待确认: 0,
      },
      total: 2,
    });
    vi.spyOn(api, "getMatches").mockResolvedValue([]);
    const previewSpy = vi
      .spyOn(api, "previewFrozenSnapshot")
      .mockResolvedValue({
        snapshot: {
          id: "snap-app-1",
          trigger_type: "application",
          label: "投递冻结：示例星云科技 · AI 应用开发工程师",
          content_hash: "abc123",
          artifact_format: null,
          pdf_path: null,
          export_dir: null,
          created_at: "2026-12-01T00:00:00Z",
        },
        html: "<html><body><h1>林知远冻结快照</h1></body></html>",
        has_pdf: false,
        download_url: null,
      });

    const comparePayload: OfferCompareResponse = {
      scale_note: "统一 1–5 分尺度；待确认项绝不按 0 分混算。",
      normalized_weights: {
        compensation: 25,
        growth: 25,
        team: 20,
        stability: 15,
        personal_cost: 15,
      },
      weight_note: "已按你设定的 100% 权重计算。",
      ranking_status: "ranked",
      ranking_summary: "按当前已确认维度，示例星云科技暂居首位（4.29，覆盖权重 85%），但有 1 项待确认。",
      offers: [
        {
          application_id: "app-1",
          company: "示例星云科技",
          role: "AI 应用开发工程师",
          city: "杭州",
          deadline: "2027-01-08",
          compensation_summary: "24k × 15 薪",
          weighted_score: 4.29,
          covered_dimensions: ["compensation", "growth", "team", "personal_cost"],
          missing_dimensions: ["stability"],
          covered_weight_pct: 85,
          breakdown: [
            { dimension: "compensation", label: "薪资结构", weight_pct: 25, fact: "现金占比高", score: 5, evidence: "Offer 原文", pending_question: "", warning: "" },
            { dimension: "stability", label: "稳定性与风险", weight_pct: 15, fact: "", score: null, evidence: "", pending_question: "向 HR 确认预算与编制", warning: "" },
          ],
          uncertainties: ["业务线商业化节奏待观察"],
          negotiation_points: ["可沟通签字费与入职时间"],
        },
        {
          application_id: "app-2",
          company: "示例青禾数科",
          role: "智能金融研发工程师",
          city: "上海",
          deadline: "2027-01-08",
          compensation_summary: "19k × 14 薪",
          weighted_score: 3.9,
          covered_dimensions: ["compensation", "growth", "team", "stability", "personal_cost"],
          missing_dimensions: [],
          covered_weight_pct: 100,
          breakdown: [
            { dimension: "compensation", label: "薪资结构", weight_pct: 25, fact: "总包略低", score: 3, evidence: "意向书", pending_question: "", warning: "" },
            { dimension: "stability", label: "稳定性与风险", weight_pct: 15, fact: "国企控股抗周期", score: 5, evidence: "年报", pending_question: "", warning: "" },
          ],
          uncertainties: [],
          negotiation_points: [],
        },
      ],
      pending_confirmations: [
        {
          application_id: "app-1",
          company: "示例星云科技",
          dimension: "stability",
          dimension_label: "稳定性与风险",
          weight_pct: 15,
          question: "向 HR 确认预算与编制",
          impact_note: "该维度权重占 15%，当前已排除出加权分母。",
        },
      ],
      tradeoffs: [
        {
          chosen_id: "app-1",
          chosen_label: "示例星云科技 · AI 应用开发工程师",
          kept_advantages: ["薪资结构优于 示例青禾数科（5 vs 3）"],
          given_up: ["放弃 示例青禾数科 已确认的稳定性与风险高分（5 分）"],
        },
      ],
    };
    const compareSpy = vi
      .spyOn(api, "compareOffers")
      .mockResolvedValue(comparePayload);

    render(
      <MemoryRouter>
        <TrackerPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("投递与 Offer 决策看板")).toBeInTheDocument();
    expect(await screen.findByText("示例星云科技")).toBeInTheDocument();
    expect(screen.getByText("示例青禾数科")).toBeInTheDocument();

    // Preview frozen snapshot modal
    fireEvent.click(screen.getAllByRole("button", { name: /查看冻结快照/ })[0]);
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith("demo-res-tech", "snap-app-1");
    });
    expect(await screen.findByText(/投递冻结：示例星云科技/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "关闭预览" }));

    // Switch to Offer Comparison tab & run comparison
    fireEvent.click(screen.getByRole("button", { name: /Offer 决策对比/ }));
    await waitFor(() => {
      expect(compareSpy).toHaveBeenCalled();
    });
    expect(await screen.findByText(/示例星云科技暂居首位/)).toBeInTheDocument();
    expect(screen.getAllByText(/向 HR 确认预算与编制/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/放弃 示例青禾数科 已确认的稳定性与风险高分/)).toBeInTheDocument();
  });

  it("contains zero hardcoded dark hex patches, duplicated logos, or glass-on-content misuse in TrackerPage.tsx", () => {
    const file = fs.readFileSync(
      path.resolve(__dirname, "../pages/TrackerPage.tsx"),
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
