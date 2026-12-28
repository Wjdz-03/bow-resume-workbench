import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, ZoomIn } from "lucide-react";
import { FloatingNodeToolbar } from "@/components/studio/FloatingNodeToolbar";
import { Button } from "@/components/ui/button";
import {
  parsePreviewMessage,
  postToPreviewFrame,
  type QaPageMetric,
  type SelectedNodeInfo,
} from "@/lib/previewProtocol";
import type { StudioHighlightRequest } from "@/stores/useStudioStore";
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
  zoom: 0.75 | 0.9 | 1.0;
  onZoomChange: (zoom: 0.75 | 0.9 | 1.0) => void;
  selectedNode: SelectedNodeInfo | null;
  onSelectNode: (node: SelectedNodeInfo | null) => void;
  onQaMetrics: (pages: QaPageMetric[]) => void;
  highlightRequest: StudioHighlightRequest | null;
  onSaveNodeText: (label: string | undefined, text: string) => void;
  onBindNodeClaim: (claimId: string | null) => void;
  onAddComment: (req: CommentCreateRequest) => Promise<unknown>;
  loading?: boolean;
}

const ZOOM_OPTIONS: Array<0.75 | 0.9 | 1.0> = [0.75, 0.9, 1.0];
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
          const scaledTop = targetRect.top * zoom;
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
  }, [highlightRequest, zoom]);

  const scaledWidth = Math.round(BASE_FRAME_WIDTH * zoom);
  const scaledHeight = Math.round(frameHeight * zoom);

  return (
    <div className="relative flex h-full flex-col bg-[#eef2f6]">
      {/* Subtle canvas controls bar */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-200/80 bg-[#e8edf3]/80 px-3">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
          <span>点击画布中任意文本即可行内编辑、添加批注或核验 Claim 证据</span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex items-center rounded-md border border-slate-200 bg-white/90 p-0.5 shadow-2xs">
            <ZoomIn className="ml-1.5 mr-1 h-3 w-3 text-slate-400" />
            {ZOOM_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onZoomChange(opt)}
                className={cn(
                  "rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors cursor-pointer",
                  zoom === opt
                    ? "bg-brand text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                )}
              >
                {Math.round(opt * 100)}%
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="icon-sm"
            className="h-7 w-7 bg-white/90"
            title="重新测量分页平衡度"
            onClick={() =>
              postToPreviewFrame(iframeRef.current, {
                source: "resume-workbench-host",
                type: "request-qa",
              })
            }
          >
            <RefreshCw className="h-3 w-3 text-slate-600" />
          </Button>
        </div>
      </div>

      {/* Scrollable neutral paper canvas */}
      <div
        ref={scrollContainerRef}
        className="relative min-h-0 flex-1 overflow-auto px-6 py-6"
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
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
              }}
              className="block rounded-sm border border-slate-200/70 bg-transparent shadow-sm"
            />
          ) : (
            <div className="flex h-[560px] items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white/70 text-xs text-slate-500">
              {loading ? "正在渲染 A4 预览..." : "暂无预览内容"}
            </div>
          )}
        </div>
      </div>

      <FloatingNodeToolbar
        iframeRef={iframeRef}
        zoom={zoom}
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
