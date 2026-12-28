import { useParams } from "react-router-dom";
import { FileText, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { formatShortDate } from "@/lib/utils";

const AUDIENCE_LABEL: Record<string, string> = {
  general: "通用",
  hr: "HR 视角",
  tech: "技术面视角",
};

export function StudioPlaceholderPage() {
  const { resumeId } = useParams();
  const resumes = useWorkspaceStore((s) => s.resumes);
  const activeResume = resumeId
    ? resumes.find((item) => item.id === resumeId)
    : undefined;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-6 py-10">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-brand-border bg-brand-soft text-brand">
          <Layers className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            简历工作室（三栏预览与批注）
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            实时 A4 预览、模板切换、行内批注与受门禁保护的导出工作台将在下一步（Task 7）接入此路由。
            {activeResume
              ? ` 当前定位简历：${activeResume.title}`
              : resumeId
                ? ` 当前定位 ID：${resumeId}`
                : ""}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>当前工作区简历列表</CardTitle>
          <CardDescription>
            共{" "}
            <span className="tabular-nums font-medium text-slate-700">
              {resumes.length}
            </span>{" "}
            份简历版本。
          </CardDescription>
        </CardHeader>
        <CardContent>
          {resumes.length === 0 ? (
            <div className="rounded-md border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center text-xs text-slate-500">
              当前工作区暂无简历记录。
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {resumes.map((resume) => (
                <div
                  key={resume.id}
                  className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">
                        {resume.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        <span>{resume.target_role || "未指定目标岗位"}</span>
                        <span>·</span>
                        <span className="font-mono text-[11px]">
                          {resume.template_id}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant="outline">
                      {AUDIENCE_LABEL[resume.audience] ?? resume.audience}
                    </Badge>
                    <span className="tabular-nums text-[11px] text-slate-400">
                      {formatShortDate(resume.updated_at)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
