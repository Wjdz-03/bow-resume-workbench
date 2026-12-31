import type {
  AudienceType,
  BulletItem,
  CanonicalResumeContent,
  ProfileInfo,
} from "@/types/api";

export const SOURCE_PREVIEW = "resume-workbench-preview" as const;
export const SOURCE_HOST = "resume-workbench-host" as const;

export interface QaPageMetric {
  page: number;
  fill: number;
  overflowPx: number;
  appliedScale?: number;
  autoFitted?: boolean;
}

export interface WrapIssue {
  nodeId: string;
  lineCount: number;
  lastLinePct: number;
  tailText: string;
}

export interface NodeRect {
  top: number;
  left: number;
  width: number;
  height: number;
  bottom: number;
  right: number;
}

export interface SelectedNodeInfo {
  nodeId: string;
  claimId: string | null;
  text: string;
  rect: NodeRect;
}

export interface NodeSelectMessage {
  source: typeof SOURCE_PREVIEW;
  type: "node-select";
  nodeId: string;
  claimId: string | null;
  text: string;
  rect: NodeRect;
}

export interface QaMetricsMessage {
  source: typeof SOURCE_PREVIEW;
  type: "qa-metrics";
  pages: QaPageMetric[];
  wrapIssues?: WrapIssue[];
}

export type PreviewBridgeMessage = NodeSelectMessage | QaMetricsMessage;

export interface HighlightNodeMessage {
  source: typeof SOURCE_HOST;
  type: "highlight-node";
  nodeId: string;
}

export interface RequestQaMessage {
  source: typeof SOURCE_HOST;
  type: "request-qa";
}

export type HostBridgeMessage = HighlightNodeMessage | RequestQaMessage;

export type QaPageStatus = "ok" | "warning" | "error";

export interface NodeTextValue {
  label?: string;
  text: string;
  claimId: string | null;
  editable: boolean;
  hasLabel: boolean;
  supportsClaim: boolean;
  kind: "profile" | "heading" | "bullet" | "entry-item" | "field";
}

export interface NodeTextPatch {
  label?: string;
  text?: string;
  claimId?: string | null;
}

export const AUDIENCE_LABELS: Record<AudienceType, string> = {
  general: "通用",
  hr: "HR 初筛",
  tech: "技术面",
};

export const ALL_SECTIONS = [
  "education",
  "experience",
  "projects",
  "skills",
  "school",
  "self_evaluation",
] as const;

export type ResumeSectionKey = (typeof ALL_SECTIONS)[number];

export const SECTION_LABELS: Record<ResumeSectionKey, string> = {
  education: "教育经历",
  experience: "实习经历",
  projects: "项目经历",
  skills: "技能与其他",
  school: "校园经历与荣誉",
  self_evaluation: "自我评价",
};

const PROFILE_STRING_FIELDS = new Set<keyof ProfileInfo>([
  "name",
  "target_role",
  "city",
  "birth_date",
  "political_status",
  "language",
  "phone",
  "email",
  "wechat_or_portfolio",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseNodeRect(value: unknown): NodeRect | null {
  if (!isRecord(value)) return null;
  const { top, left, width, height, bottom, right } = value;
  if (
    !isFiniteNumber(top) ||
    !isFiniteNumber(left) ||
    !isFiniteNumber(width) ||
    !isFiniteNumber(height) ||
    !isFiniteNumber(bottom) ||
    !isFiniteNumber(right)
  ) {
    return null;
  }
  return { top, left, width, height, bottom, right };
}

export function parsePreviewMessage(data: unknown): PreviewBridgeMessage | null {
  if (!isRecord(data) || data.source !== SOURCE_PREVIEW) {
    return null;
  }
  if (data.type === "node-select") {
    if (typeof data.nodeId !== "string" || !data.nodeId.trim()) {
      return null;
    }
    const rect = parseNodeRect(data.rect);
    if (!rect) return null;
    return {
      source: SOURCE_PREVIEW,
      type: "node-select",
      nodeId: data.nodeId,
      claimId: typeof data.claimId === "string" && data.claimId ? data.claimId : null,
      text: typeof data.text === "string" ? data.text : "",
      rect,
    };
  }
  if (data.type === "qa-metrics") {
    if (!Array.isArray(data.pages)) return null;
    const pages: QaPageMetric[] = [];
    for (const item of data.pages) {
      if (
        isRecord(item) &&
        isFiniteNumber(item.page) &&
        isFiniteNumber(item.fill) &&
        isFiniteNumber(item.overflowPx)
      ) {
        pages.push({
          page: item.page,
          fill: item.fill,
          overflowPx: item.overflowPx,
          ...(isFiniteNumber(item.appliedScale)
            ? { appliedScale: item.appliedScale }
            : {}),
          ...(typeof item.autoFitted === "boolean"
            ? { autoFitted: item.autoFitted }
            : {}),
        });
      }
    }
    const result: QaMetricsMessage = {
      source: SOURCE_PREVIEW,
      type: "qa-metrics",
      pages,
    };
    if (Array.isArray(data.wrapIssues)) {
      const wrapIssues: WrapIssue[] = [];
      for (const item of data.wrapIssues) {
        if (
          isRecord(item) &&
          typeof item.nodeId === "string" &&
          item.nodeId.trim() &&
          isFiniteNumber(item.lineCount) &&
          isFiniteNumber(item.lastLinePct) &&
          typeof item.tailText === "string"
        ) {
          wrapIssues.push({
            nodeId: item.nodeId,
            lineCount: item.lineCount,
            lastLinePct: item.lastLinePct,
            tailText: item.tailText,
          });
        }
      }
      result.wrapIssues = wrapIssues;
    }
    return result;
  }
  return null;
}

export function postToPreviewFrame(
  iframe: HTMLIFrameElement | null,
  message: HostBridgeMessage,
): void {
  if (!iframe?.contentWindow) return;
  iframe.contentWindow.postMessage(message, "*");
}

export function evaluateQaPageStatus(
  metric: QaPageMetric,
  isSinglePage: boolean,
  isLastPage: boolean,
): QaPageStatus {
  if (metric.overflowPx > 0) return "error";
  if (metric.autoFitted) {
    if (metric.appliedScale !== undefined && metric.appliedScale < 0.8) {
      return "warning";
    }
    return metric.fill >= 82 ? "ok" : "warning";
  }
  if (isSinglePage) {
    if (metric.fill > 96) return "error";
    if (metric.fill >= 82) return "ok";
    return "warning";
  }
  if (!isLastPage) {
    if (metric.fill > 98) return "error";
    if (metric.fill >= 88) return "ok";
    return "warning";
  }
  if (metric.fill > 96) return "error";
  if (metric.fill >= 70) return "ok";
  return "warning";
}

function updateBulletList(
  bullets: BulletItem[],
  bulletId: string,
  patch: NodeTextPatch,
): BulletItem[] {
  return bullets.map((bullet) => {
    if (bullet.id !== bulletId) return bullet;
    return {
      ...bullet,
      ...(patch.label !== undefined ? { label: patch.label } : {}),
      ...(patch.text !== undefined ? { text: patch.text } : {}),
      ...(patch.claimId !== undefined ? { claim_id: patch.claimId } : {}),
    };
  });
}

function bulletToNodeValue(bullet: BulletItem): NodeTextValue {
  return {
    label: bullet.label,
    text: bullet.text,
    claimId: bullet.claim_id ?? null,
    editable: true,
    hasLabel: true,
    supportsClaim: true,
    kind: "bullet",
  };
}

export function getNodeText(
  content: CanonicalResumeContent,
  nodeId: string,
): NodeTextValue | null {
  const parts = nodeId.split(".");
  if (parts.length < 2) return null;

  const [section, first, second, third, fourth, fifth] = parts;

  if (section === "profile") {
    if (parts.length === 2 && first === "headline") {
      return {
        text: content.profile.headline_items.join(" · "),
        claimId: null,
        editable: true,
        hasLabel: false,
        supportsClaim: false,
        kind: "profile",
      };
    }
    if (parts.length === 3 && first === "headline_items") {
      const idx = Number(second);
      if (!Number.isInteger(idx) || idx < 0 || idx >= content.profile.headline_items.length) {
        return null;
      }
      return {
        text: content.profile.headline_items[idx],
        claimId: null,
        editable: true,
        hasLabel: false,
        supportsClaim: false,
        kind: "profile",
      };
    }
    if (parts.length === 2 && PROFILE_STRING_FIELDS.has(first as keyof ProfileInfo)) {
      return {
        text: String(content.profile[first as keyof ProfileInfo] ?? ""),
        claimId: null,
        editable: true,
        hasLabel: false,
        supportsClaim: false,
        kind: "profile",
      };
    }
    return null;
  }

  if (section === "education") {
    const edu = content.education.find((item) => item.id === first);
    if (!edu) return null;
    if (parts.length === 3 && second === "head") {
      return {
        text: [edu.school, edu.major_degree, edu.dates].filter(Boolean).join(" · "),
        claimId: null,
        editable: false,
        hasLabel: false,
        supportsClaim: false,
        kind: "heading",
      };
    }
    if (parts.length === 3 && (second === "school" || second === "major_degree" || second === "dates")) {
      return {
        text: edu[second],
        claimId: null,
        editable: true,
        hasLabel: false,
        supportsClaim: false,
        kind: "field",
      };
    }
    if (parts.length === 4 && second === "bullets") {
      const bullet = edu.bullets.find((item) => item.id === third);
      return bullet ? bulletToNodeValue(bullet) : null;
    }
    return null;
  }

  if (section === "experience") {
    const exp = content.experience.find((item) => item.id === first);
    if (!exp) return null;
    if (parts.length === 3 && second === "head") {
      return {
        text: [exp.organization, exp.role, exp.dates].filter(Boolean).join(" · "),
        claimId: null,
        editable: false,
        hasLabel: false,
        supportsClaim: false,
        kind: "heading",
      };
    }
    if (parts.length === 3 && (second === "organization" || second === "role" || second === "dates")) {
      return {
        text: exp[second],
        claimId: null,
        editable: true,
        hasLabel: false,
        supportsClaim: false,
        kind: "field",
      };
    }
    if (parts.length === 4 && second === "bullets") {
      const bullet = exp.bullets.find((item) => item.id === third);
      return bullet ? bulletToNodeValue(bullet) : null;
    }
    if (second === "sub_projects") {
      const sp = exp.sub_projects.find((item) => item.id === third);
      if (!sp) return null;
      if (parts.length === 5 && fourth === "head") {
        return {
          text: [sp.name, sp.subtitle].filter(Boolean).join(" | "),
          claimId: null,
          editable: false,
          hasLabel: false,
          supportsClaim: false,
          kind: "heading",
        };
      }
      if (parts.length === 5 && (fourth === "name" || fourth === "subtitle" || fourth === "url")) {
        return {
          text: sp[fourth],
          claimId: null,
          editable: true,
          hasLabel: false,
          supportsClaim: false,
          kind: "field",
        };
      }
      if (parts.length === 6 && fourth === "bullets") {
        const bullet = sp.bullets.find((item) => item.id === fifth);
        return bullet ? bulletToNodeValue(bullet) : null;
      }
    }
    return null;
  }

  if (section === "projects") {
    const proj = content.projects.find((item) => item.id === first);
    if (!proj) return null;
    if (parts.length === 3 && second === "head") {
      return {
        text: [proj.organization, proj.name, proj.dates].filter(Boolean).join(" · "),
        claimId: null,
        editable: false,
        hasLabel: false,
        supportsClaim: false,
        kind: "heading",
      };
    }
    if (
      parts.length === 3 &&
      (second === "organization" ||
        second === "name" ||
        second === "subtitle" ||
        second === "dates" ||
        second === "url")
    ) {
      return {
        text: proj[second],
        claimId: null,
        editable: true,
        hasLabel: false,
        supportsClaim: false,
        kind: "field",
      };
    }
    if (parts.length === 4 && second === "bullets") {
      const bullet = proj.bullets.find((item) => item.id === third);
      return bullet ? bulletToNodeValue(bullet) : null;
    }
    return null;
  }

  if (
    parts.length === 2 &&
    (section === "skills" || section === "school" || section === "self_evaluation")
  ) {
    const item = content[section].find((entry) => entry.id === first);
    if (!item) return null;
    return {
      label: item.label,
      text: item.text,
      claimId: item.claim_id ?? null,
      editable: true,
      hasLabel: true,
      supportsClaim: true,
      kind: "entry-item",
    };
  }

  return null;
}

export function setNodeText(
  content: CanonicalResumeContent,
  nodeId: string,
  patch: NodeTextPatch,
): CanonicalResumeContent {
  const parts = nodeId.split(".");
  if (parts.length < 2) return content;

  const [section, first, second, third, fourth, fifth] = parts;

  if (section === "profile") {
    if (parts.length === 2 && first === "headline" && patch.text !== undefined) {
      const items = patch.text
        .split(/\s*[·|]\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        ...content,
        profile: {
          ...content.profile,
          headline_items: items,
        },
      };
    }
    if (parts.length === 3 && first === "headline_items" && patch.text !== undefined) {
      const idx = Number(second);
      if (!Number.isInteger(idx) || idx < 0 || idx >= content.profile.headline_items.length) {
        return content;
      }
      const nextItems = content.profile.headline_items.slice();
      nextItems[idx] = patch.text;
      return {
        ...content,
        profile: {
          ...content.profile,
          headline_items: nextItems,
        },
      };
    }
    if (
      parts.length === 2 &&
      PROFILE_STRING_FIELDS.has(first as keyof ProfileInfo) &&
      patch.text !== undefined
    ) {
      return {
        ...content,
        profile: {
          ...content.profile,
          [first]: patch.text,
        },
      };
    }
    return content;
  }

  if (section === "education") {
    if (parts.length === 3 && (second === "school" || second === "major_degree" || second === "dates") && patch.text !== undefined) {
      return {
        ...content,
        education: content.education.map((edu) =>
          edu.id === first ? { ...edu, [second]: patch.text } : edu,
        ),
      };
    }
    if (parts.length === 4 && second === "bullets") {
      return {
        ...content,
        education: content.education.map((edu) =>
          edu.id === first
            ? { ...edu, bullets: updateBulletList(edu.bullets, third, patch) }
            : edu,
        ),
      };
    }
    return content;
  }

  if (section === "experience") {
    if (parts.length === 3 && (second === "organization" || second === "role" || second === "dates") && patch.text !== undefined) {
      return {
        ...content,
        experience: content.experience.map((exp) =>
          exp.id === first ? { ...exp, [second]: patch.text } : exp,
        ),
      };
    }
    if (parts.length === 4 && second === "bullets") {
      return {
        ...content,
        experience: content.experience.map((exp) =>
          exp.id === first
            ? { ...exp, bullets: updateBulletList(exp.bullets, third, patch) }
            : exp,
        ),
      };
    }
    if (second === "sub_projects") {
      if (parts.length === 5 && (fourth === "name" || fourth === "subtitle" || fourth === "url") && patch.text !== undefined) {
        return {
          ...content,
          experience: content.experience.map((exp) =>
            exp.id === first
              ? {
                  ...exp,
                  sub_projects: exp.sub_projects.map((sp) =>
                    sp.id === third ? { ...sp, [fourth]: patch.text } : sp,
                  ),
                }
              : exp,
          ),
        };
      }
      if (parts.length === 6 && fourth === "bullets") {
        return {
          ...content,
          experience: content.experience.map((exp) =>
            exp.id === first
              ? {
                  ...exp,
                  sub_projects: exp.sub_projects.map((sp) =>
                    sp.id === third
                      ? { ...sp, bullets: updateBulletList(sp.bullets, fifth, patch) }
                      : sp,
                  ),
                }
              : exp,
          ),
        };
      }
    }
    return content;
  }

  if (section === "projects") {
    if (
      parts.length === 3 &&
      (second === "organization" ||
        second === "name" ||
        second === "subtitle" ||
        second === "dates" ||
        second === "url") &&
      patch.text !== undefined
    ) {
      return {
        ...content,
        projects: content.projects.map((proj) =>
          proj.id === first ? { ...proj, [second]: patch.text } : proj,
        ),
      };
    }
    if (parts.length === 4 && second === "bullets") {
      return {
        ...content,
        projects: content.projects.map((proj) =>
          proj.id === first
            ? { ...proj, bullets: updateBulletList(proj.bullets, third, patch) }
            : proj,
        ),
      };
    }
    return content;
  }

  if (
    parts.length === 2 &&
    (section === "skills" || section === "school" || section === "self_evaluation")
  ) {
    const updater = <T extends { id: string; label: string; text: string; claim_id?: string | null }>(
      list: T[],
    ): T[] =>
      list.map((item) => {
        if (item.id !== first) return item;
        return {
          ...item,
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.text !== undefined ? { text: patch.text } : {}),
          ...(patch.claimId !== undefined ? { claim_id: patch.claimId } : {}),
        };
      });

    return {
      ...content,
      [section]: updater(content[section]),
    };
  }

  return content;
}

export function generateNodeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${rand}`;
}

export function createEmptyResumeContent(
  templateId = "asu-default",
  templateFamily = "asu",
): CanonicalResumeContent {
  return {
    schema_version: 1,
    template: {
      family: templateFamily,
      template_id: templateId,
      page_mode: "paged",
      layout: "one-page",
      fit: { spacing: "normal", line_height: "normal", scale: 1.0 },
      section_order: ["education", "experience", "projects", "skills", "school"],
      hidden_sections: ["self_evaluation"],
      sidebar_sections: ["education", "skills", "school"],
      page_break_before: [],
    },
    profile: {
      name: "",
      target_role: "",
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
  };
}
