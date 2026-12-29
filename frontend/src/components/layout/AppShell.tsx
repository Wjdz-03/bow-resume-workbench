import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  AlertCircle,
  BookOpenText,
  FlaskConical,
  Menu,
  Moon,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  Target,
  X,
} from "lucide-react";
import { BowRibbonIcon } from "@/components/ui/bow-icon";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

const NAV_ITEMS = [
  { to: "/ledger", label: "事实账本", icon: BookOpenText, matchPrefix: "/ledger" },
  { to: "/matches", label: "JD 匹配", icon: Target, matchPrefix: "/matches" },
  { to: "/studio", label: "简历工作室", icon: Sparkles, matchPrefix: "/studio" },
  { to: "/settings", label: "设置", icon: Settings, matchPrefix: "/settings" },
];

const THEME_STORAGE_KEY = "bow-workbench-theme";

export function AppShell() {
  const location = useLocation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof window === "undefined") return "dark";
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" ? "light" : "dark";
  });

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

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  const envReady =
    health !== null &&
    health.asu_assets_ok &&
    health.asu_scripts_ok &&
    health.node_ok &&
    Boolean(health.browser_path);

  const isStudioRoute = location.pathname.startsWith("/studio");

  return (
    <div className="bow-stage-bg flex h-screen w-full flex-col overflow-hidden text-ink">
      {/* Global Luminous Top Navbar matching ui/1-3.jpeg */}
      <header className="relative z-30 shrink-0 bg-topbar/95">
        <div className="flex h-14 items-center justify-between gap-3 px-4 lg:px-5">
          {/* Left: Bow Brand Logo + Wordmark */}
          <div className="flex min-w-0 items-center gap-3 lg:gap-7">
            <button
              type="button"
              aria-label="打开导航菜单"
              onClick={() => setMobileNavOpen(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-border-hairline bg-surface-raised text-ink-secondary transition-colors hover:text-ink lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <NavLink
              to="/studio"
              aria-label="Bow简历工作台首页"
              className="flex shrink-0 items-center gap-2.5 focus-visible:outline-none"
            >
              <BowRibbonIcon className="h-8 w-8" />
              <span className="whitespace-nowrap text-[17px] font-bold tracking-tight text-ink">
                Bow简历工作台
              </span>
            </NavLink>

            {/* Primary Pill Navigation (Desktop >= lg) */}
            <nav
              className="hidden items-center gap-1.5 lg:flex"
              aria-label="主导航"
            >
              {NAV_ITEMS.map(({ to, label, icon: Icon, matchPrefix }) => {
                const isActive = location.pathname.startsWith(matchPrefix);
                return (
                  <NavLink
                    key={to}
                    to={to}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] px-4 text-[13px] font-semibold transition-colors",
                      isActive
                        ? "bow-nav-active text-white"
                        : "text-ink-secondary hover:bg-surface-raised hover:text-ink",
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4",
                        isActive ? "text-white" : "text-brand",
                      )}
                    />
                    <span>{label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>

          {/* Right: Workspace Mode Switcher + Reset Demo + Env Pill + Theme Toggle */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Workspace mode segmented control */}
            <div
              className="hidden items-center rounded-[9px] border border-border-hairline bg-surface-muted p-0.5 sm:inline-flex"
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
                  "h-7 rounded-[7px] px-3 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed",
                  mode === "real"
                    ? "bg-surface-active text-ink"
                    : "text-ink-muted hover:text-ink",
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
                  "inline-flex h-7 items-center gap-1 rounded-[7px] px-3 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed",
                  mode === "demo"
                    ? "bg-surface-active text-positive"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                <span>演示沙盒</span>
                <FlaskConical className="h-3.5 w-3.5 text-positive" />
              </button>
            </div>

            {/* Reset Demo Button (coral-red pill matching 1-3.jpeg) */}
            {mode === "demo" && (
              <Button
                variant="accent"
                size="sm"
                className="h-8 px-3 text-xs font-semibold"
                disabled={loading || switchingMode}
                onClick={() => void resetDemo()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">重置演示</span>
              </Button>
            )}

            {/* Environment Status Pill with 4-item tooltip */}
            <Tooltip>
              <TooltipTrigger asChild>
                <NavLink
                  to="/settings"
                  className={cn(
                    "hidden h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-colors lg:inline-flex",
                    health === null
                      ? "border-border-control bg-surface-raised text-ink-muted"
                      : envReady
                        ? "border-positive-border bg-positive-soft text-positive hover:bg-positive/25"
                        : "border-warning-border bg-warning-soft text-warning",
                  )}
                >
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      health === null
                        ? "bg-ink-muted"
                        : envReady
                          ? "bg-positive"
                          : "bg-warning",
                    )}
                  />
                  <span>
                    {health === null
                      ? "检测中"
                      : envReady
                        ? "环境就绪"
                        : "环境需检查"}
                  </span>
                </NavLink>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="end">
                {health === null ? (
                  "正在读取后端健康状态"
                ) : (
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-white">
                      {envReady ? "本地导出环境已就绪" : "部分导出依赖需检查"}
                    </div>
                    <div className="text-[#cbd5e1]">
                      ASu 模板资源：{health.asu_assets_ok ? "已就绪" : "缺失"}
                    </div>
                    <div className="text-[#cbd5e1]">
                      导出脚本：{health.asu_scripts_ok ? "已就绪" : "缺失"}
                    </div>
                    <div className="text-[#cbd5e1]">
                      Node 运行时：{health.node_ok ? "已就绪" : "缺失"}
                    </div>
                    <div className="text-[#cbd5e1]">
                      无头浏览器：{health.browser_path ? "已检测到" : "未检测到"}
                    </div>
                  </div>
                )}
              </TooltipContent>
            </Tooltip>

            {/* Dark / Light Theme Switcher */}
            <div
              className="hidden items-center rounded-[8px] border border-border-hairline bg-surface-muted p-0.5 sm:inline-flex"
              role="group"
              aria-label="界面明暗主题切换"
            >
              <button
                type="button"
                aria-label="切换浅色模式"
                aria-pressed={theme === "light"}
                onClick={() => setTheme("light")}
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors cursor-pointer",
                  theme === "light"
                    ? "bg-surface-active text-warning"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                <Sun className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="切换暗夜模式"
                aria-pressed={theme === "dark"}
                onClick={() => setTheme("dark")}
                className={cn(
                  "flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors cursor-pointer",
                  theme === "dark"
                    ? "bg-surface-active text-brand"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                <Moon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Signature 2px luminous gradient ribbon divider */}
        <div className="bow-ribbon-line h-[2px] w-full" aria-hidden="true" />
      </header>

      {/* Global Error Alert Banner */}
      {error && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between border-b border-negative-border bg-negative-soft px-4 py-2 text-xs text-negative"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            aria-label="关闭错误提示"
            onClick={clearError}
            className="rounded p-1 text-negative transition-colors hover:bg-surface-active cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Stage */}
      <main
        className={cn(
          "min-h-0 flex-1",
          isStudioRoute ? "overflow-hidden" : "overflow-y-auto",
        )}
      >
        <Outlet />
      </main>

      {/* Mobile / Narrow Screen Navigation Sheet */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-[280px] p-0">
          <SheetHeader className="border-b border-border-hairline px-5 py-4">
            <div className="flex items-center gap-2.5">
              <BowRibbonIcon className="h-7 w-7" />
              <SheetTitle>Bow简历工作台</SheetTitle>
            </div>
            <SheetDescription>证据驱动的可视化简历编辑器</SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col justify-between p-4">
            <nav className="space-y-1.5" aria-label="移动导航">
              {NAV_ITEMS.map(({ to, label, icon: Icon, matchPrefix }) => {
                const isActive = location.pathname.startsWith(matchPrefix);
                return (
                  <NavLink
                    key={to}
                    to={to}
                    className={cn(
                      "flex h-10 items-center gap-2.5 rounded-[10px] px-3.5 text-sm font-semibold transition-colors",
                      isActive
                        ? "bow-nav-active text-white"
                        : "text-ink-secondary hover:bg-surface-raised hover:text-ink",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                  </NavLink>
                );
              })}
            </nav>

            <div className="space-y-3 border-t border-border-hairline pt-4">
              <div className="text-xs font-medium text-ink-muted">工作区模式</div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant={mode === "real" ? "indigo" : "outline"}
                  size="sm"
                  disabled={switchingMode}
                  onClick={() => void switchMode("real")}
                >
                  真实数据
                </Button>
                <Button
                  variant={mode === "demo" ? "accent" : "outline"}
                  size="sm"
                  disabled={switchingMode}
                  onClick={() => void switchMode("demo")}
                >
                  演示沙盒
                </Button>
              </div>
              {mode === "demo" && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  disabled={loading || switchingMode}
                  onClick={() => void resetDemo()}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>重置演示数据</span>
                </Button>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-ink-muted">界面主题</span>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
                >
                  {theme === "dark" ? (
                    <>
                      <Sun className="h-3.5 w-3.5 text-warning" />
                      <span>切至浅色</span>
                    </>
                  ) : (
                    <>
                      <Moon className="h-3.5 w-3.5 text-brand" />
                      <span>切至暗夜</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
