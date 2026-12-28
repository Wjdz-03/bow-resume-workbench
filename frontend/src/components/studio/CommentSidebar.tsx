import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  EyeOff,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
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
  onUpdateStatus: (commentId: string, status: CommentStatus) => void | Promise<void>;
  onDelete: (commentId: string) => void | Promise<void>;
  onSyncGates: () => void | Promise<void>;
  syncing?: boolean;
}

const SEVERITY_STYLE: Record<
  CommentSeverity,
  {
    border: string;
    accent: string;
    badge: BadgeProps["variant"];
    label: string;
  }
> = {
  info: {
    border: "border-brand-border/90 hover:border-brand/60",
    accent: "bg-brand",
    badge: "brand",
    label: "意见",
  },
  warning: {
    border: "border-amber-200 hover:border-amber-400",
    accent: "bg-amber-500",
    badge: "warning",
    label: "告警",
  },
  blocker: {
    border: "border-rose-200 hover:border-rose-400",
    accent: "bg-rose-600",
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
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <MessageSquare className="h-3.5 w-3.5 text-brand" />
          <h2 className="text-xs font-semibold text-slate-900">批注与门禁</h2>
          <Badge variant="secondary" className="px-1.5 py-0 text-[10px] tabular-nums">
            {counts.open}
          </Badge>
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

      <div className="shrink-0 border-b border-slate-200 bg-slate-50/60 px-2.5 py-2">
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as CommentFilterTab)}
        >
          <TabsList className="grid h-8 w-full grid-cols-4 gap-0.5">
            <TabsTrigger value="open" className="px-1 text-[11px]">
              全部未解决
            </TabsTrigger>
            <TabsTrigger value="user" className="px-1 text-[11px]">
              人工意见
            </TabsTrigger>
            <TabsTrigger value="gate" className="px-1 text-[11px]">
              门禁拦截
            </TabsTrigger>
            <TabsTrigger value="resolved" className="px-1 text-[11px]">
              已解决
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700"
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
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center">
            <CheckCircle2 className="mb-2 h-5 w-5 text-emerald-500" />
            <p className="text-xs font-medium text-slate-700">当前筛选下暂无记录</p>
            <p className="mt-1 text-[11px] text-slate-500">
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
                  "group relative overflow-hidden rounded-lg border bg-white p-2.5 pl-3.5 text-left transition-all cursor-pointer",
                  isClosed
                    ? "border-slate-200 bg-slate-50/60 opacity-80"
                    : sev.border,
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-y-0 left-0 w-1",
                    isClosed ? "bg-slate-300" : sev.accent,
                  )}
                />

                <div className="mb-1.5 flex items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <Badge
                      variant={isClosed ? "muted" : sev.badge}
                      className="px-1.5 py-0 text-[10px]"
                    >
                      {comment.severity === "blocker" ? (
                        <Ban className="h-2.5 w-2.5" />
                      ) : comment.severity === "warning" ? (
                        <AlertTriangle className="h-2.5 w-2.5" />
                      ) : isGate ? (
                        <ShieldAlert className="h-2.5 w-2.5" />
                      ) : null}
                      <span>{isGate && comment.severity !== "blocker" ? "门禁" : sev.label}</span>
                    </Badge>
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px] text-slate-500">
                      {isGate ? "门禁" : comment.author_type === "ai_match" ? "匹配" : "人工"}
                    </Badge>
                    {comment.status === "dismissed" && (
                      <Badge variant="muted" className="px-1.5 py-0 text-[10px]">
                        已忽略
                      </Badge>
                    )}
                    {comment.claim_id && (
                      <span className="font-mono text-[10px] text-slate-400">
                        {comment.claim_id}
                      </span>
                    )}
                  </div>
                </div>

                {comment.quote_text && (
                  <p className="mb-1 line-clamp-2 rounded bg-slate-100/80 px-1.5 py-1 text-[11px] text-slate-600">
                    “{comment.quote_text}”
                  </p>
                )}

                <p className="text-xs leading-relaxed text-slate-900">
                  {comment.body}
                </p>

                {comment.suggested_text && (
                  <p className="mt-1.5 rounded border border-emerald-200/70 bg-emerald-50/70 px-1.5 py-1 text-[11px] text-emerald-800">
                    建议：{comment.suggested_text}
                  </p>
                )}

                <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5">
                  <span
                    className="truncate font-mono text-[10px] text-slate-400"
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
                          onClick={() => void handleUpdateStatus(comment.id, "resolved")}
                          className="rounded p-1 text-slate-400 transition-colors hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="忽略"
                          aria-label="忽略"
                          onClick={() => void handleUpdateStatus(comment.id, "dismissed")}
                          className="rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                        >
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        title="重新打开"
                        aria-label="重新打开"
                        onClick={() => void handleUpdateStatus(comment.id, "open")}
                        className="rounded p-1 text-slate-400 transition-colors hover:bg-brand-soft hover:text-brand cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="删除"
                      aria-label="删除"
                      onClick={() => void handleDelete(comment.id)}
                      className="rounded p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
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
