import { Check, LayoutTemplate } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { TemplateMeta } from "@/types/api";

interface TemplatePickerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: TemplateMeta[];
  activeTemplateId: string;
  onSelect: (templateId: string) => void;
}

const CATEGORY_ORDER = [
  "ASu 默认",
  "单页极简",
  "侧栏",
  "双页单栏",
  "双栏双页",
  "学术作品集",
];

function pageBadgeLabel(pages: TemplateMeta["default_pages"]): string {
  if (pages === "two-page") return "双页";
  if (pages === "one-page") return "单页";
  return "自适应";
}

function LayoutThumbnail({ meta }: { meta: TemplateMeta }) {
  if (meta.layout_mode === "sidebar") {
    return (
      <div className="flex h-20 w-full overflow-hidden rounded border border-slate-200 bg-white">
        <div className="flex w-[32%] flex-col gap-1 bg-slate-100 p-1.5">
          <div className="h-3 w-3 rounded-full bg-slate-300" />
          <div className="h-1.5 w-full rounded bg-slate-300/80" />
          <div className="h-1 w-4/5 rounded bg-slate-300/60" />
          <div className="mt-1 h-1 w-full rounded bg-slate-300/60" />
          <div className="h-1 w-3/4 rounded bg-slate-300/60" />
        </div>
        <div className="flex flex-1 flex-col gap-1.5 p-2">
          <div className="h-2 w-2/5 rounded bg-slate-700/70" />
          <div className="h-1 w-full rounded bg-slate-200" />
          <div className="h-1 w-5/6 rounded bg-slate-200" />
          <div className="mt-1 h-1.5 w-1/3 rounded bg-brand/50" />
          <div className="h-1 w-full rounded bg-slate-200" />
          <div className="h-1 w-4/5 rounded bg-slate-200" />
        </div>
      </div>
    );
  }

  if (meta.layout_mode === "two-column") {
    return (
      <div className="flex h-20 w-full flex-col gap-1.5 overflow-hidden rounded border border-slate-200 bg-white p-2">
        <div className="flex items-center justify-between border-b border-slate-200 pb-1">
          <div className="h-2 w-1/3 rounded bg-slate-700/75" />
          <div className="h-1.5 w-1/4 rounded bg-brand/45" />
        </div>
        <div className="grid flex-1 grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <div className="h-1.5 w-1/2 rounded bg-brand/50" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
            <div className="h-1 w-11/12 rounded bg-slate-200" />
          </div>
          <div className="flex flex-col gap-1">
            <div className="h-1.5 w-1/2 rounded bg-brand/50" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-3/4 rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      </div>
    );
  }

  const isTopBanner = meta.body_classes.includes("variant-top-banner");
  const isCentered = meta.body_classes.includes("variant-centered");
  const isAsu = meta.layout_mode === "asu-single";

  return (
    <div className="flex h-20 w-full flex-col gap-1.5 overflow-hidden rounded border border-slate-200 bg-white p-2">
      <div
        className={cn(
          "flex flex-col gap-1 pb-1",
          isTopBanner && "-mx-2 -mt-2 bg-slate-800 px-2 py-1.5",
          isCentered && "items-center",
          !isTopBanner && "border-b border-slate-200",
        )}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <div
            className={cn(
              "flex flex-col gap-1",
              isCentered ? "w-full items-center" : "flex-1",
            )}
          >
            <div
              className={cn(
                "h-2 w-1/3 rounded",
                isTopBanner ? "bg-white/90" : "bg-slate-800/80",
              )}
            />
            <div
              className={cn(
                "h-1 w-3/5 rounded",
                isTopBanner ? "bg-white/50" : "bg-slate-300",
              )}
            />
          </div>
          {isAsu && (
            <div className="h-5 w-4 shrink-0 rounded-[2px] border border-brand-border bg-brand-soft" />
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <div className="h-1.5 w-1/4 rounded bg-brand/60" />
          <div className="h-px flex-1 bg-brand/20" />
        </div>
        <div className="h-1 w-full rounded bg-slate-200" />
        <div className="h-1 w-11/12 rounded bg-slate-200" />
        <div className="mt-0.5 flex items-center gap-1">
          <div className="h-1.5 w-1/4 rounded bg-brand/60" />
          <div className="h-px flex-1 bg-brand/20" />
        </div>
        <div className="h-1 w-5/6 rounded bg-slate-200" />
      </div>
    </div>
  );
}

export function TemplatePickerModal({
  open,
  onOpenChange,
  templates,
  activeTemplateId,
  onSelect,
}: TemplatePickerModalProps) {
  const grouped = new Map<string, TemplateMeta[]>();
  for (const cat of CATEGORY_ORDER) {
    grouped.set(cat, []);
  }
  for (const tpl of templates) {
    const bucket = grouped.get(tpl.category) ?? [];
    bucket.push(tpl);
    grouped.set(tpl.category, bucket);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-slate-200 px-6 py-4">
          <DialogTitle className="flex items-center gap-2">
            <LayoutTemplate className="h-4 w-4 text-brand" />
            <span>选择简历模板（共 {templates.length} 款 HTML 版式）</span>
          </DialogTitle>
          <DialogDescription>
            切换模板只改变排版外观，保留全部事实内容与 Claim 证据绑定。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {Array.from(grouped.entries()).map(([category, items]) => {
            if (items.length === 0) return null;
            return (
              <section key={category} className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold tracking-wide text-slate-700">
                    {category}
                  </h3>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {items.length}
                  </span>
                  <div className="h-px flex-1 bg-slate-100" />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((meta) => {
                    const isActive = meta.id === activeTemplateId;
                    return (
                      <button
                        key={meta.id}
                        type="button"
                        onClick={() => {
                          onSelect(meta.id);
                          onOpenChange(false);
                        }}
                        className={cn(
                          "group relative flex flex-col gap-2.5 rounded-lg border p-3 text-left transition-all cursor-pointer",
                          isActive
                            ? "border-brand bg-brand-soft/40 ring-2 ring-brand/20"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60",
                        )}
                      >
                        <div className="relative">
                          <LayoutThumbnail meta={meta} />
                          {isActive && (
                            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-brand text-white shadow-xs">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold leading-snug text-slate-900">
                              {meta.name}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge
                              variant={
                                meta.default_pages === "two-page"
                                  ? "secondary"
                                  : meta.default_pages === "one-page"
                                    ? "outline"
                                    : "brand"
                              }
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {pageBadgeLabel(meta.default_pages)}
                            </Badge>
                            {meta.english_subtitles && (
                              <Badge
                                variant="muted"
                                className="px-1.5 py-0 text-[10px]"
                              >
                                双语
                              </Badge>
                            )}
                          </div>
                          {meta.description && (
                            <p className="line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                              {meta.description}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
