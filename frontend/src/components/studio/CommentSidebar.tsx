import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Sparkles,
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
  onAiPolish?: (comment: ResumeCommentRecord) => void;
  onSyncGates: () => void | Promise<void>;
  syncing?: boolean;
}

const SEVERITY_STYLE: Record<
  CommentSeverity,
  {
    card: string;
    idColor: string;
    badge: BadgeProps["variant"];
    label: string;
  }
> = {
  info: {
    card: "border-info-border/75 bg-info-soft/60 hover:border-info",
    idColor: "text-info",
    badge: "info",
    label: "人工意见",
  },
  warning: {
    card: "border-warning-border/75 bg-warning-soft/60 hover:border-warning",
    idColor: "text-warning",
    badge: "warning",
    label: "告警意见",
  },
  blocker: {
    card: "border-negative-border/80 bg-negative-soft/65 hover:border-negative",
    idColor: "text-negative",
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
  onAiPolish,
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
    <aside className="bow-grouped-card flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3.5 pb-2.5 pt-3.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <MessageSquare className="h-4 w-4 shrink-0 text-warning" />
          <h2 className="whitespace-nowrap text-[14px] font-semibold text-ink">
            批注与门禁
          </h2>
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-warning-border bg-warning-soft px-1.5 text-xs font-semibold text-warning tabular-nums">
            {counts.open}
          </span>
        </div>
        <Button
          variant="outline"
          size="xs"
          disabled={syncing}
          onClick={() => void onSyncGates()}
          title="重新校验门禁并同步为批注"
          aria-label="同步门禁意见"
        >
          <RefreshCw className={cn("h-3 w-3", syncing && "animate-spin")} />
          <span>同步门禁意见</span>
        </Button>
      </div>

      {/* Filter Tabs (amber underline active state matching ui/1.jpeg) */}
      <div className="shrink-0 overflow-x-auto px-4">
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as CommentFilterTab)}
        >
          <TabsList className="w-full justify-between gap-1.5">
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

      {/* Review cards list matching ui/1.jpeg */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-[8px] border border-negative-border bg-negative-soft px-3 py-2 text-xs text-negative"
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
          <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-border-control bg-surface-muted/70 px-4 py-10 text-center">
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
                  "group relative overflow-hidden rounded-[12px] border p-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                  isClosed
                    ? "border-border-hairline bg-surface-muted/80 opacity-80"
                    : sev.card,
                )}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "truncate font-mono text-xs font-semibold",
                      isClosed ? "text-ink-muted" : sev.idColor,
                    )}
                  >
                    {comment.claim_id ?? comment.id}
                  </span>
                  <Badge variant={isClosed ? "muted" : sev.badge}>
                    {comment.severity === "blocker" ? (
                      <Ban className="h-3 w-3" />
                    ) : comment.severity === "warning" ? (
                      <AlertTriangle className="h-3 w-3" />
                    ) : null}
                    <span>
                      {comment.status === "dismissed"
                        ? "已忽略"
                        : comment.status === "resolved"
                          ? "已解决"
                          : comment.author_type === "ai_match"
                            ? "JD 匹配"
                            : isGate && comment.severity !== "blocker"
                              ? "门禁意见"
                              : sev.label}
                    </span>
                  </Badge>
                </div>

                {comment.quote_text && (
                  <p className="mb-2 line-clamp-2 rounded-[6px] bg-surface-muted/75 px-2.5 py-1.5 text-xs leading-relaxed text-ink-secondary">
                    “{comment.quote_text}”
                  </p>
                )}

                <p className="text-[13px] font-medium leading-relaxed text-ink">
                  {comment.body}
                </p>

                {comment.suggested_text && (
                  <p className="mt-2 rounded-[6px] border border-positive-border/60 bg-positive-soft px-2.5 py-1.5 text-xs leading-relaxed text-positive">
                    建议：{comment.suggested_text}
                  </p>
                )}

                <div
                  className="mt-2 truncate font-mono text-[11px] text-ink-muted"
                  title={comment.node_id}
                >
                  Node: {comment.node_id}
                </div>

                <div
                  className="mt-3 flex items-center justify-between gap-1.5 border-t border-border-hairline/70 pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {comment.status === "open" ? (
                      <>
                        {onAiPolish && (
                          <button
                            type="button"
                            title="AI 按此意见改写"
                            aria-label="AI 按此意见改写"
                            onClick={() => onAiPolish(comment)}
                            className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[8px] border border-brand-border bg-brand-soft px-2.5 text-[11px] font-medium text-accent-text transition-colors hover:bg-brand-soft/80 cursor-pointer"
                          >
                            <Sparkles className="h-3 w-3 shrink-0" />
                            <span>AI 改写</span>
                          </button>
                        )}
                        <button
                          type="button"
                          title="标记已解决"
                          aria-label="标记已解决"
                          onClick={() =>
                            void handleUpdateStatus(comment.id, "resolved")
                          }
                          className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[8px] border border-positive-border bg-positive-soft px-2.5 text-[11px] font-medium text-positive transition-colors hover:brightness-95 cursor-pointer"
                        >
                          <Check className="h-3 w-3 shrink-0" />
                          <span>已解决</span>
                        </button>
                        <button
                          type="button"
                          title="忽略"
                          aria-label="忽略"
                          onClick={() =>
                            void handleUpdateStatus(comment.id, "dismissed")
                          }
                          className="inline-flex h-7 items-center whitespace-nowrap rounded-[6px] border border-border-control bg-surface-raised px-2 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface-active hover:text-ink cursor-pointer"
                        >
                          忽略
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
                        className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[8px] border border-brand-border bg-brand-soft px-2.5 text-xs font-medium text-accent-text transition-colors hover:bg-brand-soft/80 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>重新打开</span>
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    title="删除"
                    aria-label="删除"
                    onClick={() => void handleDelete(comment.id)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-negative-border/60 bg-negative-soft text-negative transition-colors hover:bg-negative-soft hover:brightness-95 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>
    </aside>
  );
}
