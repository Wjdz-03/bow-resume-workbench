import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  AlertCircle,
  BookOpenText,
  FileText,
  Menu,
  RotateCcw,
  Settings,
  X,
} from "lucide-react";
import {
  HeaderSlotProvider,
  useHeaderSlots,
} from "@/components/layout/HeaderSlotContext";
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
  { to: "/studio", label: "简历工作室", icon: FileText, matchPrefix: "/studio" },
  { to: "/settings", label: "设置", icon: Settings, matchPrefix: "/settings" },
];

/** Bespoke Bow geometric ribbon emblem for Bow简历工作台 */
function BowLogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-7 w-7", className)}
      aria-hidden="true"
    >
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#185E70" />
      <path
        d="M7.5 10.6C7.5 9.1 9.1 8.2 10.4 9.0L15.4 12.6V19.4L10.4 23.0C9.1 23.8 7.5 22.9 7.5 21.4V10.6Z"
        fill="#FFFFFF"
      />
      <path
        d="M24.5 10.6C24.5 9.1 22.9 8.2 21.6 9.0L16.6 12.6V19.4L21.6 23.0C22.9 23.8 24.5 22.9 24.5 21.4V10.6Z"
        fill="#CFE6EC"
      />
      <rect
        x="13.5"
        y="12.8"
        width="5"
        height="6.4"
        rx="2.1"
        fill="#F4B44E"
        stroke="#185E70"
        strokeWidth="1.2"
      />
    </svg>
  );
}

function AppShellInner() {
  const location = useLocation();
  const slots = useHeaderSlots();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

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
    setMobileNavOpen(false);
  }, [location.pathname]);

  const envReady =
    health !== null &&
    health.asu_assets_ok &&
    health.asu_scripts_ok &&
    health.node_ok &&
    Boolean(health.browser_path);

  const isStudioRoute = location.pathname.startsWith("/studio");
  const currentNav =
    NAV_ITEMS.find((item) => location.pathname.startsWith(item.matchPrefix)) ??
    NAV_ITEMS[1];

  return (
    <div className="flex h-screen w-full overflow-hidden bg-ground text-ink">
      {/* Left Slim Archival Icon Rail (Desktop >= md, flush on stone ground) */}
      <aside
        aria-label="主导航栏"
        className="hidden w-[58px] shrink-0 flex-col items-center justify-between py-2.5 md:flex"
      >
        <div className="flex flex-col items-center gap-4">
          <Tooltip>
            <TooltipTrigger asChild>
              <NavLink
                to="/studio"
                aria-label="Bow简历工作台首页"
                className="flex h-9 w-9 items-center justify-center rounded-[8px] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30"
              >
                <BowLogoMark />
              </NavLink>
            </TooltipTrigger>
            <TooltipContent side="right">Bow简历工作台</TooltipContent>
          </Tooltip>

          <nav className="flex flex-col items-center gap-1.5" aria-label="主导航">
            {NAV_ITEMS.map(({ to, label, icon: Icon, matchPrefix }) => {
              const isActive = location.pathname.startsWith(matchPrefix);
              return (
                <Tooltip key={to}>
                  <TooltipTrigger asChild>
                    <NavLink
                      to={to}
                      aria-label={label}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "relative flex h-9 w-9 items-center justify-center rounded-[8px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30",
                        isActive
                          ? "bg-surface-active text-brand"
                          : "text-ink-muted hover:bg-surface-muted hover:text-ink",
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                    </NavLink>
                  </TooltipTrigger>
                  <TooltipContent side="right">{label}</TooltipContent>
                </Tooltip>
              );
            })}
          </nav>
        </div>

        {/* Bottom environment readiness indicator */}
        <div className="flex flex-col items-center gap-2 pb-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <NavLink
                to="/settings"
                aria-label={
                  health === null
                    ? "正在检测导出环境"
                    : envReady
                      ? "导出环境就绪"
                      : "导出环境需检查"
                }
                className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-surface-muted"
              >
                <span
                  className={cn(
                    "h-2.5 w-2.5 rounded-full ring-2 ring-ground",
                    health === null
                      ? "bg-border-strong"
                      : envReady
                        ? "bg-positive"
                        : "bg-[#b4690e]",
                  )}
                />
              </NavLink>
            </TooltipTrigger>
            <TooltipContent side="right">
              {health === null ? (
                "正在读取后端健康状态"
              ) : (
                <div className="space-y-1 text-xs">
                  <div className="font-medium">
                    {envReady ? "导出环境就绪" : "部分导出环境需检查"}
                  </div>
                  <div className="text-white/80">
                    ASu 模板资源：{health.asu_assets_ok ? "就绪" : "缺失"}
                  </div>
                  <div className="text-white/80">
                    导出脚本：{health.asu_scripts_ok ? "就绪" : "缺失"}
                  </div>
                  <div className="text-white/80">
                    Node 运行时：{health.node_ok ? "就绪" : "缺失"}
                  </div>
                  <div className="text-white/80">
                    无头浏览器：{health.browser_path ? "已检测到" : "未检测到"}
                  </div>
                </div>
              )}
            </TooltipContent>
          </Tooltip>
        </div>
      </aside>

      {/* Main Column: Flush 48px Top Bar + Inset Crisp White Sheet */}
      <div className="flex min-w-0 flex-1 flex-col md:pb-2 md:pr-2">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-3 md:pl-1.5 md:pr-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {/* Mobile / Narrow drawer trigger */}
            <button
              type="button"
              aria-label="打开导航菜单"
              onClick={() => setMobileNavOpen(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-ink-secondary transition-colors hover:bg-surface-active md:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <NavLink
              to="/studio"
              className={cn(
                "flex shrink-0 items-center gap-2 focus-visible:outline-none",
                isStudioRoute && "hidden lg:flex",
              )}
            >
              <BowLogoMark className="h-6 w-6 md:hidden" />
              <span className="text-[14px] font-semibold tracking-tight text-ink">
                Bow简历工作台
              </span>
            </NavLink>

            {!isStudioRoute && (
              <div className="hidden items-center gap-2 sm:flex">
                <span className="text-border-strong" aria-hidden="true">
                  ·
                </span>
                <span className="text-[13px] font-medium text-ink-muted">
                  {currentNav.label}
                </span>
              </div>
            )}

            {/* Studio left slot mounts right into the unified top frame bar */}
            <div
              ref={(el) => slots?.setLeftEl(el)}
              className={cn(
                "min-w-0 flex-1 items-center gap-1.5",
                isStudioRoute ? "flex" : "hidden",
              )}
            />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Workspace mode segmented toggle */}
            <div
              className={cn(
                "items-center rounded-[6px] border border-border-hairline bg-surface-muted p-0.5",
                isStudioRoute ? "hidden xl:inline-flex" : "hidden sm:inline-flex",
              )}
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
                  "h-6 rounded-[4px] px-2.5 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed",
                  mode === "real"
                    ? "bg-white text-ink"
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
                  "h-6 rounded-[4px] px-2.5 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed",
                  mode === "demo"
                    ? "bg-white text-brand"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                演示沙盒
              </button>
            </div>

            {mode === "demo" && !isStudioRoute && (
              <span className="hidden items-center rounded-[4px] border border-border-hairline bg-surface-muted px-2 py-1 text-xs font-medium text-ink-muted lg:inline-flex">
                演示沙盒 · 物理隔离
              </span>
            )}

            {mode === "demo" && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size={isStudioRoute ? "icon-sm" : "xs"}
                    className={cn(
                      "border-border-control bg-white",
                      isStudioRoute ? "hidden h-7 w-7 xl:inline-flex" : "h-7",
                    )}
                    disabled={loading || switchingMode}
                    onClick={() => void resetDemo()}
                    aria-label="重置演示"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {!isStudioRoute && (
                      <span className="hidden sm:inline">重置演示</span>
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>重置演示沙盒数据（与真实数据隔离）</TooltipContent>
              </Tooltip>
            )}

            {/* Studio right slot mounts directly into the unified top bar */}
            <div
              ref={(el) => slots?.setRightEl(el)}
              className={cn(
                "shrink-0 items-center gap-1.5",
                isStudioRoute ? "flex" : "hidden",
              )}
            />
          </div>
        </header>

        {/* Inset White Workspace Sheet (16px radius, 1px hairline edge, zero shadow) */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-border-hairline bg-white md:rounded-[16px] md:border">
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
                className="rounded p-1 text-negative transition-colors hover:bg-white/60 cursor-pointer"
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
      </div>

      {/* Mobile / Narrow Screen Navigation Sheet */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-[280px] p-0">
          <SheetHeader className="border-b border-border-hairline px-5 py-4">
            <div className="flex items-center gap-2.5">
              <BowLogoMark className="h-6 w-6" />
              <SheetTitle>Bow简历工作台</SheetTitle>
            </div>
            <SheetDescription>证据驱动的可视化简历编辑器</SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col justify-between p-4">
            <nav className="space-y-1" aria-label="移动导航">
              {NAV_ITEMS.map(({ to, label, icon: Icon, matchPrefix }) => {
                const isActive = location.pathname.startsWith(matchPrefix);
                return (
                  <NavLink
                    key={to}
                    to={to}
                    className={cn(
                      "flex h-10 items-center gap-2.5 rounded-[8px] px-3 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-surface-active text-ink"
                        : "text-ink-muted hover:bg-surface-raised hover:text-ink",
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4",
                        isActive ? "text-brand" : "text-ink-muted",
                      )}
                    />
                    <span>{label}</span>
                  </NavLink>
                );
              })}
            </nav>

            <div className="space-y-3 border-t border-border-hairline pt-4">
              <div className="text-xs font-medium text-ink-muted">工作区模式</div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant={mode === "real" ? "default" : "outline"}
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
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

export function AppShell() {
  return (
    <HeaderSlotProvider>
      <AppShellInner />
    </HeaderSlotProvider>
  );
}
