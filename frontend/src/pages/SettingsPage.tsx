import { useEffect, useState } from "react";
import {
  CheckCircle2,
  FlaskConical,
  RotateCcw,
  Save,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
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

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            设置
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            配置导出门禁策略、默认模板、浏览器路径与工作区隔离模式。
          </p>
        </div>
        <Button onClick={() => void handleSave()} disabled={saving}>
          <Save className="h-3.5 w-3.5" />
          <span>{saving ? "保存中..." : "保存设置"}</span>
        </Button>
      </div>

      {savedNotice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}
      {saveError && (
        <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-brand" />
            <CardTitle>导出与门禁策略</CardTitle>
          </div>
          <CardDescription>
            控制正式导出（final）时的事实证据校验强度及新建简历默认版式。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-start justify-between gap-6">
            <div>
              <div className="text-sm font-medium text-slate-900">
                严格证据门禁（strict_evidence）
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                开启后，正式导出会将未关联 Claim 或证据来源不足的条目升级为阻断项；草稿预览导出不受阻断。
              </p>
            </div>
            <Switch
              checked={strictEvidence}
              onCheckedChange={setStrictEvidence}
              aria-label="严格证据门禁"
            />
          </div>

          <Separator />

          <div className="space-y-2">
            <label
              htmlFor="default-template-select"
              className="text-sm font-medium text-slate-900"
            >
              默认 HTML 模板
            </label>
            <Select
              value={defaultTemplateId}
              onValueChange={setDefaultTemplateId}
            >
              <SelectTrigger id="default-template-select" className="max-w-sm">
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

          <Separator />

          <div className="space-y-2">
            <label
              htmlFor="browser-path-input"
              className="text-sm font-medium text-slate-900"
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
              className="font-mono text-xs"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-brand" />
              <CardTitle>工作区隔离与演示沙盒</CardTitle>
            </div>
            <Badge variant={mode === "demo" ? "brand" : "secondary"}>
              {mode === "demo" ? "演示沙盒" : "真实数据"}
            </Badge>
          </div>
          <CardDescription>
            真实工作区与演示沙盒使用独立目录与数据库，切换前会自动通知编辑器取消在途保存。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span className="font-medium text-slate-700">当前数据目录：</span>
            <span className="font-mono">{health?.workspace_dir ?? "—"}</span>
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
              variant={mode === "demo" ? "default" : "outline"}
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>环境健康检查</CardTitle>
          <CardDescription>
            校验本机只读 ASu 资产、Node 脚本及无头浏览器状态。
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-slate-100">
          {checks.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0"
            >
              <div className="flex items-center gap-2.5">
                {item.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                )}
                <span className="text-sm text-slate-800">{item.label}</span>
              </div>
              <span className="truncate font-mono text-xs text-slate-500">
                {item.detail}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
