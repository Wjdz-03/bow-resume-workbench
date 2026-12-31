import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, RefreshCw } from "lucide-react";
import { FloatingNodeToolbar } from "@/components/studio/FloatingNodeToolbar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  evaluateQaPageStatus,
  parsePreviewMessage,
  postToPreviewFrame,
  type QaPageMetric,
  type SelectedNodeInfo,
  type WrapIssue,
} from "@/lib/previewProtocol";
import type {
  StudioHighlightRequest,
  StudioZoomMode,
} from "@/stores/useStudioStore";
import { cn } from "@/lib/utils";
import type {
  CanonicalResumeContent,
  ClaimRecord,
  CommentCreateRequest,
  GateReport,
  ResumeCommentRecord,
} from "@/types/api";

interface CanvasPreviewProps {
  previewHtml: string;
  content: CanonicalResumeContent;
  claims: ClaimRecord[];
  gateReport?: GateReport | null;
  comments?: ResumeCommentRecord[];
  zoom: StudioZoomMode;
  onZoomChange: (zoom: StudioZoomMode) => void;
  selectedNode: SelectedNodeInfo | null;
  onSelectNode: (node: SelectedNodeInfo | null) => void;
  qaPages: QaPageMetric[];
  onQaMetrics: (pages: QaPageMetric[]) => void;
  highlightRequest: StudioHighlightRequest | null;
  onSaveNodeText: (label: string | undefined, text: string) => void;
  onBindNodeClaim: (claimId: string | null) => void;
  onAddComment: (req: CommentCreateRequest) => Promise<unknown>;
  onAiPolishNode?: (node: SelectedNodeInfo) => void;
  loading?: boolean;
}

const ZOOM_OPTIONS: Array<{ value: StudioZoomMode; label: string }> = [
  { value: "auto", label: "自适应" },
  { value: 0.75, label: "75%" },
  { value: 0.9, label: "90%" },
  { value: 1.0, label: "100%" },
];

const BASE_FRAME_WIDTH = 860;
const MIN_FRAME_HEIGHT = 1180;

export function CanvasPreview({
  previewHtml,
  content,
  claims,
  gateReport = null,
  comments = [],
  zoom,
  onZoomChange,
  selectedNode,
  onSelectNode,
  qaPages,
  onQaMetrics,
  highlightRequest,
  onSaveNodeText,
  onBindNodeClaim,
  onAddComment,
  onAiPolishNode,
  loading = false,
}: CanvasPreviewProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [frameHeight, setFrameHeight] = useState<number>(MIN_FRAME_HEIGHT);
  const [containerWidth, setContainerWidth] = useState<number>(740);
  const [wrapIssues, setWrapIssues] = useState<WrapIssue[]>([]);
  const [wrapPopoverOpen, setWrapPopoverOpen] = useState(false);

  // Track drafting-mat width so "auto" zoom fits the full A4 paper with balanced margins.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = el.clientWidth;
      if (next > 0) setContainerWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, []);

  const effectiveZoom =
    zoom === "auto"
      ? Math.round(
          Math.min(
            1.0,
            Math.max(0.45, (containerWidth - 88) / BASE_FRAME_WIDTH),
          ) * 1000,
        ) / 1000
      : zoom;

  const measureFrameHeight = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (!doc) return;
      const win = iframe.contentWindow;
      const roots = doc.querySelectorAll("main.sheet, main.resume-page");
      let contentBottom = 0;
      if (roots.length > 0) {
        roots.forEach((el) => {
          const rect = el.getBoundingClientRect();
          const style = win?.getComputedStyle(el);
          const marginBottom = style ? parseFloat(style.marginBottom) || 0 : 0;
          const bottom = rect.bottom + marginBottom;
          if (bottom > contentBottom) {
            contentBottom = bottom;
          }
        });
        const bodyStyle = doc.body ? win?.getComputedStyle(doc.body) : null;
        const bodyPadBottom = bodyStyle
          ? parseFloat(bodyStyle.paddingBottom) || 0
          : 0;
        contentBottom += bodyPadBottom;
      } else if (doc.body) {
        contentBottom = doc.body.getBoundingClientRect().height;
      }
      const next = Math.max(MIN_FRAME_HEIGHT, Math.ceil(contentBottom) + 32);
      setFrameHeight(next);
    } catch {
      setFrameHeight(MIN_FRAME_HEIGHT);
    }
  }, []);

  // Listen to preview iframe bridge messages with strict source validation.
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) {
        return;
      }
      const msg = parsePreviewMessage(event.data);
      if (!msg) return;

      if (msg.type === "node-select") {
        onSelectNode({
          nodeId: msg.nodeId,
          claimId: msg.claimId,
          text: msg.text,
          rect: msg.rect,
        });
      } else if (msg.type === "qa-metrics") {
        onQaMetrics(msg.pages);
        if (msg.wrapIssues) {
          setWrapIssues(msg.wrapIssues);
        }
        measureFrameHeight();
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [onSelectNode, onQaMetrics, measureFrameHeight]);

  // Forward highlight requests into the iframe and smoothly scroll the outer canvas.
  useEffect(() => {
    if (!highlightRequest) return;
    postToPreviewFrame(iframeRef.current, {
      source: "resume-workbench-host",
      type: "highlight-node",
      nodeId: highlightRequest.nodeId,
    });

    try {
      const iframe = iframeRef.current;
      const scroller = scrollContainerRef.current;
      const doc = iframe?.contentDocument;
      if (iframe && scroller && doc) {
        const safeId = CSS.escape(highlightRequest.nodeId);
        const target = doc.querySelector(`[data-node-id="${safeId}"]`);
        if (target) {
          const targetRect = target.getBoundingClientRect();
          const scaledTop = targetRect.top * effectiveZoom;
          const desired = Math.max(
            0,
            scaledTop - scroller.clientHeight / 2 + 24,
          );
          scroller.scrollTo({ top: desired, behavior: "smooth" });
        }
      }
    } catch {
      // Same-origin fallback ignored safely; iframe bridge still handles highlight.
    }
  }, [highlightRequest, effectiveZoom]);

  const scaledWidth = Math.round(BASE_FRAME_WIDTH * effectiveZoom);
  const scaledHeight = Math.round(frameHeight * effectiveZoom);

  return (
    <div className="bow-blueprint-desk relative flex h-full flex-col overflow-hidden rounded-[16px] border border-desk-border">
      {/* Scrollable drafting desk holding the pure white physical A4 sheet */}
      <div
        ref={scrollContainerRef}
        className="relative min-h-0 flex-1 overflow-auto px-6 pb-20 pt-5"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onSelectNode(null);
          }
        }}
      >
        <div
          className="relative mx-auto"
          style={{ width: scaledWidth, height: scaledHeight }}
        >
          {previewHtml ? (
            <iframe
              ref={iframeRef}
              title="简历 A4 实时预览"
              srcDoc={previewHtml}
              sandbox="allow-scripts allow-same-origin allow-popups"
              onLoad={() => {
                measureFrameHeight();
                postToPreviewFrame(iframeRef.current, {
                  source: "resume-workbench-host",
                  type: "request-qa",
                });
              }}
              style={{
                width: BASE_FRAME_WIDTH,
                height: frameHeight,
                transform: `scale(${effectiveZoom})`,
                transformOrigin: "top left",
              }}
              className="elevation-paper block rounded-[3px] bg-white"
            />
          ) : (
            <div className="flex h-[560px] items-center justify-center rounded-[12px] border border-dashed border-desk-empty-border bg-surface/80 text-[13px] text-ink-secondary">
              {loading ? "正在渲染 A4 预览..." : "暂无预览内容"}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Liquid Glass floating QA + Zoom capsule (functional layer only) */}
      <div
        className="bow-glass-pill absolute bottom-3.5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full px-3.5 py-1.5"
        aria-label="画布分页平衡与缩放控制"
      >
        {qaPages.length > 0 && (
          <>
            <div
              className="flex items-center gap-1.5"
              aria-label="A4 页面平衡度"
            >
              {qaPages.map((metric, idx) => {
                const isSingle = qaPages.length === 1;
                const isLast = idx === qaPages.length - 1;
                const status = evaluateQaPageStatus(metric, isSingle, isLast);
                return (
                  <span
                    key={metric.page}
                    className={cn(
                      "inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border px-2 py-0.5 text-xs font-medium tabular-nums",
                      status === "ok" &&
                        "border-positive-border bg-positive-soft text-positive",
                      status === "warning" &&
                        "border-warning-border bg-warning-soft text-warning",
                      status === "error" &&
                        "border-negative-border bg-negative-soft text-negative",
                    )}
                    title={
                      metric.overflowPx > 0
                        ? `第 ${metric.page} 页超出 Printable 区域 ${metric.overflowPx}px`
                        : metric.autoFitted
                          ? `严格单页 A4 自动适配已生效（填充度 ${metric.fill}%${metric.appliedScale && metric.appliedScale < 0.999 ? `，版面缩放 ${Math.round(metric.appliedScale * 100)}%` : "，间距已自动收紧"}）`
                          : `第 ${metric.page} 页填充度 ${metric.fill}%`
                    }
                  >
                    <span>
                      P{metric.page}: {metric.fill}% 填充度
                      {metric.autoFitted && metric.overflowPx === 0
                        ? metric.appliedScale && metric.appliedScale < 0.999
                          ? ` · 单页 ${Math.round(metric.appliedScale * 100)}%`
                          : " · 单页紧凑"
                        : ""}
                    </span>
                    {metric.overflowPx > 0 ? (
                      <span>+{metric.overflowPx}px</span>
                    ) : status === "ok" ? (
                      <Check className="h-3 w-3" />
                    ) : null}
                  </span>
                );
              })}

              {wrapIssues.length > 0 && (
                <Popover
                  open={wrapPopoverOpen}
                  onOpenChange={setWrapPopoverOpen}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] border border-warning-border bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning tabular-nums transition-opacity hover:opacity-85 cursor-pointer"
                      title="检测到正文末行不足半行（孤字/短尾），点击定位优化"
                    >
                      <AlertTriangle className="h-3 w-3" />
                      <span>半行告警 {wrapIssues.length}</span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="center"
                    side="top"
                    sideOffset={10}
                    className="w-80 space-y-2 p-3"
                  >
                    <div className="space-y-0.5">
                      <div className="text-[13px] font-semibold text-ink">
                        正文末行不足半行（{wrapIssues.length} 处）
                      </div>
                      <p className="text-xs leading-relaxed text-ink-muted">
                        点击条目定位到画布，建议精简 2–5 字收进上一行，或补充细节使末行超过半行。
                      </p>
                    </div>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto">
                      {wrapIssues.map((issue) => (
                        <button
                          key={issue.nodeId}
                          type="button"
                          onClick={() => {
                            setWrapPopoverOpen(false);
                            postToPreviewFrame(iframeRef.current, {
                              source: "resume-workbench-host",
                              type: "highlight-node",
                              nodeId: issue.nodeId,
                            });
                            try {
                              const iframe = iframeRef.current;
                              const scroller = scrollContainerRef.current;
                              const doc = iframe?.contentDocument;
                              if (iframe && scroller && doc) {
                                const safeId = CSS.escape(issue.nodeId);
                                const target = doc.querySelector(
                                  `[data-node-id="${safeId}"]`,
                                );
                                if (target) {
                                  const rect = target.getBoundingClientRect();
                                  const desired = Math.max(
                                    0,
                                    rect.top * effectiveZoom -
                                      scroller.clientHeight / 2 +
                                      24,
                                  );
                                  scroller.scrollTo({
                                    top: desired,
                                    behavior: "smooth",
                                  });
                                }
                              }
                            } catch {
                              // safe ignore
                            }
                          }}
                          className="flex w-full items-start justify-between gap-2 rounded-[8px] border border-warning-border/70 bg-warning-soft/55 px-2.5 py-2 text-left transition-colors hover:border-warning cursor-pointer"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="truncate text-xs font-medium text-ink">
                              「{issue.tailText}」
                            </div>
                            <div className="text-[11px] text-ink-muted tabular-nums">
                              第 {issue.lineCount} 行 · 末行约占{" "}
                              {issue.lastLinePct}%
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] font-medium text-warning">
                            定位
                          </span>
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              )}
            </div>
            <div className="h-4 w-px bg-border-control" />
          </>
        )}

        <div
          className="flex items-center gap-0.5 rounded-full bg-surface-muted/85 p-0.5"
          role="group"
          aria-label="画布缩放比例"
        >
          {ZOOM_OPTIONS.map((opt) => {
            const active = zoom === opt.value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                aria-pressed={active}
                onClick={() => onZoomChange(opt.value)}
                className={cn(
                  "whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium tabular-nums transition-colors cursor-pointer",
                  active
                    ? "bg-surface-active text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="h-4 w-px bg-border-control" />

        <button
          type="button"
          title="重新测量分页平衡度"
          aria-label="重新测量分页平衡度"
          onClick={() =>
            postToPreviewFrame(iframeRef.current, {
              source: "resume-workbench-host",
              type: "request-qa",
            })
          }
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] px-2 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-active hover:text-ink cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">刷新测算</span>
        </button>
      </div>

      <FloatingNodeToolbar
        iframeRef={iframeRef}
        zoom={effectiveZoom}
        selectedNode={selectedNode}
        content={content}
        claims={claims}
        gateIssues={gateReport?.issues ?? []}
        nodeComments={comments}
        wrapIssue={
          selectedNode
            ? (wrapIssues.find((w) => w.nodeId === selectedNode.nodeId) ?? null)
            : null
        }
        onClose={() => onSelectNode(null)}
        onSaveText={onSaveNodeText}
        onBindClaim={onBindNodeClaim}
        onAddComment={onAddComment}
        onAiPolish={onAiPolishNode}
      />
    </div>
  );
}
