import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { getNodeText } from "@/lib/previewProtocol";
import { cn } from "@/lib/utils";
import type {
  AiPolishCandidate,
  AiPolishResult,
  ClaimRecord,
  ResumeCommentRecord,
  ResumeRecord,
} from "@/types/api";

export interface AiPolishTarget {
  nodeId: string;
  comment?: ResumeCommentRecord | null;
}

interface AiPolishDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resume: ResumeRecord;
  claims: ClaimRecord[];
  target: AiPolishTarget | null;
  onAdopt: (payload: {
    nodeId: string;
    hasLabel: boolean;
    candidate: AiPolishCandidate;
    commentId?: string | null;
  }) => Promise<void>;
}

interface DiffSegment {
  kind: "equal" | "add" | "del";
  text: string;
}

const QUICK_INTENTS = [
  { label: "精简压行", prompt: "保持所有真实指标和关键词不变，精简冗余修饰，压缩字数使其更紧凑。" },
  { label: "HR 易读版", prompt: "增强业务背景与结果可读性，减少晦涩实现词，方便 HR 快速抓重点。" },
  { label: "技术深度版", prompt: "保留严谨技术词汇与实现边界，突出架构拆解与验证手段，不夸大职责。" },
  { label: "突出动作与结果", prompt: "强化动词开头，按「动作 + 方法 + 可核验结果」重组句式，不新增任何数字。" },
];

function tokenizeForDiff(input: string): string[] {
  if (!input) return [];
  const matches = input.match(/[A-Za-z0-9_.%+-]+|[\u4e00-\u9fff]|\s+|./g);
  return matches ?? [];
}

export function computeInlineDiff(before: string, after: string): DiffSegment[] {
  const a = tokenizeForDiff(before);
  const b = tokenizeForDiff(after);
  const n = a.length;
  const m = b.length;

  // Guard against unexpectedly long strings so UI stays instant.
  if (n * m > 120_000) {
    if (before === after) return [{ kind: "equal", text: after }];
    return [
      ...(before ? [{ kind: "del" as const, text: before }] : []),
      ...(after ? [{ kind: "add" as const, text: after }] : []),
    ];
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const raw: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ kind: "equal", text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ kind: "del", text: a[i] });
      i += 1;
    } else {
      raw.push({ kind: "add", text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    raw.push({ kind: "del", text: a[i] });
    i += 1;
  }
  while (j < m) {
    raw.push({ kind: "add", text: b[j] });
    j += 1;
  }

  const merged: DiffSegment[] = [];
  for (const seg of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === seg.kind) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

export function AiPolishDialog({
  open,
  onOpenChange,
  resume,
  claims,
  target,
  onAdopt,
}: AiPolishDialogProps) {
  const navigate = useNavigate();
  const [instruction, setInstruction] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [stageLabel, setStageLabel] = useState<string>("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiPolishResult | null>(null);
  const [showDiff, setShowDiff] = useState(true);
  const [adoptingVariant, setAdoptingVariant] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const nodeInfo = useMemo(() => {
    if (!target) return null;
    return getNodeText(resume.content, target.nodeId);
  }, [resume.content, target]);

  const effectiveClaimId =
    target?.comment?.claim_id ?? nodeInfo?.claimId ?? null;

  const boundClaim = useMemo(() => {
    if (!effectiveClaimId) return null;
    return claims.find((c) => c.id === effectiveClaimId) ?? null;
  }, [claims, effectiveClaimId]);

  const runPolish = useCallback(
    async (customInstruction?: string) => {
      if (!target) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setStreaming(true);
      setStageLabel("正在连接本地大模型服务...");
      setWarnings([]);
      setError(null);
      setResult(null);

      try {
        await api.streamPolishComment(
          {
            resume_id: resume.id,
            node_id: target.nodeId,
            comment_id: target.comment?.id ?? null,
            instruction: (customInstruction ?? instruction).trim() || null,
            current_label: nodeInfo?.hasLabel ? (nodeInfo.label ?? "") : null,
            current_text: nodeInfo?.text ?? null,
            claim_id: effectiveClaimId,
          },
          (evt) => {
            if (evt.event === "stage") {
              setStageLabel(evt.data.label);
            } else if (evt.event === "warning") {
              setWarnings((prev) => [...prev, evt.data.message]);
            } else if (evt.event === "result") {
              setResult(evt.data);
            } else if (evt.event === "error") {
              setError(evt.data.message);
            } else if (evt.event === "done") {
              setStageLabel("双版本生成与防捏造核验完成");
            }
          },
          controller.signal,
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError(err instanceof Error ? err.message : "AI 改写请求失败");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setStreaming(false);
      }
    },
    [
      target,
      resume.id,
      instruction,
      nodeInfo?.hasLabel,
      nodeInfo?.label,
      nodeInfo?.text,
      effectiveClaimId,
    ],
  );

  // Reset dialog state when target changes; auto-trigger immediately when launched from a comment card.
  useEffect(() => {
    if (!open || !target) {
      abortRef.current?.abort();
      return;
    }
    const presetInstruction = target.comment?.body?.trim() ?? "";
    setInstruction(presetInstruction);
    setWarnings([]);
    setError(null);
    setResult(null);
    setStageLabel("");
    setShowDiff(true);
    setAdoptingVariant(null);

    if (presetInstruction) {
      void runPolish(presetInstruction);
    }
    return () => {
      abortRef.current?.abort();
    };
    // Trigger strictly on dialog open / target identity change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.nodeId, target?.comment?.id]);

  const handleAdoptCandidate = async (candidate: AiPolishCandidate) => {
    if (!target || !result) return;
    setAdoptingVariant(candidate.variant);
    setError(null);
    try {
      await onAdopt({
        nodeId: target.nodeId,
        hasLabel: result.has_label,
        candidate,
        commentId: target.comment?.id ?? null,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "采纳改写失败");
    } finally {
      setAdoptingVariant(null);
    }
  };

  const needsApiSetup =
    error !== null &&
    (error.includes("尚未配置") ||
      error.includes("无法连接到") ||
      error.includes("鉴权失败"));

  const originalFull = nodeInfo
    ? `${nodeInfo.hasLabel && nodeInfo.label ? nodeInfo.label : ""}${nodeInfo.text}`
    : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border-hairline px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#38bdf8]" />
              <DialogTitle className="text-[16px]">
                AI 批注改写与防捏造校验
              </DialogTitle>
              {result?.model && (
                <Badge variant="info" className="font-mono text-[11px]">
                  {result.model}
                </Badge>
              )}
              {result?.redacted_pii && (
                <Badge variant="success" className="text-[11px]">
                  <ShieldCheck className="h-3 w-3" />
                  <span>已隐私脱敏</span>
                </Badge>
              )}
            </div>
            {target && (
              <span className="font-mono text-[11px] text-ink-muted">
                {target.nodeId}
              </span>
            )}
          </div>
          <DialogDescription className="text-xs">
            结合当前批注意见与事实账本边界，流式生成「稳妥版 / 进取版」双候选；若模型引入未核实数字将自动打回重写。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Original Text & Bound Claim Context */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-[10px] border border-border-hairline bg-surface-muted/75 p-3">
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                当前原文
              </div>
              <p className="text-xs leading-relaxed text-ink">
                {originalFull || "（当前节点暂无文本）"}
              </p>
            </div>

            <div className="rounded-[10px] border border-border-hairline bg-surface-muted/75 p-3">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  事实边界约束
                </span>
                {boundClaim ? (
                  <Badge
                    variant={
                      boundClaim.verification_status === "已确认"
                        ? "success"
                        : "warning"
                    }
                    className="px-1.5 py-0 text-[10px]"
                  >
                    {boundClaim.id} · {boundClaim.verification_status}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                    未绑定 Claim（严格限原文）
                  </Badge>
                )}
              </div>
              <p className="line-clamp-3 text-xs leading-relaxed text-ink-secondary">
                {boundClaim
                  ? `${boundClaim.source_fact}${boundClaim.boundary ? `（边界：${boundClaim.boundary}）` : ""}`
                  : "未绑定账本记录时，校验器仅允许保留原文与本次修改意见中已出现的数字和指标。"}
              </p>
            </div>
          </div>

          {/* Instruction Editor + Quick Intent Chips */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="ai-polish-instruction"
                className="text-xs font-medium text-ink"
              >
                改写意见 / 批注要求
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_INTENTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={streaming}
                    onClick={() => setInstruction(item.prompt)}
                    className="rounded-full border border-border-control bg-surface-raised px-2.5 py-0.5 text-[11px] text-ink-secondary transition-colors hover:border-brand-border hover:text-ink disabled:opacity-50 cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Textarea
                id="ai-polish-instruction"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="例如：压到一行以内，突出 P95 延迟优化结果，避免出现冗余修饰..."
                className="min-h-[64px] flex-1 text-[13px]"
              />
              <Button
                type="button"
                disabled={streaming || !nodeInfo?.editable}
                onClick={() => void runPolish()}
                className="h-auto shrink-0 flex-col gap-1 px-4"
              >
                {streaming ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Wand2 className="h-4 w-4" />
                )}
                <span className="text-xs">
                  {streaming ? "生成中" : result ? "重新生成" : "开始改写"}
                </span>
              </Button>
            </div>
          </div>

          {/* Live SSE Progress Strip */}
          {(streaming || stageLabel) && !error && (
            <div className="flex items-center gap-2 rounded-[9px] border border-info-border/70 bg-info-soft px-3.5 py-2 text-xs text-info">
              {streaming ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-positive" />
              )}
              <span>{stageLabel}</span>
            </div>
          )}

          {/* Anti-fabrication Warnings */}
          {warnings.length > 0 && (
            <div className="space-y-1.5">
              {warnings.map((msg, idx) => (
                <div
                  key={`${msg}-${idx}`}
                  className="flex items-start gap-2 rounded-[9px] border border-warning-border bg-warning-soft px-3.5 py-2 text-xs text-warning"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{msg}</span>
                </div>
              ))}
            </div>
          )}

          {/* Error Banner with 1-Click Settings Shortcut */}
          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-negative-border bg-negative-soft px-3.5 py-3 text-xs text-negative"
            >
              <div className="flex items-start gap-2">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="leading-relaxed">{error}</span>
              </div>
              {needsApiSetup && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="border-negative-border bg-surface text-ink hover:bg-surface-raised"
                  onClick={() => {
                    onOpenChange(false);
                    navigate("/settings");
                  }}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>前往设置配置 API</span>
                </Button>
              )}
            </div>
          )}

          {/* Candidates Comparison */}
          {result && result.candidates.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  改写候选方案（采纳前自动创建历史快照，支持随时回退）
                </span>
                <div className="inline-flex rounded-[7px] border border-border-control bg-surface-muted p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowDiff(true)}
                    className={cn(
                      "rounded-[5px] px-2.5 py-0.5 font-medium transition-colors cursor-pointer",
                      showDiff
                        ? "bg-surface-active text-ink"
                        : "text-ink-muted hover:text-ink",
                    )}
                  >
                    对比 Diff
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDiff(false)}
                    className={cn(
                      "rounded-[5px] px-2.5 py-0.5 font-medium transition-colors cursor-pointer",
                      !showDiff
                        ? "bg-surface-active text-ink"
                        : "text-ink-muted hover:text-ink",
                    )}
                  >
                    纯净文本
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {result.candidates.map((cand) => {
                  const candFull = `${result.has_label && cand.label ? cand.label : ""}${cand.text}`;
                  const segments = showDiff
                    ? computeInlineDiff(originalFull, candFull)
                    : null;
                  const isAdopting = adoptingVariant === cand.variant;

                  return (
                    <div
                      key={cand.variant}
                      className={cn(
                        "flex flex-col justify-between rounded-[12px] border p-3.5",
                        cand.variant === "conservative"
                          ? "border-info-border/75 bg-surface-raised/70"
                          : "border-brand-border/75 bg-surface-raised/70",
                      )}
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant={
                                cand.variant === "conservative"
                                  ? "info"
                                  : "brand"
                              }
                            >
                              {cand.title}
                            </Badge>
                            {cand.passed_audit ? (
                              <Badge variant="success" className="text-[11px]">
                                <ShieldCheck className="h-3 w-3" />
                                <span>数值校验通过</span>
                              </Badge>
                            ) : (
                              <Badge variant="warning" className="text-[11px]">
                                <ShieldAlert className="h-3 w-3" />
                                <span>
                                  新增数值：{cand.drifted_metrics.join("、")}
                                </span>
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div className="rounded-[8px] border border-border-hairline bg-surface-muted/85 p-3 text-[13px] leading-relaxed text-ink">
                          {segments ? (
                            segments.map((seg, idx) =>
                              seg.kind === "equal" ? (
                                <span key={idx}>{seg.text}</span>
                              ) : seg.kind === "del" ? (
                                <del
                                  key={idx}
                                  className="rounded bg-negative-soft px-0.5 text-negative line-through decoration-negative/80"
                                >
                                  {seg.text}
                                </del>
                              ) : (
                                <ins
                                  key={idx}
                                  className="rounded bg-positive-soft px-0.5 font-medium text-positive no-underline"
                                >
                                  {seg.text}
                                </ins>
                              ),
                            )
                          ) : (
                            <span>{candFull}</span>
                          )}
                        </div>

                        {cand.rationale && (
                          <p className="text-xs leading-relaxed text-ink-muted">
                            修改理由：{cand.rationale}
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex justify-end border-t border-border-hairline/70 pt-2.5">
                        <Button
                          type="button"
                          size="xs"
                          variant={
                            cand.variant === "impactful" ? "default" : "indigo"
                          }
                          disabled={adoptingVariant !== null}
                          onClick={() => void handleAdoptCandidate(cand)}
                        >
                          {isAdopting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {target?.comment
                              ? "采纳并解决此批注"
                              : "一键采纳此版本"}
                          </span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
