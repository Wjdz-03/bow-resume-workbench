import { useRef, useState } from "react";
import { FileUp, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import type { ResumeRecord } from "@/types/api";

interface ImportHtmlDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (resume: ResumeRecord) => void;
}

export function ImportHtmlDialog({
  open,
  onOpenChange,
  onImported,
}: ImportHtmlDialogProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [html, setHtml] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setHtml(reader.result);
        if (!title.trim()) {
          setTitle(file.name.replace(/\.html?$/i, ""));
        }
        setError(null);
      }
    };
    reader.onerror = () => setError("读取本地 HTML 文件失败");
    reader.readAsText(file, "utf-8");
  };

  const handleSubmit = async () => {
    if (!html.trim()) {
      setError("请先选择 HTML 文件或粘贴 ASu 简历 HTML 源码。");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.importHtmlResume({
        html,
        title: title.trim() || null,
        target_role: targetRole.trim() || null,
      });
      setHtml("");
      setTitle("");
      setTargetRole("");
      onImported(created);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "导入 HTML 失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileUp className="h-4 w-4 text-brand" />
            <span>从 ASu HTML 导入简历</span>
          </DialogTitle>
          <DialogDescription>
            上传或粘贴既有 ASu 单栏简历 HTML，系统将解析为结构化简历草稿并保留原始内容。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                简历标题（可选）
              </label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：后端实习导入稿"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-ink-secondary">
                目标岗位（可选）
              </label>
              <Input
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="例如：AI 全栈开发实习"
              />
            </div>
          </div>

          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-ink-secondary">
              HTML 内容
            </label>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".html,.htm,text/html"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-3 w-3" />
                <span>选择 .html 文件</span>
              </Button>
            </div>
          </div>

          <Textarea
            value={html}
            onChange={(e) => setHtml(e.target.value)}
            placeholder="<!doctype html>..."
            className="min-h-[180px] font-mono text-xs"
          />

          {error && (
            <div className="rounded-[6px] border border-negative-border bg-negative-soft px-3 py-2 text-[13px] text-negative">
              {error}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button disabled={submitting} onClick={() => void handleSubmit()}>
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>解析并导入</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
