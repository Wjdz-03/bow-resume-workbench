import { useEffect, useState } from "react";
import {
  CheckCircle2,
  FlaskConical,
  HeartPulse,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BowRibbonIcon } from "@/components/ui/bow-icon";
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
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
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
  const [diagnosing, setDiagnosing] = useState(false);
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

  const handleReDiagnose = async () => {
    setDiagnosing(true);
    setSavedNotice(null);
    setSaveError(null);
    try {
      const latest = await api.getHealth();
      useWorkspaceStore.setState({ health: latest });
      setSavedNotice("环境健康状态已刷新");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "环境诊断失败");
    } finally {
      setDiagnosing(false);
    }
  };

  const htmlTemplates = templates.html;
  const checks = [
    {
      label: "ASu 模板资源目录",
      subtitle: "19 套 HTML 版式与 3 套 LaTeX 只读资产",
      ok: Boolean(health?.asu_assets_ok),
      detail: health?.asu_assets_ok ? "可只读访问" : "未找到模板资源目录",
    },
    {
      label: "构建与 PDF 导出脚本",
      subtitle: "build / inline / export 本地渲染管线",
      ok: Boolean(health?.asu_scripts_ok),
      detail: health?.asu_scripts_ok
        ? "脚本齐全并可调用"
        : "缺少导出脚本",
    },
    {
      label: "Node.js 运行时",
      subtitle: "支撑模板构建与 CDP PDF 导出",
      ok: Boolean(health?.node_ok),
      detail: health?.node_ok ? "已安装并可用" : "未检测到 node 命令",
    },
    {
      label: "无头导出浏览器",
      subtitle: "Headless Chrome / Edge 精确 A4 打印引擎",
      ok: Boolean(health?.browser_path),
      detail: health?.browser_path ?? "未自动检测到 Chrome / Edge",
    },
  ];
  const passedChecks = checks.filter((c) => c.ok).length;

  return (
    <div className="mx-auto max-w-[1360px] space-y-5 px-5 py-6 lg:px-7">
      {/* Header Row matching ui/3.jpeg */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-[24px] font-bold tracking-tight text-ink">
              设置
            </h1>
            <BowRibbonIcon className="h-6 w-6" />
          </div>
          <p className="text-[13px] text-ink-muted">
            系统全局策略与运行环境配置 · 统一管理门禁、沙盒隔离及本地依赖环境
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
          className="flex items-center gap-2 rounded-[10px] border border-positive-border bg-positive-soft px-4 py-2.5 text-[13px] text-positive"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}
      {saveError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-[10px] border border-negative-border bg-negative-soft px-4 py-2.5 text-[13px] text-negative"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* 2-Column Rich Dark Cards matching ui/3.jpeg */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Left Column: Policy + Workspace Isolation */}
        <div className="space-y-6">
          {/* Card 1: Export & Gate Strategy */}
          <section className="relative overflow-hidden rounded-[16px] border border-brand-border/60 bg-surface p-5">
            <BowRibbonIcon className="pointer-events-none absolute -right-1.5 -top-1.5 h-10 w-10 rotate-12 opacity-90" />

            <div className="mb-5 flex items-center gap-2.5 pr-8">
              <ShieldCheck className="h-5 w-5 text-brand" />
              <h2 className="text-[16px] font-semibold text-ink">
                导出与门禁策略
              </h2>
              <Badge variant="brand">Core Policy</Badge>
            </div>

            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4 rounded-[10px] border border-border-hairline bg-surface-raised/60 p-3.5">
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-ink">
                    严格证据门禁（strict_evidence）
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    开启后，正式导出（final）会将未关联 Claim 或证据来源不足的要点升级为阻断项；草稿预览导出（-DRAFT）不受阻断。
                  </p>
                </div>
                <Switch
                  checked={strictEvidence}
                  onCheckedChange={setStrictEvidence}
                  aria-label="严格证据门禁"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="default-template-select"
                    className="text-[13px] font-medium text-ink"
                  >
                    默认 HTML 模板
                  </label>
                  <Badge variant="outline" className="text-[11px]">
                    {htmlTemplates.length || 19} 款内置
                  </Badge>
                </div>
                <Select
                  value={defaultTemplateId}
                  onValueChange={setDefaultTemplateId}
                >
                  <SelectTrigger id="default-template-select" className="h-10">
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
                  className="h-10 font-mono text-[13px]"
                />
              </div>
            </div>
          </section>

          {/* Card 2: Workspace Isolation & Demo Sandbox */}
          <section className="relative overflow-hidden rounded-[16px] border border-[#f59e0b]/40 bg-surface p-5">
            <BowRibbonIcon className="pointer-events-none absolute -right-1.5 -top-1.5 h-10 w-10 rotate-12 opacity-90" />

            <div className="mb-4 flex items-center gap-2.5 pr-8">
              <FlaskConical className="h-5 w-5 text-warning" />
              <h2 className="text-[16px] font-semibold text-ink">
                工作区隔离与演示沙盒
              </h2>
              <Badge variant="warning">Sandbox & Isolation</Badge>
            </div>

            <div className="space-y-4">
              <div
                className={cn(
                  "flex items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-[13px] font-medium",
                  mode === "demo"
                    ? "border-warning-border bg-warning-soft text-warning"
                    : "border-positive-border bg-positive-soft text-positive",
                )}
              >
                <div className="flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 shrink-0" />
                  <span>
                    当前运行模式：
                    {mode === "demo"
                      ? "演示沙盒模式（与真实数据物理隔离）"
                      : "真实数据模式（正式本地数据库）"}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-ink-muted">
                  当前数据目录路径
                </div>
                <div className="rounded-[8px] border border-border-control bg-surface-muted px-3.5 py-2.5 font-mono text-[13px] break-all text-ink-secondary">
                  {health?.workspace_dir ?? "—"}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <Button
                  variant={mode === "real" ? "indigo" : "outline"}
                  size="sm"
                  className={cn(mode === "real" && "disabled:opacity-90")}
                  disabled={switchingMode || mode === "real"}
                  onClick={() => void switchMode("real")}
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>切换到真实数据</span>
                </Button>
                <Button
                  variant={mode === "demo" ? "default" : "outline"}
                  size="sm"
                  className={cn(mode === "demo" && "disabled:opacity-90")}
                  disabled={switchingMode || mode === "demo"}
                  onClick={() => void switchMode("demo")}
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  <span>切换到演示沙盒</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-negative-border bg-negative-soft text-negative hover:bg-negative/25"
                  disabled={loading || switchingMode}
                  onClick={() => void resetDemo()}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>重置演示沙盒数据</span>
                </Button>
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Environment Health Check matching ui/3.jpeg */}
        <section className="relative flex flex-col justify-between overflow-hidden rounded-[16px] border border-[#8b5cf6]/45 bg-surface p-5">
          <BowRibbonIcon className="pointer-events-none absolute -right-1.5 -top-1.5 h-10 w-10 rotate-12 opacity-90" />

          <div>
            <div className="mb-5 flex flex-wrap items-center gap-2.5 pr-8">
              <HeartPulse className="h-5 w-5 text-brand" />
              <h2 className="text-[16px] font-semibold text-ink">
                环境健康检查
              </h2>
              <Badge
                variant={passedChecks === checks.length ? "success" : "warning"}
                className="tabular-nums"
              >
                Environment Check: {passedChecks}/{checks.length} Ready
              </Badge>
            </div>

            <div className="space-y-3">
              {checks.map((item) => (
                <div
                  key={item.label}
                  className="rounded-[12px] border border-border-hairline bg-surface-raised/75 p-4 transition-colors hover:border-border-control"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="text-[15px] font-semibold text-ink">
                        {item.label}
                      </div>
                      <p className="text-xs text-ink-muted">{item.subtitle}</p>
                    </div>
                    <Badge variant={item.ok ? "success" : "danger"}>
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          item.ok ? "bg-positive" : "bg-negative",
                        )}
                      />
                      <span>{item.ok ? "已就绪" : "需检查"}</span>
                    </Badge>
                  </div>
                  <div className="mt-2.5 truncate rounded-[6px] bg-surface-muted px-2.5 py-1.5 font-mono text-xs text-ink-secondary">
                    {item.detail}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom Diagnostics Action Card matching ui/3.jpeg */}
          <div className="mt-5 flex flex-col items-center gap-2 rounded-[12px] border border-[#8b5cf6]/35 bg-gradient-to-br from-[#231f47] to-[#1a1f39] p-4 text-center">
            <Button
              size="default"
              disabled={diagnosing}
              onClick={() => void handleReDiagnose()}
              className="px-6"
            >
              <RefreshCw
                className={cn("h-4 w-4", diagnosing && "animate-spin")}
              />
              <span>{diagnosing ? "正在检测本地依赖..." : "重新检测环境状态"}</span>
            </Button>
            <p className="text-xs text-[#b8c4de]">
              {passedChecks === checks.length
                ? "本地 4 项依赖均处于就绪状态，可直接执行 HTML / PDF / LaTeX 导出。"
                : "检测到部分本地依赖缺失，请根据上方检查结果补充配置后重试。"}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
