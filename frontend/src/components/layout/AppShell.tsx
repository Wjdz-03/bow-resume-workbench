import { useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  AlertCircle,
  Database,
  FileText,
  FlaskConical,
  RotateCcw,
  Settings,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

const NAV_ITEMS = [
  { to: "/ledger", label: "事实账本", icon: Database, matchPrefix: "/ledger" },
  { to: "/studio", label: "简历工作室", icon: FileText, matchPrefix: "/studio" },
  { to: "/settings", label: "设置", icon: Settings, matchPrefix: "/settings" },
];

export function AppShell() {
  const location = useLocation();
  const mode = useWorkspaceStore((s) => s.mode);
  const health = useWorkspaceStore((s) => s.health);
  const initialized = useWorkspaceStore((s) => s.initialized);
  const switchingMode = useWorkspaceStore((s) => s.switchingMode);
  const loading = useWorkspaceStore((s) => s.loading);
  const error = useWorkspaceStore((s) => s.error);
  const init = useWorkspaceStore((s) => s.init);
  const switchMode = useWorkspaceStore((s) => s.switchMode);
  const resetDemo = useWorkspaceStore((s) => s.resetDemo);
  const clearError = useWorkspaceStore((s) => s.clearError);

  useEffect(() => {
    if (!initialized) {
      void init();
    }
  }, [initialized, init]);

  const envReady =
    health !== null &&
    health.asu_assets_ok &&
    health.asu_scripts_ok &&
    health.node_ok &&
    Boolean(health.browser_path);

  const isStudioRoute = location.pathname.startsWith("/studio");

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <span
              className="flex h-6 w-6 items-center justify-center rounded-md bg-brand text-[11px] font-bold tracking-tight text-white shadow-xs"
              aria-hidden="true"
            >
              RW
            </span>
            <span className="text-sm font-semibold tracking-tight text-slate-900">
              简历工作台
            </span>
          </div>

          <nav className="flex items-center gap-1" aria-label="主导航">
            {NAV_ITEMS.map(({ to, label, icon: Icon, matchPrefix }) => {
              const isActive = location.pathname.startsWith(matchPrefix);
              return (
                <NavLink
                  key={to}
                  to={to}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                    isActive
                      ? "bg-brand-soft text-brand"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="hidden items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-600 sm:flex">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    health === null
                      ? "bg-slate-300"
                      : envReady
                        ? "bg-emerald-500"
                        : "bg-amber-500",
                  )}
                />
                <span>
                  {health === null
                    ? "检测中"
                    : envReady
                      ? "导出环境就绪"
                      : "环境需检查"}
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent>
              {health === null ? (
                "正在读取后端健康状态"
              ) : (
                <div className="space-y-0.5 text-[11px]">
                  <div>ASu 模板资源：{health.asu_assets_ok ? "就绪" : "缺失"}</div>
                  <div>导出脚本：{health.asu_scripts_ok ? "就绪" : "缺失"}</div>
                  <div>Node 运行时：{health.node_ok ? "就绪" : "缺失"}</div>
                  <div>浏览器：{health.browser_path ? "已检测到" : "未检测到"}</div>
                </div>
              )}
            </TooltipContent>
          </Tooltip>

          <div
            className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-slate-100/80 p-0.5"
            role="group"
            aria-label="工作区模式切换"
          >
            <button
              type="button"
              disabled={switchingMode}
              onClick={() => {
                if (mode !== "real") void switchMode("real");
              }}
              className={cn(
                "h-full rounded px-2.5 text-xs font-medium transition-all cursor-pointer disabled:cursor-not-allowed",
                mode === "real"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900",
              )}
            >
              真实数据
            </button>
            <button
              type="button"
              disabled={switchingMode}
              onClick={() => {
                if (mode !== "demo") void switchMode("demo");
              }}
              className={cn(
                "inline-flex h-full items-center gap-1 rounded px-2.5 text-xs font-medium transition-all cursor-pointer disabled:cursor-not-allowed",
                mode === "demo"
                  ? "bg-white text-brand shadow-xs"
                  : "text-slate-600 hover:text-slate-900",
              )}
            >
              <FlaskConical className="h-3 w-3" />
              <span>演示沙盒</span>
            </button>
          </div>

          {mode === "demo" && (
            <Button
              variant="outline"
              size="sm"
              disabled={loading || switchingMode}
              onClick={() => void resetDemo()}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重置演示</span>
            </Button>
          )}
        </div>
      </header>

      {mode === "demo" && (
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-brand-border bg-brand-soft/70 px-4 text-xs text-brand">
          <div className="flex items-center gap-2">
            <Badge variant="brand" className="py-0 text-[11px]">
              沙盒
            </Badge>
            <span>
              当前为演示沙盒工作区，所有数据均为虚构示例，与真实数据物理隔离。
            </span>
          </div>
          <button
            type="button"
            disabled={switchingMode}
            onClick={() => void switchMode("real")}
            className="font-medium underline-offset-2 hover:underline cursor-pointer"
          >
            切回真实数据
          </button>
        </div>
      )}

      {error && (
        <div className="flex shrink-0 items-center justify-between border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            aria-label="关闭错误提示"
            onClick={clearError}
            className="rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <main
        className={cn(
          "min-h-0 flex-1",
          isStudioRoute ? "overflow-hidden" : "overflow-y-auto",
        )}
      >
        <Outlet />
      </main>
    </div>
  );
}
