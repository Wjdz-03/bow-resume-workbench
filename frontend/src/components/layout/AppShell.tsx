import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  AlertCircle,
  BookOpenText,
  BriefcaseBusiness,
  FlaskConical,
  Menu,
  MessageSquareCode,
  PanelLeft,
  RotateCcw,
  Settings,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import { BowRibbonIcon } from "@/components/ui/bow-icon";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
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

export const SIDEBAR_STORAGE_KEY = "bow-sidebar-collapsed";

interface NavItemDef {
  to: string;
  label: string;
  icon: typeof BookOpenText;
  matchPrefix: string;
}

interface NavGroupDef {
  title: string;
  items: readonly NavItemDef[];
}

const NAV_GROUPS: readonly NavGroupDef[] = [
  {
    title: "准备与构建",
    items: [
      { to: "/ledger", label: "事实账本", icon: BookOpenText, matchPrefix: "/ledger" },
      { to: "/matches", label: "JD 匹配", icon: Target, matchPrefix: "/matches" },
      { to: "/studio", label: "简历工作室", icon: Sparkles, matchPrefix: "/studio" },
    ],
  },
  {
    title: "实战与决策",
    items: [
      {
        to: "/interview",
        label: "面试追问",
        icon: MessageSquareCode,
        matchPrefix: "/interview",
      },
      {
        to: "/tracker",
        label: "投递与 Offer",
        icon: BriefcaseBusiness,
        matchPrefix: "/tracker",
      },
    ],
  },
  {
    title: "系统",
    items: [
      { to: "/settings", label: "设置", icon: Settings, matchPrefix: "/settings" },
    ],
  },
] as const;

const ALL_NAV_ITEMS: readonly NavItemDef[] = NAV_GROUPS.flatMap((g) => g.items);

function getRouteTitle(pathname: string): string {
  const hit = ALL_NAV_ITEMS.find((item) => pathname.startsWith(item.matchPrefix));
  return hit ? hit.label : "简历工作室";
}

function readSidebarCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function persistSidebarCollapsed(collapsed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "true" : "false");
  } catch {
    // Ignore storage write errors
  }
}

function SidebarNavGroups({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3" aria-label="主导航">
      {NAV_GROUPS.map((group) => (
        <div key={group.title} className="space-y-1">
          <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-ink-muted">
            {group.title}
          </div>
          {group.items.map(({ to, label, icon: Icon, matchPrefix }) => {
            const isActive = pathname.startsWith(matchPrefix);
            return (
              <NavLink
                key={to}
                to={to}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
                  isActive
                    ? "bow-nav-active"
                    : "font-medium text-ink-secondary hover:bg-surface-muted/80 hover:text-ink",
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    isActive ? "text-accent-text" : "text-ink-muted",
                  )}
                />
                <span className="truncate">{label}</span>
              </NavLink>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function AppShell() {
  const location = useLocation();
  const [dockedCollapsed, setDockedCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [studioOverlayOpen, setStudioOverlayOpen] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);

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
    setStudioOverlayOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!studioOverlayOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setStudioOverlayOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [studioOverlayOpen]);

  const envReady =
    health !== null &&
    health.asu_assets_ok &&
    health.asu_scripts_ok &&
    health.node_ok &&
    Boolean(health.browser_path);

  const isStudioRoute = location.pathname.startsWith("/studio");
  const currentTitle = getRouteTitle(location.pathname);

  const handleDesktopSidebarToggle = () => {
    if (isStudioRoute) {
      setStudioOverlayOpen((prev) => !prev);
      return;
    }
    setDockedCollapsed((prev) => {
      const next = !prev;
      persistSidebarCollapsed(next);
      return next;
    });
  };

  return (
    <div className="bow-stage-bg flex h-screen w-full overflow-hidden text-ink">
      {/* Docked macOS Liquid Glass Sidebar (desktop >= lg, non-Studio routes only) */}
      {!isStudioRoute && !dockedCollapsed && (
        <aside
          aria-label="主导航侧边栏"
          className="bow-glass hidden w-[232px] shrink-0 flex-col border-r lg:flex"
        >
          <div className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-border-hairline px-4">
            <NavLink
              to="/studio"
              aria-label="Bow简历工作台首页"
              className="flex min-w-0 items-center gap-2.5 rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
            >
              <BowRibbonIcon className="h-7 w-7" />
              <span className="truncate text-[15px] font-semibold tracking-tight text-ink">
                Bow简历工作台
              </span>
            </NavLink>
          </div>
          <SidebarNavGroups pathname={location.pathname} />
        </aside>
      )}

      {/* Main Column: Slim Liquid Glass Toolbar + Content Stage */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="bow-glass relative z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 border-b px-4">
          {/* Leading: Sidebar Toggle + Current View Title + Subtle Env Dot */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="打开导航菜单"
              onClick={() => setMobileNavOpen(true)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-label="切换导航侧边栏"
              aria-expanded={
                isStudioRoute ? studioOverlayOpen : !dockedCollapsed
              }
              title={
                isStudioRoute
                  ? "呼出工作台导航"
                  : dockedCollapsed
                    ? "展开侧边栏"
                    : "折叠侧边栏"
              }
              onClick={handleDesktopSidebarToggle}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 lg:inline-flex cursor-pointer"
            >
              <PanelLeft className="h-4 w-4" />
            </button>

            <span className="truncate text-[15px] font-semibold tracking-tight text-ink">
              {currentTitle}
            </span>

            <Tooltip>
              <TooltipTrigger asChild>
                <NavLink
                  to="/settings"
                  className={cn(
                    "hidden h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors md:inline-flex",
                    health === null
                      ? "border-border-hairline bg-surface-muted text-ink-muted"
                      : envReady
                        ? "border-positive-border bg-positive-soft text-positive"
                        : "border-warning-border bg-warning-soft text-warning",
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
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
              <TooltipContent side="bottom" align="start">
                {health === null ? (
                  "正在读取后端健康状态"
                ) : (
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-tooltip-ink">
                      {envReady ? "本地导出环境已就绪" : "部分导出依赖需检查"}
                    </div>
                    <div className="text-tooltip-muted">
                      ASu 模板资源：{health.asu_assets_ok ? "已就绪" : "缺失"}
                    </div>
                    <div className="text-tooltip-muted">
                      导出脚本：{health.asu_scripts_ok ? "已就绪" : "缺失"}
                    </div>
                    <div className="text-tooltip-muted">
                      Node 运行时：{health.node_ok ? "已就绪" : "缺失"}
                    </div>
                    <div className="text-tooltip-muted">
                      无头浏览器：{health.browser_path ? "已检测到" : "未检测到"}
                    </div>
                  </div>
                )}
              </TooltipContent>
            </Tooltip>
          </div>

          {/* Trailing: Workspace Mode Segmented Control + Restrained Reset + Theme Switcher */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden sm:inline-flex">
              <SegmentedControl
                ariaLabel="工作区模式切换"
                value={mode}
                disabled={switchingMode}
                onValueChange={(next) => void switchMode(next)}
                options={[
                  { value: "real", label: "真实数据" },
                  {
                    value: "demo",
                    label: "演示沙盒",
                    icon: <FlaskConical className="h-3.5 w-3.5 text-positive" />,
                  },
                ]}
              />
            </div>

            {mode === "demo" && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs"
                disabled={loading || switchingMode}
                onClick={() => void resetDemo()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">重置演示</span>
              </Button>
            )}

            <ThemeSwitcher variant="popover" />
          </div>
        </header>

        {/* Global Error Banner */}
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
              className="rounded-[6px] p-1 text-negative transition-colors hover:bg-surface/60 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Content Stage */}
        <main
          className={cn(
            "min-h-0 flex-1",
            isStudioRoute ? "overflow-hidden" : "overflow-y-auto",
          )}
        >
          <Outlet />
        </main>
      </div>

      {/* Ephemeral Liquid Glass Floating Sidebar Overlay on /studio (never squeezes PanelGroup) */}
      {isStudioRoute && studioOverlayOpen && (
        <div className="fixed inset-0 z-40 hidden lg:block">
          <div
            aria-hidden="true"
            onClick={() => setStudioOverlayOpen(false)}
            className="fixed inset-0 bg-[var(--bow-overlay)]"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="工作台导航"
            className="bow-glass bow-glass-float elevation-float fixed inset-y-2.5 left-2.5 z-50 flex w-[248px] flex-col rounded-[16px] border"
          >
            <div className="flex h-[50px] shrink-0 items-center justify-between border-b border-border-hairline px-4">
              <NavLink
                to="/studio"
                onClick={() => setStudioOverlayOpen(false)}
                className="flex items-center gap-2.5"
              >
                <BowRibbonIcon className="h-7 w-7" />
                <span className="text-[15px] font-semibold tracking-tight text-ink">
                  Bow简历工作台
                </span>
              </NavLink>
              <button
                type="button"
                aria-label="关闭导航"
                onClick={() => setStudioOverlayOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-muted/80 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <SidebarNavGroups
              pathname={location.pathname}
              onNavigate={() => setStudioOverlayOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Narrow Screen Navigation Drawer */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-[280px] p-0">
          <SheetHeader className="border-b border-border-hairline px-5 py-4">
            <div className="flex items-center gap-2.5">
              <BowRibbonIcon className="h-7 w-7" />
              <SheetTitle>Bow简历工作台</SheetTitle>
            </div>
            <SheetDescription>证据驱动的可视化简历工作台</SheetDescription>
          </SheetHeader>

          <div className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto">
            <SidebarNavGroups
              pathname={location.pathname}
              onNavigate={() => setMobileNavOpen(false)}
            />

            <div className="space-y-3 border-t border-border-hairline p-4">
              <div className="text-xs font-medium text-ink-muted">工作区模式</div>
              <SegmentedControl
                ariaLabel="移动端工作区模式切换"
                value={mode}
                disabled={switchingMode}
                onValueChange={(next) => void switchMode(next)}
                className="w-full justify-between"
                options={[
                  { value: "real", label: "真实数据" },
                  { value: "demo", label: "演示沙盒" },
                ]}
              />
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
              <div className="space-y-2 pt-1">
                <div className="text-xs font-medium text-ink-muted">界面主题</div>
                <ThemeSwitcher
                  variant="list"
                  onSelectAfter={() => setMobileNavOpen(false)}
                />
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
