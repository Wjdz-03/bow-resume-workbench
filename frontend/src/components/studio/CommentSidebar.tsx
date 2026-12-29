import { useMemo, useState } from "react";
import {
  CheckCircle2,
  EyeOff,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type {
  CommentSeverity,
  CommentStatus,
  ResumeCommentRecord,
} from "@/types/api";

export type CommentFilterTab = "open" | "user" | "gate" | "resolved";

interface CommentSidebarProps {
  comments: ResumeCommentRecord[];
  activeTab?: CommentFilterTab;
  onTabChange?: (tab: CommentFilterTab) => void;
  onHighlightNode: (nodeId: string) => void;
  onUpdateStatus: (
    commentId: string,
    status: CommentStatus,
  ) => void | Promise<void>;
  onDelete: (commentId: string) => void | Promise<void>;
  onSyncGates: () => void | Promise<void>;
  syncing?: boolean;
}

const SEVERITY_STYLE: Record<
  CommentSeverity,
  {
    accent: string;
    badge: BadgeProps["variant"];
    label: string;
  }
> = {
  info: {
    accent: "bg-brand",
    badge: "brand",
    label: "意见",
  },
  warning: {
    accent: "bg-[#d98a1c]",
    badge: "warning",
    label: "告警",
  },
  blocker: {
    accent: "bg-negative",
    badge: "danger",
    label: "门禁阻断",
  },
};

export function CommentSidebar({
  comments,
  activeTab: controlledTab,
  onTabChange,
  onHighlightNode,
  onUpdateStatus,
  onDelete,
  onSyncGates,
  syncing = false,
}: CommentSidebarProps) {
  const [internalTab, setInternalTab] = useState<CommentFilterTab>("open");
  const [actionError, setActionError] = useState<string | null>(null);
  const tab = controlledTab ?? internalTab;

  const setTab = (next: CommentFilterTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const handleUpdateStatus = async (commentId: string, status: CommentStatus) => {
    setActionError(null);
    try {
      await onUpdateStatus(commentId, status);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "更新批注状态失败");
    }
  };

  const handleDelete = async (commentId: string) => {
    setActionError(null);
    try {
      await onDelete(commentId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "删除批注失败");
    }
  };

  const counts = useMemo(() => {
    let open = 0;
    let user = 0;
    let gate = 0;
    let resolved = 0;
    for (const c of comments) {
      if (c.status === "open") {
        open += 1;
        if (c.author_type === "user") user += 1;
        if (c.author_type === "gate") gate += 1;
      } else {
        resolved += 1;
      }
    }
    return { open, user, gate, resolved };
  }, [comments]);

  const filtered = useMemo(() => {
    return comments.filter((c) => {
      if (tab === "open") return c.status === "open";
      if (tab === "user") return c.status === "open" && c.author_type === "user";
      if (tab === "gate") return c.status === "open" && c.author_type === "gate";
      return c.status === "resolved" || c.status === "dismissed";
    });
  }, [comments, tab]);

  return (
    <aside className="flex h-full flex-col bg-white">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2 pt-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-sm font-semibold text-ink">批注与门禁</h2>
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-muted px-1.5 text-xs font-medium text-ink-secondary tabular-nums">
            {counts.open}
          </span>
        </div>
        <Button
          variant="outline"
          size="xs"
          disabled={syncing}
          onClick={() => void onSyncGates()}
          title="重新校验门禁并同步为批注"
        >
          <RefreshCw className={cn("h-3 w-3", syncing && "animate-spin")} />
          <span>同步门禁意见</span>
        </Button>
      </div>

      {/* Clean framed-sheet underline tabs */}
      <div className="shrink-0 overflow-x-auto px-4">
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as CommentFilterTab)}
        >
          <TabsList className="w-full justify-between gap-2">
            <TabsTrigger value="open" className="px-0.5 py-2 text-xs">
              全部未解决
            </TabsTrigger>
            <TabsTrigger value="user" className="px-0.5 py-2 text-xs">
              人工意见
            </TabsTrigger>
            <TabsTrigger value="gate" className="px-0.5 py-2 text-xs">
              门禁拦截
            </TabsTrigger>
            <TabsTrigger value="resolved" className="px-0.5 py-2 text-xs">
              已解决
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Review cards list (16px padding keeps all text safely inside margins) */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-[6px] border border-negative-border bg-negative-soft px-3 py-2 text-xs text-negative"
          >
            <span>{actionError}</span>
            <button
              type="button"
              aria-label="关闭批注错误提示"
              onClick={() => setActionError(null)}
              className="shrink-0 font-medium hover:underline cursor-pointer"
            >
              关闭
            </button>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[8px] border border-dashed border-border-control bg-surface-raised px-4 py-10 text-center">
            <CheckCircle2 className="mb-2 h-5 w-5 text-positive" />
            <p className="text-[13px] font-medium text-ink">当前筛选下暂无记录</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              点击画布中的任意段落可添加批注，或点击上方同步门禁意见。
            </p>
          </div>
        ) : (
          filtered.map((comment) => {
            const sev = SEVERITY_STYLE[comment.severity] ?? SEVERITY_STYLE.info;
            const isGate = comment.author_type === "gate";
            const isClosed = comment.status !== "open";

            return (
              <article
                key={comment.id}
                role="button"
                tabIndex={0}
                onClick={() => onHighlightNode(comment.node_id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onHighlightNode(comment.node_id);
                  }
                }}
                className={cn(
                  "group relative overflow-hidden rounded-[8px] border border-border-hairline bg-white p-3.5 pl-4 text-left transition-colors hover:border-border-control cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/25",
                  isClosed && "bg-surface-raised opacity-80",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-y-0 left-0 w-[3px]",
                    isClosed ? "bg-border-strong" : sev.accent,
                  )}
                />

                <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={isClosed ? "muted" : sev.badge}>
                      {isGate && comment.severity !== "blocker"
                        ? "门禁"
                        : sev.label}
                    </Badge>
                    <span className="text-xs text-ink-muted">
                      {isGate
                        ? "门禁"
                        : comment.author_type === "ai_match"
                          ? "匹配"
                          : "人工"}
                    </span>
                    {comment.status === "dismissed" && (
                      <Badge variant="muted">已忽略</Badge>
                    )}
                  </div>
                  {comment.claim_id && (
                    <span className="font-mono text-xs text-ink-muted">
                      {comment.claim_id}
                    </span>
                  )}
                </div>

                {comment.quote_text && (
                  <p className="mb-2 line-clamp-2 rounded-[5px] bg-surface-raised px-2 py-1.5 text-xs leading-relaxed text-ink-muted">
                    “{comment.quote_text}”
                  </p>
                )}

                <p className="text-[13px] leading-relaxed text-ink">
                  {comment.body}
                </p>

                {comment.suggested_text && (
                  <p className="mt-2 rounded-[5px] border border-positive-border bg-positive-soft px-2.5 py-1.5 text-xs leading-relaxed text-positive">
                    建议：{comment.suggested_text}
                  </p>
                )}

                <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-rule pt-2">
                  <span
                    className="min-w-0 truncate font-mono text-[11px] text-ink-faint"
                    title={comment.node_id}
                  >
                    {comment.node_id}
                  </span>
                  <div
                    className="flex shrink-0 items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {comment.status === "open" ? (
                      <>
                        <button
                          type="button"
                          title="标记已解决"
                          aria-label="标记已解决"
                          onClick={() =>
                            void handleUpdateStatus(comment.id, "resolved")
                          }
                          className="rounded-[5px] p-1 text-ink-muted transition-colors hover:bg-positive-soft hover:text-positive cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="忽略"
                          aria-label="忽略"
                          onClick={() =>
                            void handleUpdateStatus(comment.id, "dismissed")
                          }
                          className="rounded-[5px] p-1 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        title="重新打开"
                        aria-label="重新打开"
                        onClick={() =>
                          void handleUpdateStatus(comment.id, "open")
                        }
                        className="rounded-[5px] p-1 text-ink-muted transition-colors hover:bg-brand-soft hover:text-brand cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="删除"
                      aria-label="删除"
                      onClick={() => void handleDelete(comment.id)}
                      className="rounded-[5px] p-1 text-ink-muted transition-colors hover:bg-negative-soft hover:text-negative cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </aside>
  );
}
