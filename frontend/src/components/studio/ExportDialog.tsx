import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Download,
  FileCode2,
  FileText,
  FileType2,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, ExportGateError } from "@/lib/api";
import { AUDIENCE_LABELS } from "@/lib/previewProtocol";
import { cn } from "@/lib/utils";
import type {
  ExportFormat,
  ExportMode,
  ExportResult,
  GateReport,
  ResumeRecord,
} from "@/types/api";

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resume: ResumeRecord;
  gateReport: GateReport | null;
  onLocateNode: (nodeId: string) => void;
  onExported?: (result: ExportResult) => void;
}

const FORMAT_OPTIONS: Array<{
  value: ExportFormat;
  label: string;
  desc: string;
  icon: typeof FileCode2;
}> = [
  {
    value: "html",
    label: "自包含 HTML",
    desc: "保留样式与图片，浏览器打开即阅",
    icon: FileCode2,
  },
  {
    value: "pdf",
    label: "精确 A4 PDF",
    desc: "无头浏览器导出，1:1 复刻打印页",
    icon: FileText,
  },
  {
    value: "latex",
    label: "LaTeX (.tex / .zip)",
    desc: "导出可上传 Overleaf 的源码包",
    icon: FileType2,
  },
];

const LATEX_TEMPLATES = [
  { id: "latex-asu", name: "ASu 蓝色单栏", desc: "蓝线强调与高密度单栏结构" },
  { id: "latex-compact", name: "紧凑单栏色块", desc: "单页色块标题，高信息密度" },
  { id: "latex-academic", name: "学术黑白风", desc: "克制黑白排版，适合科研投递" },
];

export function ExportDialog({
  open,
  onOpenChange,
  resume,
  gateReport,
  onLocateNode,
  onExported,
}: ExportDialogProps) {
  const [format, setFormat] = useState<ExportFormat>("html");
  const [mode, setMode] = useState<ExportMode>("final");
  const [latexTemplateId, setLatexTemplateId] = useState("latex-asu");
  const [exporting, setExporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [blockedReport, setBlockedReport] = useState<GateReport | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);

  const clearOutcome = () => {
    setErrorMessage(null);
    setBlockedReport(null);
    setResult(null);
  };

  useEffect(() => {
    if (open) {
      clearOutcome();
    }
  }, [open, resume.id]);

  const executeExport = async (overrideMode?: ExportMode) => {
    const targetMode = overrideMode ?? mode;
    if (overrideMode) {
      setMode(overrideMode);
    }
    setExporting(true);
    setErrorMessage(null);
    setBlockedReport(null);
    setResult(null);

    try {
      const res = await api.exportResume(resume.id, {
        format,
        mode: targetMode,
        ...(format === "latex" ? { latex_template_id: latexTemplateId } : {}),
      });
      setResult(res);
      onExported?.(res);
    } catch (err) {
      if (err instanceof ExportGateError) {
        setBlockedReport(err.gateReport);
        setErrorMessage(err.message);
      } else {
        setErrorMessage(err instanceof Error ? err.message : "导出失败");
      }
    } finally {
      setExporting(false);
    }
  };

  const blockerCount = gateReport?.blocker_count ?? 0;
  const warningCount = gateReport?.warning_count ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="h-4 w-4 text-brand" />
            <span>导出简历</span>
            <Badge variant="brand">{AUDIENCE_LABELS[resume.audience]}</Badge>
          </DialogTitle>
          <DialogDescription>
            正式投递版将执行证据与占位符门禁校验；草稿版文件名自动附加 -DRAFT 后缀。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!blockedReport && !result && (blockerCount > 0 || warningCount > 0) && (
            <div
              className={cn(
                "flex items-center gap-2 rounded-[8px] border px-3.5 py-2.5 text-[13px]",
                blockerCount > 0
                  ? "border-negative-border bg-negative-soft text-negative"
                  : "border-warning-border bg-warning-soft text-warning",
              )}
            >
              {blockerCount > 0 ? (
                <ShieldAlert className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>
                当前预览检测到 {blockerCount} 项阻断、{warningCount} 项告警。
              </span>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-[13px] font-medium text-ink">导出格式</label>
            <div className="grid grid-cols-3 gap-2.5">
              {FORMAT_OPTIONS.map(({ value, label, desc, icon: Icon }) => {
                const active = format === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      if (format !== value) {
                        setFormat(value);
                        clearOutcome();
                      }
                    }}
                    className={cn(
                      "flex flex-col items-start gap-1.5 rounded-[10px] border p-3 text-left transition-colors cursor-pointer",
                      active
                        ? "border-brand bg-brand-soft"
                        : "border-border-hairline bg-surface-raised/60 hover:bg-surface-raised",
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4",
                        active ? "text-brand" : "text-ink-muted",
                      )}
                    />
                    <span className="text-[13px] font-semibold text-ink">
                      {label}
                    </span>
                    <span className="text-xs leading-snug text-ink-muted">
                      {desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {format === "latex" && (
            <div className="space-y-2 rounded-[10px] border border-border-hairline bg-surface-muted p-3.5">
              <div className="text-xs font-medium text-ink-secondary">
                选择 LaTeX 母版
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {LATEX_TEMPLATES.map((tpl) => {
                  const active = latexTemplateId === tpl.id;
                  return (
                    <label
                      key={tpl.id}
                      className={cn(
                        "flex cursor-pointer items-start gap-2 rounded-[8px] border p-2.5 transition-colors",
                        active
                          ? "border-brand bg-brand-soft"
                          : "border-border-hairline bg-surface-raised hover:bg-surface-active",
                      )}
                    >
                      <input
                        type="radio"
                        name="latex-template"
                        value={tpl.id}
                        checked={active}
                        onChange={() => {
                          if (latexTemplateId !== tpl.id) {
                            setLatexTemplateId(tpl.id);
                            clearOutcome();
                          }
                        }}
                        className="mt-0.5 accent-brand"
                      />
                      <div>
                        <div className="text-xs font-medium text-ink">
                          {tpl.name}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                          {tpl.desc}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-[13px] font-medium text-ink">导出模式</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (mode !== "final") {
                    setMode("final");
                    clearOutcome();
                  }
                }}
                className={cn(
                  "rounded-[10px] border px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                  mode === "final"
                    ? "border-brand bg-brand-soft text-ink"
                    : "border-border-hairline bg-surface-raised/60 text-ink-secondary hover:bg-surface-raised",
                )}
              >
                <div className="text-[13px] font-semibold">正式投递版</div>
                <div className="mt-0.5 text-xs text-ink-muted">
                  严格通过门禁校验
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mode !== "draft") {
                    setMode("draft");
                    clearOutcome();
                  }
                }}
                className={cn(
                  "rounded-[10px] border px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                  mode === "draft"
                    ? "border-warning-border bg-warning-soft text-warning"
                    : "border-border-hairline bg-surface-raised/60 text-ink-secondary hover:bg-surface-raised",
                )}
              >
                <div className="text-[13px] font-semibold">
                  内部草稿版 (-DRAFT)
                </div>
                <div className="mt-0.5 text-xs opacity-85">
                  跳过阻断供内部审阅
                </div>
              </button>
            </div>
          </div>

          {blockedReport && (
            <div className="space-y-2.5 rounded-[10px] border border-negative-border bg-negative-soft p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-negative">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>
                    正式导出被门禁阻断（{blockedReport.blocker_count} 项阻断）
                  </span>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={exporting}
                  onClick={() => void executeExport("draft")}
                  className="border-negative-border bg-surface text-negative hover:bg-negative-soft"
                >
                  改导出草稿版
                </Button>
              </div>
              <ul className="max-h-44 space-y-1.5 overflow-y-auto">
                {blockedReport.issues.map((issue, idx) => (
                  <li
                    key={`${issue.code}-${issue.node_id}-${idx}`}
                    className="flex items-start justify-between gap-2 rounded-[8px] border border-negative-border/60 bg-surface px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            issue.severity === "blocker" ? "danger" : "warning"
                          }
                        >
                          {issue.severity === "blocker" ? "阻断" : "告警"}
                        </Badge>
                        <span className="truncate font-mono text-[11px] text-ink-muted">
                          {issue.node_id}
                        </span>
                      </div>
                      <p className="text-[13px] text-ink">{issue.message}</p>
                    </div>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="shrink-0 text-accent-text hover:bg-brand-soft"
                      onClick={() => {
                        onLocateNode(issue.node_id);
                        onOpenChange(false);
                      }}
                    >
                      <Crosshair className="h-3 w-3" />
                      <span>定位到画布</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {errorMessage && !blockedReport && (
            <div className="rounded-[8px] border border-negative-border bg-negative-soft px-3.5 py-2.5 text-[13px] text-negative">
              {errorMessage}
            </div>
          )}

          {result && (
            <div className="flex items-center justify-between gap-3 rounded-[10px] border border-positive-border bg-positive-soft p-3.5">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-positive">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>导出成功</span>
                  <Badge variant="success">
                    {result.mode === "draft" ? "草稿版" : "正式版"}
                  </Badge>
                </div>
                <p className="truncate font-mono text-xs text-ink">
                  {result.filename}
                </p>
              </div>
              <Button asChild size="sm">
                <a href={result.download_url} download={result.filename}>
                  <Download className="h-3.5 w-3.5" />
                  <span>下载文件</span>
                </a>
              </Button>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          <Button disabled={exporting} onClick={() => void executeExport()}>
            {exporting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>开始导出</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
