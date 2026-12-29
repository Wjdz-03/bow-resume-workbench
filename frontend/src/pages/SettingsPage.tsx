import { useEffect, useState } from "react";
import { Check, CheckCircle2, RotateCcw, Save, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

export function SettingsPage() {
  const mode = useWorkspaceStore((s) => s.mode);
  const health = useWorkspaceStore((s) => s.health);
  const settings = useWorkspaceStore((s) => s.settings);
  const templates = useWorkspaceStore((s) => s.templates);
  const switchingMode = useWorkspaceStore((s) => s.switchingMode);
  const loading = useWorkspaceStore((s) => s.loading);
  const updateSettings = useWorkspaceStore((s) => s.updateSettings);
  const switchMode = useWorkspaceStore((s) => s.switchMode);
  const resetDemo = useWorkspaceStore((s) => s.resetDemo);

  const [strictEvidence, setStrictEvidence] = useState(false);
  const [browserPath, setBrowserPath] = useState("");
  const [defaultTemplateId, setDefaultTemplateId] = useState("asu-default");
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setStrictEvidence(settings.strict_evidence);
      setBrowserPath(settings.browser_path);
      setDefaultTemplateId(settings.default_template_id);
    }
  }, [settings]);

  const handleSave = async () => {
    setSaving(true);
    setSavedNotice(null);
    setSaveError(null);
    try {
      await updateSettings({
        strict_evidence: strictEvidence,
        browser_path: browserPath.trim(),
        default_template_id: defaultTemplateId,
      });
      setSavedNotice("设置已保存");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "保存设置失败");
    } finally {
      setSaving(false);
    }
  };

  const htmlTemplates = templates.html;
  const checks = [
    {
      label: "ASu 模板资源目录",
      ok: Boolean(health?.asu_assets_ok),
      detail: health?.asu_assets_ok ? "可只读访问" : "未找到模板资源目录",
    },
    {
      label: "构建与 PDF 导出脚本",
      ok: Boolean(health?.asu_scripts_ok),
      detail: health?.asu_scripts_ok
        ? "build / inline / export 脚本齐全"
        : "缺少导出脚本",
    },
    {
      label: "Node.js 运行时",
      ok: Boolean(health?.node_ok),
      detail: health?.node_ok ? "已安装并可用" : "未检测到 node 命令",
    },
    {
      label: "无头导出浏览器",
      ok: Boolean(health?.browser_path),
      detail: health?.browser_path ?? "未自动检测到 Chrome / Edge",
    },
  ];
  const passedChecks = checks.filter((c) => c.ok).length;

  return (
    <div className="mx-auto max-w-[1120px] px-5 py-6 md:px-8 md:py-7">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
        <div>
          <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-ink">
            设置
          </h1>
          <p className="mt-1 text-[13px] text-ink-muted">
            配置导出门禁策略、默认模板、浏览器路径与工作区隔离模式。
          </p>
        </div>
        <Button size="sm" onClick={() => void handleSave()} disabled={saving}>
          <Save className="h-3.5 w-3.5" />
          <span>{saving ? "保存中..." : "保存设置"}</span>
        </Button>
      </div>

      {savedNotice && (
        <div
          role="status"
          className="mb-6 flex items-center gap-2 rounded-[8px] border border-positive-border bg-positive-soft px-4 py-2.5 text-[13px] text-positive"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}
      {saveError && (
        <div
          role="alert"
          className="mb-6 flex items-center gap-2 rounded-[8px] border border-negative-border bg-negative-soft px-4 py-2.5 text-[13px] text-negative"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      <div className="divide-y divide-border-hairline border-t border-border-hairline">
        {/* Section 1: Export & Gate Strategy */}
        <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-[minmax(0,360px)_1fr] lg:gap-10">
          <div className="space-y-1.5 lg:pt-1.5">
            <h2 className="text-[15px] font-semibold text-ink">
              导出与门禁策略
            </h2>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              控制正式投递导出（final）时的事实证据校验强度、新建简历默认版式以及无头浏览器可执行文件路径。草稿导出（-DRAFT）始终不受阻断。
            </p>
          </div>

          <div className="space-y-5 rounded-[12px] bg-surface-raised p-5">
            <div className="flex items-start justify-between gap-6">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-ink">
                    严格证据门禁（strict_evidence）
                  </span>
                  <Badge variant={strictEvidence ? "brand" : "secondary"}>
                    {strictEvidence ? "已开启" : "标准模式"}
                  </Badge>
                </div>
                <p className="text-[13px] leading-relaxed text-ink-muted">
                  开启后，正式导出会将未关联 Claim 或证据来源不足的要点升级为阻断项。
                </p>
              </div>
              <Switch
                checked={strictEvidence}
                onCheckedChange={setStrictEvidence}
                aria-label="严格证据门禁"
              />
            </div>

            <div className="h-px bg-border-hairline" />

            <div className="space-y-2">
              <label
                htmlFor="default-template-select"
                className="block text-[13px] font-medium text-ink"
              >
                默认 HTML 模板
              </label>
              <Select
                value={defaultTemplateId}
                onValueChange={setDefaultTemplateId}
              >
                <SelectTrigger
                  id="default-template-select"
                  className="h-10 bg-white"
                >
                  <SelectValue placeholder="选择默认模板" />
                </SelectTrigger>
                <SelectContent>
                  {htmlTemplates.length === 0 ? (
                    <SelectItem value="asu-default">
                      ASu 单栏高密度（默认）
                    </SelectItem>
                  ) : (
                    htmlTemplates.map((tpl) => (
                      <SelectItem key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="browser-path-input"
                className="block text-[13px] font-medium text-ink"
              >
                导出浏览器可执行文件路径（可选）
              </label>
              <Input
                id="browser-path-input"
                value={browserPath}
                onChange={(e) => setBrowserPath(e.target.value)}
                placeholder={
                  health?.browser_path
                    ? `留空使用自动检测：${health.browser_path}`
                    : "例如 C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
                }
                className="h-10 bg-white font-mono text-[13px]"
              />
            </div>
          </div>
        </section>

        {/* Section 2: Workspace Isolation & Demo Sandbox */}
        <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-[minmax(0,360px)_1fr] lg:gap-10">
          <div className="space-y-1.5 lg:pt-1.5">
            <h2 className="text-[15px] font-semibold text-ink">
              工作区隔离与演示沙盒
            </h2>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              真实工作区与演示沙盒采用独立目录与 SQLite 数据库。切换前会自动取消在途编辑保存，防止跨模式串写。
            </p>
          </div>

          <div className="space-y-4 rounded-[12px] bg-surface-raised p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span
                  className={
                    mode === "demo"
                      ? "h-2 w-2 rounded-full bg-brand"
                      : "h-2 w-2 rounded-full bg-positive"
                  }
                />
                <span className="text-sm font-medium text-ink">
                  {mode === "demo" ? "当前处于演示沙盒" : "当前处于真实数据"}
                </span>
              </div>
              <Badge variant={mode === "demo" ? "brand" : "success"}>
                {mode === "demo" ? "演示沙盒" : "真实数据"}
              </Badge>
            </div>

            <div className="rounded-[8px] border border-border-hairline bg-white px-3.5 py-2.5 text-[13px] text-ink-secondary">
              <span className="font-medium text-ink-muted">当前数据目录：</span>
              <span className="break-all font-mono text-ink">
                {health?.workspace_dir ?? "—"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={mode === "real" ? "default" : "outline"}
                size="sm"
                disabled={switchingMode || mode === "real"}
                onClick={() => void switchMode("real")}
              >
                切换到真实数据
              </Button>
              <Button
                variant={mode === "demo" ? "accent" : "outline"}
                size="sm"
                disabled={switchingMode || mode === "demo"}
                onClick={() => void switchMode("demo")}
              >
                切换到演示沙盒
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || switchingMode}
                onClick={() => void resetDemo()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置演示沙盒数据</span>
              </Button>
            </div>
          </div>
        </section>

        {/* Section 3: Environment Health Checks */}
        <section className="grid grid-cols-1 gap-6 py-7 lg:grid-cols-[minmax(0,360px)_1fr] lg:gap-10">
          <div className="space-y-1.5 lg:pt-1.5">
            <h2 className="text-[15px] font-semibold text-ink">
              环境健康检查
            </h2>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              自动检测本机只读 ASu 资产目录、导出脚本、Node 运行时及无头浏览器状态（当前通过{" "}
              <span className="font-medium text-ink tabular-nums">
                {passedChecks} / {checks.length}
              </span>
              ）。
            </p>
          </div>

          <div className="divide-y divide-border-hairline rounded-[12px] bg-surface-raised px-5 py-1.5">
            {checks.map((item) => (
              <div
                key={item.label}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="flex items-center gap-2.5">
                  {item.ok ? (
                    <Check className="h-4 w-4 shrink-0 text-positive" strokeWidth={2.2} />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-negative" />
                  )}
                  <span className="text-[14px] font-medium text-ink">
                    {item.label}
                  </span>
                </div>
                <span className="truncate font-mono text-[13px] text-ink-muted">
                  {item.detail}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
