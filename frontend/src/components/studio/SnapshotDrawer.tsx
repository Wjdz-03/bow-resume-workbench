import { useState } from "react";
import { Download, History, Loader2, Plus, RotateCcw } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { api } from "@/lib/api";
import type { SnapshotSummary, SnapshotTriggerType } from "@/types/api";

interface SnapshotDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshots: SnapshotSummary[];
  onCreateSnapshot: (label: string) => Promise<SnapshotSummary | null>;
  onRestoreSnapshot: (snapshotId: string) => Promise<unknown>;
}

const TRIGGER_META: Record<
  SnapshotTriggerType,
  { label: string; variant: BadgeProps["variant"] }
> = {
  manual: { label: "手动", variant: "brand" },
  auto: { label: "自动", variant: "muted" },
  export: { label: "导出", variant: "success" },
  application: { label: "投递", variant: "warning" },
};

function formatDateTime(iso: string): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 19).replace("T", " ");
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

export function SnapshotDrawer({
  open,
  onOpenChange,
  snapshots,
  onCreateSnapshot,
  onRestoreSnapshot,
}: SnapshotDrawerProps) {
  const [label, setLabel] = useState("");
  const [creating, setCreating] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    setCreating(true);
    setError(null);
    try {
      await onCreateSnapshot(label.trim() || "手动版本快照");
      setLabel("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建快照失败");
    } finally {
      setCreating(false);
    }
  };

  const handleRestore = async (snapshotId: string) => {
    setRestoringId(snapshotId);
    setError(null);
    try {
      await onRestoreSnapshot(snapshotId);
      setConfirmId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "回滚快照失败");
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="max-w-md p-0">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-brand" />
            <span>版本快照</span>
          </SheetTitle>
          <SheetDescription>
            保存关键改稿节点，随时回滚历史内容或重新下载导出产物。
          </SheetDescription>
        </SheetHeader>

        <div className="border-b border-slate-200 bg-slate-50/70 px-6 py-3">
          <div className="flex items-center gap-2">
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="输入快照备注（如：压缩至单页前）"
              className="h-8 text-xs"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void handleCreate();
                }
              }}
            />
            <Button
              size="sm"
              disabled={creating}
              onClick={() => void handleCreate()}
            >
              {creating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>保存快照</span>
            </Button>
          </div>
          {error && (
            <p className="mt-2 text-xs text-rose-600">{error}</p>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-6 py-4">
          {snapshots.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-xs text-slate-500">
              暂无历史快照。点击上方“保存快照”或在导出时会自动记录。
            </div>
          ) : (
            snapshots.map((snap) => {
              const meta = TRIGGER_META[snap.trigger_type] ?? TRIGGER_META.manual;
              const isConfirming = confirmId === snap.id;
              const isRestoring = restoringId === snap.id;
              const hasArtifact = Boolean(snap.artifact_format);

              return (
                <div
                  key={snap.id}
                  className="rounded-lg border border-slate-200 bg-white p-3 transition-colors hover:border-slate-300"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={meta.variant}
                          className="px-1.5 py-0 text-[10px]"
                        >
                          {meta.label}
                        </Badge>
                        {snap.artifact_format && (
                          <Badge
                            variant="outline"
                            className="px-1.5 py-0 text-[10px] uppercase"
                          >
                            {snap.artifact_format}
                          </Badge>
                        )}
                      </div>
                      <p className="truncate text-xs font-medium text-slate-900">
                        {snap.label || "未命名快照"}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                        <span>{formatDateTime(snap.created_at)}</span>
                        <span className="font-mono">
                          #{snap.content_hash.slice(0, 7)}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {hasArtifact && (
                        <Button asChild variant="ghost" size="icon-sm" title="下载导出产物">
                          <a href={api.getExportDownloadUrl(snap.id)}>
                            <Download className="h-3.5 w-3.5 text-slate-600" />
                          </a>
                        </Button>
                      )}
                      {isConfirming ? (
                        <div className="flex items-center gap-1">
                          <Button
                            size="xs"
                            variant="destructive"
                            disabled={isRestoring}
                            onClick={() => void handleRestore(snap.id)}
                          >
                            {isRestoring ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              "确认回滚"
                            )}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => setConfirmId(null)}
                          >
                            取消
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setConfirmId(snap.id)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>回滚</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
