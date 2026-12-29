import { useCallback, useEffect, useRef, useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { FloatingNodeToolbar } from "@/components/studio/FloatingNodeToolbar";
import {
  evaluateQaPageStatus,
  parsePreviewMessage,
  postToPreviewFrame,
  type QaPageMetric,
  type SelectedNodeInfo,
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
} from "@/types/api";

interface CanvasPreviewProps {
  previewHtml: string;
  content: CanonicalResumeContent;
  claims: ClaimRecord[];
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
  loading = false,
}: CanvasPreviewProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [frameHeight, setFrameHeight] = useState<number>(MIN_FRAME_HEIGHT);
  const [containerWidth, setContainerWidth] = useState<number>(760);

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
          Math.min(1.0, Math.max(0.45, (containerWidth - 56) / BASE_FRAME_WIDTH)) *
            1000,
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
    <div className="relative flex h-full flex-col bg-desk">
      {/* Scrollable archival drafting desk holding the physical A4 sheet */}
      <div
        ref={scrollContainerRef}
        className="relative min-h-0 flex-1 overflow-auto px-6 pb-20 pt-6"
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
              className="elevation-paper block rounded-[2px] border border-border-hairline bg-white"
            />
          ) : (
            <div className="flex h-[560px] items-center justify-center rounded-[10px] border border-dashed border-border-control bg-white/80 text-[13px] text-ink-muted">
              {loading ? "正在渲染 A4 预览..." : "暂无预览内容"}
            </div>
          )}
        </div>
      </div>

      {/* Bottom-right floating utility pill: A4 page balance QA + zoom controls */}
      <div
        className="elevation-float absolute bottom-4 right-4 z-30 flex items-center gap-2 rounded-[10px] border border-border-hairline bg-white px-2.5 py-1.5"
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
                      "inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-xs font-medium tabular-nums",
                      status === "ok" && "bg-positive-soft text-positive",
                      status === "warning" && "bg-warning-soft text-warning",
                      status === "error" && "bg-negative-soft text-negative",
                    )}
                    title={
                      metric.overflowPx > 0
                        ? `第 ${metric.page} 页超出 Printable 区域 ${metric.overflowPx}px`
                        : `第 ${metric.page} 页填充度 ${metric.fill}%`
                    }
                  >
                    <span>
                      P{metric.page} {metric.fill}%
                    </span>
                    {metric.overflowPx > 0 ? (
                      <span>+{metric.overflowPx}px</span>
                    ) : status === "ok" ? (
                      <Check className="h-3 w-3" />
                    ) : null}
                  </span>
                );
              })}
            </div>
            <div className="h-4 w-px bg-border-hairline" />
          </>
        )}

        <div className="flex items-center gap-0.5" role="group" aria-label="画布缩放比例">
          {ZOOM_OPTIONS.map((opt) => {
            const active = zoom === opt.value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                aria-pressed={active}
                onClick={() => onZoomChange(opt.value)}
                className={cn(
                  "rounded-[5px] px-2 py-1 text-xs font-medium tabular-nums transition-colors cursor-pointer",
                  active
                    ? "bg-surface-active text-ink"
                    : "text-ink-muted hover:bg-surface-raised hover:text-ink",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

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
          className="flex h-6 w-6 items-center justify-center rounded-[5px] text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      <FloatingNodeToolbar
        iframeRef={iframeRef}
        zoom={effectiveZoom}
        selectedNode={selectedNode}
        content={content}
        claims={claims}
        onClose={() => onSelectNode(null)}
        onSaveText={onSaveNodeText}
        onBindClaim={onBindNodeClaim}
        onAddComment={onAddComment}
      />
    </div>
  );
}
