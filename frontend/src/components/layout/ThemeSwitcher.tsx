import { useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Palette } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/stores/useThemeStore";
import {
  THEME_REGISTRY,
  getThemeDefinition,
  type ThemeDefinition,
} from "@/themes/manifest";

interface ThemeSwitcherProps {
  variant?: "popover" | "list";
  onSelectAfter?: () => void;
}

function ThemeSwatches({
  swatches,
  size = "md",
}: {
  swatches: ThemeDefinition["swatches"];
  size?: "sm" | "md";
}) {
  const dotCls =
    size === "sm"
      ? "h-2.5 w-2.5 rounded-full ring-1 ring-border-strong/70"
      : "h-3.5 w-3.5 rounded-full ring-1 ring-border-strong/70";

  return (
    <span className="inline-flex items-center -space-x-1" aria-hidden="true">
      <span className={dotCls} style={{ backgroundColor: swatches[0] }} />
      <span className={dotCls} style={{ backgroundColor: swatches[2] }} />
      <span className={dotCls} style={{ backgroundColor: swatches[3] }} />
    </span>
  );
}

export function ThemeSwitcher({
  variant = "popover",
  onSelectAfter,
}: ThemeSwitcherProps) {
  const [open, setOpen] = useState(false);
  const themeId = useThemeStore((s) => s.themeId);
  const setTheme = useThemeStore((s) => s.setTheme);
  const activeTheme = getThemeDefinition(themeId);

  const handleSelect = (id: ThemeDefinition["id"]) => {
    setTheme(id);
    setOpen(false);
    onSelectAfter?.();
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;

    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
    );
    if (buttons.length === 0) return;

    event.preventDefault();
    const currentIndex = buttons.findIndex((btn) => btn === document.activeElement);
    let nextIndex = 0;

    if (event.key === "ArrowDown") {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % buttons.length;
    } else if (event.key === "ArrowUp") {
      nextIndex =
        currentIndex <= 0 ? buttons.length - 1 : currentIndex - 1;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = buttons.length - 1;
    }

    buttons[nextIndex]?.focus();
  };

  if (variant === "list") {
    return (
      <div className="space-y-1.5" role="group" aria-label="选择界面主题">
        {THEME_REGISTRY.map((item) => {
          const active = item.id === themeId;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelect(item.id)}
              className={cn(
                "flex w-full items-center justify-between gap-2.5 rounded-[9px] border px-3 py-2 text-left transition-colors cursor-pointer",
                active
                  ? "border-brand-border bg-brand-soft text-ink"
                  : "border-border-hairline bg-surface-raised text-ink-secondary hover:border-border-control hover:bg-surface-active hover:text-ink",
              )}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <ThemeSwatches swatches={item.swatches} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <span className="truncate">{item.name}</span>
                    {item.badge && (
                      <span className="rounded-full border border-border-control bg-surface px-1.5 py-0.5 text-[10px] font-medium leading-none text-ink-muted">
                        {item.badge}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {active && <Check className="h-3.5 w-3.5 shrink-0 text-brand" />}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="切换界面主题"
          title={`当前主题：${activeTheme.name}`}
          className="inline-flex h-8 shrink-0 items-center gap-2 rounded-[9px] border border-border-hairline bg-surface-muted px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-border-control hover:bg-surface-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 cursor-pointer"
        >
          <ThemeSwatches swatches={activeTheme.swatches} size="sm" />
          <span className="hidden whitespace-nowrap xl:inline">
            {activeTheme.shortName}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-[292px] p-2">
        <div className="mb-1.5 flex items-center justify-between border-b border-border-hairline px-2 pb-2 pt-1">
          <div className="flex items-center gap-1.5">
            <Palette className="h-3.5 w-3.5 text-brand" />
            <span className="text-xs font-semibold text-ink">界面主题</span>
          </div>
          <span className="text-[11px] text-ink-muted">即时切换 · 自动记忆</span>
        </div>

        <div
          className="space-y-1"
          role="group"
          aria-label="可用主题列表"
          onKeyDown={handleMenuKeyDown}
        >
          {THEME_REGISTRY.map((item) => {
            const active = item.id === themeId;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelect(item.id)}
                className={cn(
                  "flex w-full items-start gap-2.5 rounded-[8px] border px-2.5 py-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                  active
                    ? "border-brand-border bg-brand-soft"
                    : "border-transparent hover:border-border-hairline hover:bg-surface-raised",
                )}
              >
                <div
                  className="mt-0.5 flex h-8 w-10 shrink-0 flex-col overflow-hidden rounded-[6px] border border-black/15"
                  aria-hidden="true"
                >
                  <div
                    className="h-2.5 w-full"
                    style={{ backgroundColor: item.swatches[1] }}
                  />
                  <div
                    className="flex flex-1 items-center justify-between px-1"
                    style={{ backgroundColor: item.swatches[0] }}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: item.swatches[2] }}
                    />
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: item.swatches[3] }}
                    />
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold text-ink">
                      {item.name}
                    </span>
                    {item.badge && (
                      <span className="rounded-full border border-border-control bg-surface px-1.5 py-0.5 text-[10px] font-medium leading-none text-ink-muted">
                        {item.badge}
                      </span>
                    )}
                    <span className="text-[10px] text-ink-faint">
                      {item.colorScheme === "dark" ? "暗色" : "浅色"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                    {item.description}
                  </p>
                </div>

                <span className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center">
                  {active && <Check className="h-4 w-4 text-brand" />}
                </span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
