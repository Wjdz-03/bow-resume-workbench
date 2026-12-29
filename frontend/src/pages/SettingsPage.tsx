import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FlaskConical,
  HeartPulse,
  KeyRound,
  Loader2,
  Lock,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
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
import { ApiError, api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { AiConfigResponse, AiTestResponse } from "@/types/api";

interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  hint: string;
  sampleModel: string;
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "magpie-local",
    label: "Magpie 本地网关",
    baseUrl: "http://127.0.0.1:3425/v1",
    hint: "Magpie 本地 OpenAI 兼容网关（默认端口 3425，API Key 可按 Magpie 面板填写或留空）",
    sampleModel: "gpt-4o-mini",
  },
  {
    id: "custom-openai",
    label: "自定义 / 中转站",
    baseUrl: "",
    hint: "任意 OpenAI 兼容中转站或云端接口，Base URL 填写至 /v1（如 https://api.example.com/v1）",
    sampleModel: "",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    hint: "DeepSeek 官方接口，常用模型 deepseek-chat / deepseek-reasoner",
    sampleModel: "deepseek-chat",
  },
  {
    id: "qwen",
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    hint: "阿里云百炼 OpenAI 兼容端点，常用模型 qwen-plus / qwen-max",
    sampleModel: "qwen-plus",
  },
  {
    id: "ollama",
    label: "Ollama 本地",
    baseUrl: "http://127.0.0.1:11434/v1",
    hint: "本机 Ollama OpenAI 兼容端点，无需 API Key",
    sampleModel: "qwen2.5:7b",
  },
];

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

  // LLM / Magpie API Configuration State (stored safely in local .env, shared across real & demo)
  const [aiConfig, setAiConfig] = useState<AiConfigResponse | null>(null);
  const [aiBaseUrl, setAiBaseUrl] = useState("");
  const [aiApiKey, setAiApiKey] = useState("");
  const [aiClearKey, setAiClearKey] = useState(false);
  const [aiShowKey, setAiShowKey] = useState(false);
  const [aiModel, setAiModel] = useState("");
  const [aiRedactPii, setAiRedactPii] = useState(true);
  const [aiModels, setAiModels] = useState<string[]>([]);
  const [aiPresetHint, setAiPresetHint] = useState<string>(
    "兼容 Magpie 本地网关、第三方 OpenAI 中转站、DeepSeek、通义千问与 Ollama。",
  );
  const [aiFetchingModels, setAiFetchingModels] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiTestResult, setAiTestResult] = useState<AiTestResponse | null>(null);
  const aiDirtyRef = useRef(false);

  useEffect(() => {
    if (settings) {
      setStrictEvidence(settings.strict_evidence);
      setBrowserPath(settings.browser_path);
      setDefaultTemplateId(settings.default_template_id);
    }
  }, [settings]);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .getAiConfig(controller.signal)
      .then((cfg) => {
        setAiConfig(cfg);
        if (!aiDirtyRef.current) {
          setAiBaseUrl(cfg.base_url);
          setAiModel(cfg.model);
          setAiRedactPii(cfg.redact_pii);
        }
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
          setAiError(
            "检测到当前运行的后端进程为旧版本（尚未加载 /api/ai 接口）。请关闭旧窗口后重新双击 start.bat 启动最新版本。",
          );
        }
      });
    return () => controller.abort();
  }, []);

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
      setSavedNotice("系统设置已保存");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "保存设置失败");
    } finally {
      setSaving(false);
    }
  };

  const handleApplyPreset = (preset: ProviderPreset) => {
    aiDirtyRef.current = true;
    if (preset.baseUrl) {
      setAiBaseUrl(preset.baseUrl);
    }
    if (preset.sampleModel && !aiModel.trim()) {
      setAiModel(preset.sampleModel);
    }
    setAiPresetHint(preset.hint);
    setAiError(null);
    setAiNotice(null);
    setAiTestResult(null);
  };

  const buildProbePayload = () => ({
    base_url: aiBaseUrl.trim(),
    ...(aiClearKey
      ? { clear_api_key: true }
      : aiApiKey.trim()
        ? { api_key: aiApiKey.trim() }
        : {}),
    model: aiModel.trim(),
  });

  const formatAiError = (err: unknown, fallback: string) => {
    if (
      err instanceof ApiError &&
      err.status === 405 &&
      err.message.trim().toLowerCase() === "method not allowed"
    ) {
      return "后端返回 Method Not Allowed（405）：旧版后端进程仍在占用 8765 端口，请重新双击 start.bat 自动重启最新后端后再试。";
    }
    return err instanceof Error ? err.message : fallback;
  };

  const handleFetchModels = async () => {
    setAiFetchingModels(true);
    setAiError(null);
    setAiNotice(null);
    try {
      const res = await api.fetchAiModels(buildProbePayload());
      if (res.base_url && res.base_url !== aiBaseUrl.trim()) {
        aiDirtyRef.current = true;
        setAiBaseUrl(res.base_url);
      }
      setAiModels(res.models);
      if (res.models.length === 0) {
        setAiNotice("接口连接正常，但未返回模型列表，请手动填写模型名称。");
      } else {
        if (!aiModel.trim()) {
          setAiModel(res.models[0]);
        }
        setAiNotice(`已从网关拉取 ${res.models.length} 个可用模型，点击下方标签即可选用。`);
      }
    } catch (err) {
      setAiError(formatAiError(err, "拉取模型列表失败"));
    } finally {
      setAiFetchingModels(false);
    }
  };

  const handleTestAiConnection = async () => {
    setAiTesting(true);
    setAiError(null);
    setAiNotice(null);
    setAiTestResult(null);
    try {
      const res = await api.testAiConnection(buildProbePayload());
      setAiTestResult(res);
      if (res.available_models.length > 0) {
        setAiModels(res.available_models);
      }
      if (!res.ok && res.error) {
        setAiError(res.error);
      }
    } catch (err) {
      setAiError(formatAiError(err, "连通性测试请求失败"));
    } finally {
      setAiTesting(false);
    }
  };

  const handleSaveAiConfig = async () => {
    setAiSaving(true);
    setAiError(null);
    setAiNotice(null);
    try {
      const updated = await api.updateAiConfig({
        base_url: aiBaseUrl.trim(),
        ...(aiClearKey
          ? { clear_api_key: true }
          : aiApiKey.trim()
            ? { api_key: aiApiKey.trim() }
            : {}),
        model: aiModel.trim(),
        redact_pii: aiRedactPii,
      });
      setAiConfig(updated);
      setAiBaseUrl(updated.base_url);
      setAiModel(updated.model);
      setAiRedactPii(updated.redact_pii);
      setAiApiKey("");
      setAiClearKey(false);
      setAiNotice("大模型 API 配置已安全保存至本地 .env（真实模式与演示沙盒通用）。");
    } catch (err) {
      setAiError(formatAiError(err, "保存模型配置失败"));
    } finally {
      setAiSaving(false);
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
            系统全局策略、大模型 API 接入（兼容 Magpie / OpenAI 协议）与本地运行环境诊断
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

      {/* Full-width AI / LLM Provider Configuration Card (Magpie + OpenAI-Compatible) */}
      <section className="relative overflow-hidden rounded-[16px] border border-[#38bdf8]/45 bg-surface p-5">
        <BowRibbonIcon className="pointer-events-none absolute -right-1.5 -top-1.5 h-10 w-10 rotate-12 opacity-90" />

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 pr-8">
          <div className="flex flex-wrap items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[#38bdf8]" />
            <h2 className="text-[16px] font-semibold text-ink">
              大模型 API 接入（AI 批注改写）
            </h2>
            <Badge variant={aiConfig?.configured ? "success" : "info"}>
              {aiConfig?.configured
                ? `已配置 · ${aiConfig.model}`
                : "OpenAI-Compatible / Magpie"}
            </Badge>
          </div>
          <span className="font-mono text-[11px] text-ink-muted">
            凭据仅写入本地 .env，绝不入库
          </span>
        </div>

        {/* Provider Quick Presets */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-muted">快捷预设：</span>
          {PROVIDER_PRESETS.map((preset) => {
            const isSelected =
              preset.baseUrl !== "" && aiBaseUrl.trim() === preset.baseUrl;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer",
                  isSelected
                    ? "border-brand-border bg-brand-soft text-brand"
                    : "border-border-control bg-surface-raised text-ink-secondary hover:border-[#38bdf8]/60 hover:text-ink",
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <p className="mb-4 rounded-[9px] border border-border-hairline bg-surface-muted/70 px-3.5 py-2 text-xs leading-relaxed text-ink-secondary">
          {aiPresetHint}
        </p>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Base URL */}
          <div className="space-y-1.5">
            <label
              htmlFor="ai-base-url-input"
              className="block text-[13px] font-medium text-ink"
            >
              Base URL（填写至 /v1）
            </label>
            <Input
              id="ai-base-url-input"
              value={aiBaseUrl}
              onChange={(e) => {
                aiDirtyRef.current = true;
                setAiBaseUrl(e.target.value);
              }}
              placeholder="http://127.0.0.1:3425/v1"
              className="h-10 font-mono text-[13px]"
            />
          </div>

          {/* API Key */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="ai-api-key-input"
                className="text-[13px] font-medium text-ink"
              >
                API Key（本地无鉴权可留空）
              </label>
              {aiConfig?.has_api_key && !aiClearKey && (
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-positive">
                    <KeyRound className="h-3 w-3" />
                    {aiConfig.api_key_masked}
                  </span>
                  <button
                    type="button"
                    title="清除已保存的 API Key"
                    onClick={() => {
                      setAiClearKey(true);
                      setAiApiKey("");
                    }}
                    className="rounded p-0.5 text-ink-muted hover:bg-negative-soft hover:text-negative cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              )}
              {aiClearKey && (
                <span className="text-[11px] text-warning">
                  保存后将清空 Key
                </span>
              )}
            </div>
            <div className="relative">
              <Input
                id="ai-api-key-input"
                type={aiShowKey ? "text" : "password"}
                value={aiApiKey}
                onChange={(e) => {
                  setAiApiKey(e.target.value);
                  if (e.target.value.trim()) setAiClearKey(false);
                }}
                placeholder={
                  aiConfig?.has_api_key && !aiClearKey
                    ? "已保存，留空保持不变或输入新 Key 覆盖"
                    : "sk-...（Magpie 本地网关若无鉴权可留空）"
                }
                className="h-10 pr-9 font-mono text-[13px]"
              />
              <button
                type="button"
                aria-label={aiShowKey ? "隐藏 API Key" : "显示 API Key"}
                onClick={() => setAiShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
              >
                {aiShowKey ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Model Name + Fetch Models */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="ai-model-input"
                className="text-[13px] font-medium text-ink"
              >
                模型名称（Model ID）
              </label>
              <button
                type="button"
                disabled={aiFetchingModels || !aiBaseUrl.trim()}
                onClick={() => void handleFetchModels()}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#38bdf8] hover:underline disabled:opacity-50 cursor-pointer"
              >
                {aiFetchingModels ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                <span>拉取模型列表</span>
              </button>
            </div>
            <Input
              id="ai-model-input"
              value={aiModel}
              onChange={(e) => {
                aiDirtyRef.current = true;
                setAiModel(e.target.value);
              }}
              placeholder="例如 gpt-4o-mini / claude-sonnet-4-5 / deepseek-chat"
              className="h-10 font-mono text-[13px]"
            />
          </div>
        </div>

        {/* Discovered Models Selector */}
        {aiModels.length > 0 && (
          <div className="mt-3 space-y-1.5 rounded-[10px] border border-border-hairline bg-surface-raised/60 p-3">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>网关返回的可用模型（{aiModels.length} 个，点击快速填入）：</span>
              <button
                type="button"
                onClick={() => setAiModels([])}
                className="text-xs hover:text-ink cursor-pointer"
              >
                收起
              </button>
            </div>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {aiModels.map((m) => {
                const active = aiModel.trim() === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      aiDirtyRef.current = true;
                      setAiModel(m);
                    }}
                    className={cn(
                      "rounded-[6px] border px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer",
                      active
                        ? "border-brand-border bg-brand-soft font-semibold text-brand"
                        : "border-border-control bg-surface-muted text-ink-secondary hover:border-[#38bdf8]/60 hover:text-ink",
                    )}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Privacy Redaction + Action Row */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-border-hairline bg-surface-raised/60 px-4 py-3">
          <div className="flex items-center gap-3">
            <Switch
              checked={aiRedactPii}
              onCheckedChange={setAiRedactPii}
              aria-label="发送前自动隐私脱敏"
            />
            <div>
              <div className="text-[13px] font-semibold text-ink">
                发送前自动隐私脱敏（推荐开启）
              </div>
              <p className="text-xs text-ink-muted">
                调用模型前自动将姓名、手机号、邮箱与主页链接替换为占位符，返回候选后在本地无感还原。
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={aiTesting || !aiBaseUrl.trim()}
              onClick={() => void handleTestAiConnection()}
            >
              {aiTesting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PlugZap className="h-3.5 w-3.5 text-[#38bdf8]" />
              )}
              <span>{aiTesting ? "测试中..." : "测试连通性"}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={aiSaving}
              onClick={() => void handleSaveAiConfig()}
            >
              {aiSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{aiSaving ? "保存中..." : "保存模型配置"}</span>
            </Button>
          </div>
        </div>

        {/* AI Feedback Banners */}
        {aiTestResult?.ok && (
          <div
            role="status"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-positive-border bg-positive-soft px-3.5 py-2.5 text-xs text-positive"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                连通成功！模型 <strong className="font-mono">{aiTestResult.model}</strong>{" "}
                响应正常（{aiTestResult.latency_ms}ms），返回：“{aiTestResult.reply_preview}”
              </span>
            </div>
          </div>
        )}
        {aiNotice && (
          <div
            role="status"
            className="mt-3 flex items-center gap-2 rounded-[9px] border border-positive-border bg-positive-soft px-3.5 py-2 text-xs text-positive"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{aiNotice}</span>
          </div>
        )}
        {aiError && (
          <div
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-[9px] border border-negative-border bg-negative-soft px-3.5 py-2.5 text-xs text-negative"
          >
            <XCircle className="h-4 w-4 shrink-0" />
            <span>{aiError}</span>
          </div>
        )}
      </section>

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
