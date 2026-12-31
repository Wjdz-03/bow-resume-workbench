import { useEffect, useMemo, useRef, useState } from "react";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  useFloating,
} from "@floating-ui/react";
import {
  AlertTriangle,
  Ban,
  Bold,
  Code2,
  Link2,
  MessageSquarePlus,
  Pencil,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
  getNodeText,
  type SelectedNodeInfo,
  type WrapIssue,
} from "@/lib/previewProtocol";
import { cn } from "@/lib/utils";
import type {
  CanonicalResumeContent,
  ClaimRecord,
  CommentCreateRequest,
  CommentSeverity,
  GateIssue,
  ResumeCommentRecord,
  VerificationStatus,
} from "@/types/api";

interface FloatingNodeToolbarProps {
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  zoom: number;
  selectedNode: SelectedNodeInfo | null;
  content: CanonicalResumeContent;
  claims: ClaimRecord[];
  gateIssues?: GateIssue[];
  nodeComments?: ResumeCommentRecord[];
  wrapIssue?: WrapIssue | null;
  onClose: () => void;
  onSaveText: (label: string | undefined, text: string) => void;
  onBindClaim: (claimId: string | null) => void;
  onAddComment: (req: CommentCreateRequest) => Promise<unknown>;
  onAiPolish?: (node: SelectedNodeInfo) => void;
}

const CLAIM_STATUS_VARIANT: Record<VerificationStatus, BadgeProps["variant"]> = {
  已确认: "success",
  待确认: "warning",
  已过期: "muted",
  不采用: "danger",
};

function wrapSelection(
  textarea: HTMLTextAreaElement | null,
  current: string,
  prefix: string,
  suffix: string,
  placeholder: string,
): { next: string; start: number; end: number } {
  const start = textarea?.selectionStart ?? current.length;
  const end = textarea?.selectionEnd ?? current.length;
  const selected = current.slice(start, end) || placeholder;
  const wrapped = `${prefix}${selected}${suffix}`;
  const next = current.slice(0, start) + wrapped + current.slice(end);
  return {
    next,
    start: start + prefix.length,
    end: start + prefix.length + selected.length,
  };
}

export function FloatingNodeToolbar({
  iframeRef,
  zoom,
  selectedNode,
  content,
  claims,
  gateIssues = [],
  nodeComments = [],
  wrapIssue = null,
  onClose,
  onSaveText,
  onBindClaim,
  onAddComment,
  onAiPolish,
}: FloatingNodeToolbarProps) {
  const [activePopover, setActivePopover] = useState<
    "edit" | "comment" | "claim" | null
  >(null);
  const [editLabel, setEditLabel] = useState("");
  const [editText, setEditText] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [commentSeverity, setCommentSeverity] = useState<CommentSeverity>("info");
  const [commentSuggested, setCommentSuggested] = useState("");
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [claimQuery, setClaimQuery] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const nodeInfo = useMemo(() => {
    if (!selectedNode) return null;
    return getNodeText(content, selectedNode.nodeId);
  }, [content, selectedNode]);

  const selectedClaimId = nodeInfo?.claimId ?? selectedNode?.claimId ?? null;

  const boundClaim = useMemo(() => {
    if (!selectedClaimId) return null;
    return claims.find((c) => c.id === selectedClaimId) ?? null;
  }, [claims, selectedClaimId]);

  const isDanglingClaim = selectedClaimId !== null && boundClaim === null;

  const attachedWarnings = useMemo(() => {
    if (!selectedNode) return [];
    const items: Array<{
      key: string;
      severity: "blocker" | "warning" | "info";
      label: string;
      message: string;
    }> = [];
    const seenMessages = new Set<string>();

    for (const issue of gateIssues) {
      if (issue.node_id !== selectedNode.nodeId) continue;
      const msg = issue.message.trim();
      seenMessages.add(msg);
      items.push({
        key: `gate-${issue.code}-${issue.claim_id ?? ""}-${items.length}`,
        severity: issue.severity === "blocker" ? "blocker" : "warning",
        label: issue.severity === "blocker" ? "门禁阻断" : "门禁告警",
        message: msg,
      });
    }

    for (const comment of nodeComments) {
      if (comment.status !== "open" || comment.node_id !== selectedNode.nodeId) {
        continue;
      }
      const msg = comment.body.trim();
      if (comment.author_type === "gate" && seenMessages.has(msg)) continue;
      items.push({
        key: `cmt-${comment.id}`,
        severity: comment.severity,
        label:
          comment.author_type === "gate"
            ? comment.severity === "blocker"
              ? "门禁阻断"
              : "门禁告警"
            : comment.severity === "blocker"
              ? "阻断意见"
              : comment.severity === "warning"
                ? "告警意见"
                : "人工意见",
        message: msg,
      });
    }

    if (wrapIssue && wrapIssue.nodeId === selectedNode.nodeId) {
      items.push({
        key: `wrap-${wrapIssue.nodeId}`,
        severity: "warning",
        label: "半行告警",
        message: `第 ${wrapIssue.lineCount} 行末行约占 ${wrapIssue.lastLinePct}%（「${wrapIssue.tailText}」），建议精简或补充超过半行。`,
      });
    }

    return items;
  }, [selectedNode, gateIssues, nodeComments, wrapIssue]);

  const filteredClaims = useMemo(() => {
    const q = claimQuery.trim().toLowerCase();
    if (!q) return claims;
    return claims.filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        c.source_fact.toLowerCase().includes(q) ||
        c.candidate_wording.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q),
    );
  }, [claims, claimQuery]);

  useEffect(() => {
    if (!selectedNode) {
      setActivePopover(null);
      return;
    }
    setActivePopover(null);
    setEditLabel(nodeInfo?.label ?? "");
    setEditText(nodeInfo?.text ?? selectedNode.text);
    setCommentBody("");
    setCommentSeverity("info");
    setCommentSuggested("");
    setCommentError(null);
    setClaimQuery("");
  }, [selectedNode?.nodeId]);

  const openEditPopover = (open: boolean) => {
    if (open && selectedNode) {
      setEditLabel(nodeInfo?.label ?? "");
      setEditText(nodeInfo?.text ?? selectedNode.text);
      setActivePopover("edit");
    } else if (activePopover === "edit") {
      setActivePopover(null);
    }
  };

  const { refs, floatingStyles, update } = useFloating({
    placement: "top",
    middleware: [offset(10), flip({ padding: 12 }), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate,
  });

  useEffect(() => {
    if (!selectedNode) return;
    const iframe = iframeRef.current;
    const virtualEl = {
      contextElement: iframe ?? undefined,
      getBoundingClientRect: () => {
        const el = iframeRef.current;
        if (!el) {
          return new DOMRect(0, 0, 0, 0);
        }
        const iframeRect = el.getBoundingClientRect();
        const scaleX = el.offsetWidth > 0 ? iframeRect.width / el.offsetWidth : 1;
        const scaleY =
          el.offsetHeight > 0 ? iframeRect.height / el.offsetHeight : 1;
        const r = selectedNode.rect;
        const left = iframeRect.left + r.left * scaleX;
        const top = iframeRect.top + r.top * scaleY;
        const width = Math.max(24, r.width * scaleX);
        const height = Math.max(16, r.height * scaleY);
        return new DOMRect(left, top, width, height);
      },
    };
    refs.setReference(virtualEl);
    update();
  }, [iframeRef, selectedNode, zoom, refs, update]);

  if (!selectedNode) return null;

  const applyFormat = (prefix: string, suffix: string, placeholder: string) => {
    const el = textareaRef.current;
    const { next, start, end } = wrapSelection(
      el,
      editText,
      prefix,
      suffix,
      placeholder,
    );
    setEditText(next);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(start, end);
      }
    });
  };

  const handleSaveEdit = () => {
    onSaveText(nodeInfo?.hasLabel ? editLabel : undefined, editText);
    setActivePopover(null);
  };

  const handleSubmitComment = async () => {
    if (!commentBody.trim()) return;
    setCommentSubmitting(true);
    setCommentError(null);
    try {
      await onAddComment({
        node_id: selectedNode.nodeId,
        claim_id: nodeInfo?.claimId ?? selectedNode.claimId ?? null,
        quote_text: selectedNode.text.slice(0, 120),
        author_type: "user",
        severity: commentSeverity,
        body: commentBody.trim(),
        suggested_text: commentSuggested.trim() || null,
      });
      setCommentBody("");
      setCommentSuggested("");
      setActivePopover(null);
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : "提交意见失败，请重试");
    } finally {
      setCommentSubmitting(false);
    }
  };

  return (
    <div
      ref={refs.setFloating}
      style={floatingStyles}
      className="bow-glass bow-glass-float elevation-float z-40 flex max-w-[min(560px,calc(100vw-32px))] flex-col rounded-[12px] border text-ink"
      role="toolbar"
      aria-label="节点浮动工具栏"
    >
      <div className="flex items-center gap-1 p-1">
      {/* 1. Inline Edit */}
      <Popover open={activePopover === "edit"} onOpenChange={openEditPopover}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" className="gap-1.5 text-ink">
            <Pencil className="h-3.5 w-3.5 text-brand" />
            <span>行内编辑</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-96 space-y-3 p-4" align="start">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-ink">行内编辑</span>
            <span className="truncate font-mono text-xs text-ink-muted">
              {selectedNode.nodeId}
            </span>
          </div>

          {!nodeInfo?.editable ? (
            <p className="rounded-[8px] border border-border-hairline bg-surface-muted px-3 py-2.5 text-xs leading-relaxed text-ink-muted">
              此节点为标题组合行，请在左侧「经历与项目」中编辑机构、岗位与时间。你仍可直接添加批注。
            </p>
          ) : (
            <>
              {nodeInfo.hasLabel && (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-ink-secondary">
                    加粗前缀标签（可选）
                  </label>
                  <Input
                    value={editLabel}
                    onChange={(e) => setEditLabel(e.target.value)}
                    className="h-8 text-[13px]"
                    placeholder="如：核心架构："
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-ink-secondary">
                    正文内容
                  </label>
                  <div className="flex items-center gap-0.5 rounded-[6px] border border-border-hairline bg-surface-muted p-0.5">
                    <button
                      type="button"
                      title="加粗 (**文本**)"
                      onClick={() => applyFormat("**", "**", "重点文案")}
                      className="rounded p-1 text-ink-muted transition-colors hover:bg-surface-active hover:text-brand cursor-pointer"
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="行内代码 (`代码`)"
                      onClick={() => applyFormat("`", "`", "code")}
                      className="rounded p-1 text-ink-muted transition-colors hover:bg-surface-active hover:text-brand cursor-pointer"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="插入链接 ([文字](https://))"
                      onClick={() => applyFormat("[", "](https://)", "链接说明")}
                      className="rounded p-1 text-ink-muted transition-colors hover:bg-surface-active hover:text-brand cursor-pointer"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <Textarea
                  ref={textareaRef}
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="min-h-[96px] text-[13px] leading-relaxed"
                />
              </div>

              <div className="flex justify-end gap-1.5">
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setActivePopover(null)}
                >
                  取消
                </Button>
                <Button size="xs" onClick={handleSaveEdit}>
                  应用并保存
                </Button>
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>

      <div className="h-4 w-px bg-border-control" />

      {/* 2. Add Comment */}
      <Popover
        open={activePopover === "comment"}
        onOpenChange={(open) => setActivePopover(open ? "comment" : null)}
      >
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" className="gap-1.5 text-ink">
            <MessageSquarePlus className="h-3.5 w-3.5 text-warning" />
            <span>添加意见</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 space-y-3 p-4" align="start">
          <div className="text-[13px] font-semibold text-ink">添加审阅意见</div>
          <div className="flex items-center gap-1.5">
            {(
              [
                {
                  value: "info",
                  label: "意见",
                  cls: "border-info-border bg-info-soft text-info",
                },
                {
                  value: "warning",
                  label: "告警",
                  cls: "border-warning-border bg-warning-soft text-warning",
                },
                {
                  value: "blocker",
                  label: "阻断",
                  cls: "border-negative-border bg-negative-soft text-negative",
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setCommentSeverity(opt.value)}
                className={cn(
                  "rounded-[6px] border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                  commentSeverity === opt.value
                    ? opt.cls
                    : "border-border-control bg-surface-muted text-ink-secondary hover:bg-surface-raised",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <Textarea
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            placeholder="例如：补充具体的并发量边界或验证方式..."
            className="min-h-[80px] text-[13px]"
          />
          <Input
            value={commentSuggested}
            onChange={(e) => setCommentSuggested(e.target.value)}
            placeholder="可选：建议替换文案"
            className="h-8 text-[13px]"
          />
          {commentError && (
            <p className="rounded-[6px] border border-negative-border bg-negative-soft px-2.5 py-1.5 text-xs text-negative">
              {commentError}
            </p>
          )}
          <div className="flex justify-end gap-1.5">
            <Button
              variant="outline"
              size="xs"
              onClick={() => setActivePopover(null)}
            >
              取消
            </Button>
            <Button
              size="xs"
              disabled={!commentBody.trim() || commentSubmitting}
              onClick={() => void handleSubmitComment()}
            >
              提交意见
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <div className="h-4 w-px bg-border-control" />

      {/* 2.5 AI Polish */}
      {onAiPolish && nodeInfo?.editable && (
        <>
          <Button
            variant="ghost"
            size="xs"
            className="gap-1.5 text-ink hover:bg-brand-soft hover:text-accent-text"
            onClick={() => {
              setActivePopover(null);
              onAiPolish(selectedNode);
            }}
          >
            <Sparkles className="h-3.5 w-3.5 text-info" />
            <span>AI 润色</span>
          </Button>
          <div className="h-4 w-px bg-border-control" />
        </>
      )}

      {/* 3. Claim Evidence */}
      <Popover
        open={activePopover === "claim"}
        onOpenChange={(open) => setActivePopover(open ? "claim" : null)}
      >
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" className="gap-1.5 text-ink">
            <ShieldCheck
              className={cn(
                "h-3.5 w-3.5",
                isDanglingClaim
                  ? "text-negative"
                  : boundClaim
                    ? boundClaim.verification_status === "已确认"
                      ? "text-positive"
                      : "text-warning"
                    : "text-ink-muted",
              )}
            />
            <span
              className={cn(
                selectedClaimId && "font-mono",
                isDanglingClaim ? "text-negative" : "text-ink-secondary",
              )}
            >
              {selectedClaimId ?? "绑定证据"}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-96 space-y-3 p-4" align="end">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-ink">
              Claim 证据核验
            </span>
            {boundClaim && (
              <Badge variant={CLAIM_STATUS_VARIANT[boundClaim.verification_status]}>
                {boundClaim.verification_status}
              </Badge>
            )}
          </div>

          {isDanglingClaim ? (
            <div className="space-y-2.5 rounded-[8px] border border-negative-border bg-negative-soft p-3 text-xs text-negative">
              <p className="leading-relaxed font-medium">
                {`引用的证据 ID "${selectedClaimId}" 在账本中不存在，正式导出将被拦截`}
              </p>
              {nodeInfo?.supportsClaim && (
                <Button
                  size="xs"
                  variant="outline"
                  className="border-negative-border bg-surface text-negative hover:bg-negative-soft"
                  onClick={() => {
                    onBindClaim(null);
                    setActivePopover(null);
                  }}
                >
                  解除绑定
                </Button>
              )}
            </div>
          ) : boundClaim ? (
            <div className="space-y-2.5 rounded-[8px] border border-border-hairline bg-surface-muted p-3 text-xs">
              <div>
                <div className="text-xs font-medium text-ink-muted">
                  原始事实 ({boundClaim.id})
                </div>
                <p className="mt-1 leading-relaxed text-ink">
                  {boundClaim.source_fact}
                </p>
              </div>
              {boundClaim.boundary && (
                <div>
                  <div className="text-xs font-medium text-ink-muted">
                    责任与结论边界
                  </div>
                  <p className="mt-1 leading-relaxed text-ink-secondary">
                    {boundClaim.boundary}
                  </p>
                </div>
              )}
              {boundClaim.sources.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-ink-muted">
                    来源引用
                  </div>
                  <ul className="mt-1 space-y-0.5 font-mono text-xs text-ink-secondary">
                    {boundClaim.sources.map((src, i) => (
                      <li key={`${src.location}-${i}`} className="truncate">
                        [{src.type}] {src.location}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {nodeInfo?.supportsClaim && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    onBindClaim(null);
                    setActivePopover(null);
                  }}
                >
                  解除绑定
                </Button>
              )}
            </div>
          ) : (
            <p className="rounded-[8px] border border-dashed border-border-control bg-surface-muted px-3 py-2.5 text-xs text-ink-muted">
              {nodeInfo?.supportsClaim
                ? "当前要点尚未绑定证据，可从下方账本中选择一条关联。"
                : "此节点类型不支持直接绑定 Claim 证据。"}
            </p>
          )}

          {nodeInfo?.supportsClaim && (
            <div className="space-y-2">
              <Input
                value={claimQuery}
                onChange={(e) => setClaimQuery(e.target.value)}
                placeholder="搜索 Claim 编号或事实关键词..."
                className="h-8 text-[13px]"
              />
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {filteredClaims.map((claim) => {
                  const isCurrent = boundClaim?.id === claim.id;
                  return (
                    <button
                      key={claim.id}
                      type="button"
                      onClick={() => {
                        onBindClaim(claim.id);
                        setActivePopover(null);
                      }}
                      className={cn(
                        "flex w-full items-start justify-between gap-2 rounded-[7px] border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer",
                        isCurrent
                          ? "border-brand-border bg-brand-soft"
                          : "border-border-hairline bg-surface-raised hover:bg-surface-active",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-medium text-accent-text">
                          {claim.id}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-ink-secondary">
                          {claim.source_fact}
                        </p>
                      </div>
                      <Badge
                        variant={CLAIM_STATUS_VARIANT[claim.verification_status]}
                        className="shrink-0"
                      >
                        {claim.verification_status}
                      </Badge>
                    </button>
                  );
                })}
                {filteredClaims.length === 0 && (
                  <p className="py-3 text-center text-xs text-ink-muted">
                    无匹配的 Claim 记录
                  </p>
                )}
              </div>
            </div>
          )}
        </PopoverContent>
      </Popover>

      <div className="h-4 w-px bg-border-control" />

      <button
        type="button"
        aria-label="关闭节点工具栏"
        onClick={onClose}
        className="rounded-[6px] p-1 text-ink-muted transition-colors hover:bg-surface-active hover:text-ink cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
      </div>

      {attachedWarnings.length > 0 && (
        <div
          className="max-h-36 space-y-1.5 overflow-y-auto border-t border-border-hairline px-2 py-2"
          aria-label="当前节点警告与意见"
        >
          {attachedWarnings.map((item) => (
            <div
              key={item.key}
              className={cn(
                "flex items-start gap-1.5 rounded-[7px] border px-2 py-1.5 text-xs leading-snug",
                item.severity === "blocker" &&
                  "border-negative-border bg-negative-soft/85 text-negative",
                item.severity === "warning" &&
                  "border-warning-border bg-warning-soft/85 text-warning",
                item.severity === "info" &&
                  "border-info-border bg-info-soft/85 text-info",
              )}
            >
              {item.severity === "blocker" ? (
                <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <span className="mr-1.5 font-semibold">{item.label}</span>
                <span className="text-ink/90">{item.message}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
