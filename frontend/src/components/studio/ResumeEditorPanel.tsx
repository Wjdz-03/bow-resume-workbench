import { useMemo, useRef, useState } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Award,
  Briefcase,
  GripVertical,
  ImagePlus,
  LayoutGrid,
  Link2,
  Loader2,
  Plus,
  ShieldCheck,
  Target,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import {
  ALL_SECTIONS,
  AUDIENCE_LABELS,
  generateNodeId,
  SECTION_LABELS,
  type ResumeSectionKey,
} from "@/lib/previewProtocol";
import { cn } from "@/lib/utils";
import type {
  AudienceType,
  BulletItem,
  CanonicalResumeContent,
  ClaimRecord,
  EducationItem,
  ExperienceItem,
  JobMatchRecord,
  ProjectItem,
  ResumeRecord,
  SubProjectItem,
  TemplateMeta,
  VerificationStatus,
} from "@/types/api";

interface ResumeEditorPanelProps {
  resume: ResumeRecord;
  claims: ClaimRecord[];
  activeTemplateMeta: TemplateMeta | undefined;
  pairedResumeTitle?: string | null;
  linkedMatch?: JobMatchRecord | null;
  onNavigateToMatch?: (matchId: string) => void;
  onUpdateMeta: (patch: {
    title?: string;
    target_role?: string;
    audience?: AudienceType;
    paired_resume_id?: string | null;
  }) => void;
  onUpdateContent: (
    updater: (prev: CanonicalResumeContent) => CanonicalResumeContent,
    options?: { recordUndo?: boolean; immediate?: boolean },
  ) => void;
}

const CLAIM_BADGE_VARIANT: Record<VerificationStatus, BadgeProps["variant"]> = {
  已确认: "success",
  待确认: "warning",
  已过期: "muted",
  不采用: "danger",
};

function SortableItem({
  id,
  children,
  className,
}: {
  id: string;
  children: (
    handleProps: React.HTMLAttributes<HTMLButtonElement>,
  ) => React.ReactNode;
  className?: string;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={cn(isDragging && "elevation-float z-20 opacity-90", className)}
    >
      {children({ ...attributes, ...listeners })}
    </div>
  );
}

function ClaimBindingButton({
  claimId,
  claims,
  onBind,
  onApplyWording,
}: {
  claimId?: string | null;
  claims: ClaimRecord[];
  onBind: (nextClaimId: string | null) => void;
  onApplyWording?: (wording: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const claim = useMemo(
    () => (claimId ? claims.find((c) => c.id === claimId) : undefined),
    [claimId, claims],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return claims;
    return claims.filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        c.source_fact.toLowerCase().includes(q) ||
        c.candidate_wording.toLowerCase().includes(q),
    );
  }, [claims, query]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-0.5 py-0.5 text-[11px] transition-opacity hover:opacity-85 cursor-pointer"
          title="绑定或查看 Claim 证据"
        >
          {claim ? (
            <Badge
              variant={CLAIM_BADGE_VARIANT[claim.verification_status]}
              className="px-2 py-0 text-[11px]"
            >
              <ShieldCheck className="h-3 w-3" />
              <span className="font-mono">{claim.id}</span>
              <span>· {claim.verification_status}</span>
            </Badge>
          ) : claimId ? (
            <Badge variant="danger" className="px-2 py-0 text-[11px]">
              缺失 {claimId}
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="px-2 py-0 text-[11px] text-ink-muted"
            >
              未绑定
            </Badge>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2.5 p-3" align="start">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-ink">
            绑定 Claim 证据
          </span>
          {claimId && (
            <button
              type="button"
              onClick={() => {
                onBind(null);
                setOpen(false);
              }}
              className="text-xs text-negative hover:underline cursor-pointer"
            >
              解除绑定
            </button>
          )}
        </div>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索编号或事实..."
          className="h-8 text-[13px]"
        />
        <div className="max-h-48 space-y-1.5 overflow-y-auto">
          {filtered.map((item) => (
            <div
              key={item.id}
              className={cn(
                "rounded-[8px] border p-2.5 text-xs transition-colors",
                item.id === claimId
                  ? "border-brand-border bg-brand-soft"
                  : "border-border-hairline bg-surface-raised hover:bg-surface-active",
              )}
            >
              <button
                type="button"
                onClick={() => {
                  onBind(item.id);
                  setOpen(false);
                }}
                className="w-full text-left cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-brand">
                    {item.id}
                  </span>
                  <Badge
                    variant={CLAIM_BADGE_VARIANT[item.verification_status]}
                    className="px-1.5 py-0 text-[11px]"
                  >
                    {item.verification_status}
                  </Badge>
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                  {item.source_fact}
                </p>
              </button>
              {onApplyWording && item.candidate_wording && (
                <button
                  type="button"
                  onClick={() => {
                    onBind(item.id);
                    onApplyWording(item.candidate_wording);
                    setOpen(false);
                  }}
                  className="mt-1.5 text-[11px] font-medium text-brand hover:underline cursor-pointer"
                >
                  绑定并填入推荐表述
                </button>
              )}
            </div>
          ))}
          {filtered.length === 0 && (
            <p className="py-3 text-center text-xs text-ink-muted">
              暂无匹配的 Claim
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function BulletListEditor({
  bullets,
  claims,
  onChange,
}: {
  bullets: BulletItem[];
  claims: ClaimRecord[];
  onChange: (next: BulletItem[]) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = bullets.findIndex((b) => b.id === active.id);
    const newIndex = bullets.findIndex((b) => b.id === over.id);
    if (oldIndex >= 0 && newIndex >= 0) {
      onChange(arrayMove(bullets, oldIndex, newIndex));
    }
  };

  return (
    <div className="space-y-2">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={bullets.map((b) => b.id)}
          strategy={verticalListSortingStrategy}
        >
          {bullets.map((bullet) => (
            <SortableItem
              key={bullet.id}
              id={bullet.id}
              className="rounded-[9px] border border-border-hairline bg-surface-raised/70 p-2.5"
            >
              {(handleProps) => (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="拖拽排序要点"
                      className="cursor-grab text-ink-muted hover:text-ink active:cursor-grabbing"
                      {...handleProps}
                    >
                      <GripVertical className="h-3.5 w-3.5" />
                    </button>
                    <Input
                      value={bullet.label}
                      onChange={(e) =>
                        onChange(
                          bullets.map((b) =>
                            b.id === bullet.id
                              ? { ...b, label: e.target.value }
                              : b,
                          ),
                        )
                      }
                      placeholder="加粗标签"
                      className="h-8 w-28 shrink-0 px-2.5 text-xs font-medium"
                    />
                    <button
                      type="button"
                      title="切换缩进层级 (L0/L1/L2)"
                      onClick={() =>
                        onChange(
                          bullets.map((b) =>
                            b.id === bullet.id
                              ? { ...b, level: (b.level + 1) % 3 }
                              : b,
                          ),
                        )
                      }
                      className="rounded-[6px] border border-border-control bg-surface-muted px-1.5 py-1 font-mono text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand hover:text-accent-text cursor-pointer"
                    >
                      L{bullet.level}
                    </button>
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <ClaimBindingButton
                        claimId={bullet.claim_id}
                        claims={claims}
                        onBind={(nextClaimId) =>
                          onChange(
                            bullets.map((b) =>
                              b.id === bullet.id
                                ? { ...b, claim_id: nextClaimId }
                                : b,
                            ),
                          )
                        }
                        onApplyWording={(wording) =>
                          onChange(
                            bullets.map((b) =>
                              b.id === bullet.id ? { ...b, text: wording } : b,
                            ),
                          )
                        }
                      />
                    </div>
                    <button
                      type="button"
                      aria-label="删除要点"
                      onClick={() =>
                        onChange(bullets.filter((b) => b.id !== bullet.id))
                      }
                      className="rounded-[6px] p-1 text-ink-muted transition-colors hover:bg-negative-soft hover:text-negative cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <Textarea
                    value={bullet.text}
                    onChange={(e) =>
                      onChange(
                        bullets.map((b) =>
                          b.id === bullet.id
                            ? { ...b, text: e.target.value }
                            : b,
                        ),
                      )
                    }
                    placeholder="支持 **加粗**、`代码`、[文案](https://链接)"
                    className="min-h-[60px] px-2.5 py-2 text-[13px] leading-relaxed"
                  />
                </div>
              )}
            </SortableItem>
          ))}
        </SortableContext>
      </DndContext>

      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="text-accent-text hover:bg-brand-soft"
        onClick={() =>
          onChange([
            ...bullets,
            {
              id: generateNodeId("b"),
              label: "",
              text: "",
              level: 0,
              claim_id: null,
            },
          ])
        }
      >
        <Plus className="h-3.5 w-3.5" />
        <span>添加要点</span>
      </Button>
    </div>
  );
}

function SimpleItemsSectionEditor({
  title,
  items,
  claims,
  prefix,
  onChange,
}: {
  title: string;
  items: Array<{
    id: string;
    label: string;
    text: string;
    claim_id?: string | null;
  }>;
  claims: ClaimRecord[];
  prefix: string;
  onChange: (
    next: Array<{
      id: string;
      label: string;
      text: string;
      claim_id?: string | null;
    }>,
  ) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = items.findIndex((i) => i.id === active.id);
    const newIndex = items.findIndex((i) => i.id === over.id);
    if (oldIndex >= 0 && newIndex >= 0) {
      onChange(arrayMove(items, oldIndex, newIndex));
    }
  };

  return (
    <section className="space-y-3 border-b border-border-hairline pb-5 last:border-b-0 last:pb-0">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() =>
            onChange([
              ...items,
              { id: generateNodeId(prefix), label: "", text: "", claim_id: null },
            ])
          }
        >
          <Plus className="h-3 w-3" />
          <span>新增</span>
        </Button>
      </div>

      {items.length === 0 ? (
        <p className="rounded-[8px] border border-dashed border-border-control bg-surface-muted/60 py-5 text-center text-xs text-ink-muted">
          暂无条目
        </p>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={items.map((i) => i.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-2">
              {items.map((item) => (
                <SortableItem
                  key={item.id}
                  id={item.id}
                  className="rounded-[9px] border border-border-hairline bg-surface-raised/70 p-2.5"
                >
                  {(handleProps) => (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label="拖拽排序"
                          className="cursor-grab text-ink-muted hover:text-ink"
                          {...handleProps}
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </button>
                        <Input
                          value={item.label}
                          onChange={(e) =>
                            onChange(
                              items.map((x) =>
                                x.id === item.id
                                  ? { ...x, label: e.target.value }
                                  : x,
                              ),
                            )
                          }
                          placeholder="分类标签（可选）"
                          className="h-8 w-32 shrink-0 px-2.5 text-xs font-medium"
                        />
                        <div className="min-w-0 flex-1 overflow-hidden">
                          <ClaimBindingButton
                            claimId={item.claim_id}
                            claims={claims}
                            onBind={(nextClaimId) =>
                              onChange(
                                items.map((x) =>
                                  x.id === item.id
                                    ? { ...x, claim_id: nextClaimId }
                                    : x,
                                ),
                              )
                            }
                          />
                        </div>
                        <button
                          type="button"
                          aria-label="删除条目"
                          onClick={() =>
                            onChange(items.filter((x) => x.id !== item.id))
                          }
                          className="rounded-[6px] p-1 text-ink-muted transition-colors hover:bg-negative-soft hover:text-negative cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <Textarea
                        value={item.text}
                        onChange={(e) =>
                          onChange(
                            items.map((x) =>
                              x.id === item.id
                                ? { ...x, text: e.target.value }
                                : x,
                            ),
                          )
                        }
                        placeholder="内容描述..."
                        className="min-h-[56px] px-2.5 py-1.5 text-[13px]"
                      />
                    </div>
                  )}
                </SortableItem>
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </section>
  );
}

export function ResumeEditorPanel({
  resume,
  claims,
  activeTemplateMeta,
  pairedResumeTitle,
  linkedMatch,
  onNavigateToMatch,
  onUpdateMeta,
  onUpdateContent,
}: ResumeEditorPanelProps) {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const content = resume.content;
  const profile = content.profile;
  const templateSettings = content.template;

  // Ensure section_order includes all 6 canonical sections so user can toggle/reorder any of them.
  const fullSectionOrder = useMemo(() => {
    const existing = templateSettings.section_order.filter((s) =>
      (ALL_SECTIONS as readonly string[]).includes(s),
    ) as ResumeSectionKey[];
    const missing = ALL_SECTIONS.filter((s) => !existing.includes(s));
    return [...existing, ...missing];
  }, [templateSettings.section_order]);

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingPhoto(true);
    setPhotoError(null);
    try {
      const uploaded = await api.uploadMedia(file);
      onUpdateContent(
        (prev) => ({
          ...prev,
          profile: {
            ...prev.profile,
            photo: uploaded.rel_path,
          },
        }),
        { immediate: true },
      );
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "上传证件照失败");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const toggleInList = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const handleSectionDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = fullSectionOrder.indexOf(active.id as ResumeSectionKey);
    const newIndex = fullSectionOrder.indexOf(over.id as ResumeSectionKey);
    if (oldIndex >= 0 && newIndex >= 0) {
      onUpdateContent(
        (prev) => ({
          ...prev,
          template: {
            ...prev.template,
            section_order: arrayMove(fullSectionOrder, oldIndex, newIndex),
          },
        }),
        { immediate: true },
      );
    }
  };

  const handleEntryDragEnd = <T extends { id: string }>(
    section: "education" | "experience" | "projects",
    list: T[],
    event: DragEndEvent,
  ) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = list.findIndex((item) => item.id === active.id);
    const newIndex = list.findIndex((item) => item.id === over.id);
    if (oldIndex >= 0 && newIndex >= 0) {
      onUpdateContent((prev) => ({
        ...prev,
        [section]: arrayMove(list, oldIndex, newIndex),
      }));
    }
  };

  const updateEdu = (id: string, patch: Partial<EducationItem>) => {
    onUpdateContent((prev) => ({
      ...prev,
      education: prev.education.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  };

  const updateExp = (id: string, patch: Partial<ExperienceItem>) => {
    onUpdateContent((prev) => ({
      ...prev,
      experience: prev.experience.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  };

  const updateSubProj = (
    expId: string,
    subId: string,
    patch: Partial<SubProjectItem>,
  ) => {
    onUpdateContent((prev) => ({
      ...prev,
      experience: prev.experience.map((exp) =>
        exp.id === expId
          ? {
              ...exp,
              sub_projects: exp.sub_projects.map((sp) =>
                sp.id === subId ? { ...sp, ...patch } : sp,
              ),
            }
          : exp,
      ),
    }));
  };

  const updateProj = (id: string, patch: Partial<ProjectItem>) => {
    onUpdateContent((prev) => ({
      ...prev,
      projects: prev.projects.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  };

  const photoPreviewSrc = (() => {
    const raw = profile.photo?.trim();
    if (!raw) return "";
    if (
      raw.startsWith("http") ||
      raw.startsWith("data:") ||
      raw.startsWith("/")
    ) {
      return raw;
    }
    const normalized = raw
      .replace(/\\/g, "/")
      .replace(/^(?:\.\.\/|\.\/)+/, "");
    if (!normalized) return "";
    if (normalized.startsWith("media/")) {
      return `/api/media/${normalized.slice("media/".length)}`;
    }
    return `/api/assets/asu/${normalized}`;
  })();

  const isSidebarTemplate = activeTemplateMeta?.layout_mode === "sidebar";

  // Compute JD-matched confirmed Claims not yet referenced in this resume.
  const recommendedClaims = useMemo(() => {
    if (!linkedMatch) return [];
    const used = new Set<string>();
    for (const e of content.education) {
      for (const b of e.bullets) if (b.claim_id) used.add(b.claim_id);
    }
    for (const e of content.experience) {
      for (const b of e.bullets) if (b.claim_id) used.add(b.claim_id);
      for (const sp of e.sub_projects) {
        for (const b of sp.bullets) if (b.claim_id) used.add(b.claim_id);
      }
    }
    for (const p of content.projects) {
      for (const b of p.bullets) if (b.claim_id) used.add(b.claim_id);
    }
    for (const item of [
      ...content.skills,
      ...content.school,
      ...content.self_evaluation,
    ]) {
      if (item.claim_id) used.add(item.claim_id);
    }

    const recIds: string[] = [];
    const seen = new Set<string>();
    for (const row of linkedMatch.matrix) {
      if (row.status !== "已匹配" && row.status !== "表达缺口") continue;
      for (const cid of row.claim_ids) {
        if (!used.has(cid) && !seen.has(cid)) {
          seen.add(cid);
          recIds.push(cid);
        }
      }
    }
    return recIds
      .map((cid) => claims.find((c) => c.id === cid))
      .filter(
        (c): c is ClaimRecord =>
          c !== undefined && c.verification_status === "已确认",
      );
  }, [linkedMatch, content, claims]);

  const insertTargets = useMemo(() => {
    const targets: Array<{
      key: string;
      label: string;
      kind: "project" | "experience" | "sub_project";
      parentId: string;
      subId?: string;
    }> = [];
    for (const p of content.projects) {
      targets.push({
        key: `proj:${p.id}`,
        label: `项目 · ${p.name || p.id}`,
        kind: "project",
        parentId: p.id,
      });
    }
    for (const e of content.experience) {
      if (e.sub_projects.length > 0) {
        for (const sp of e.sub_projects) {
          targets.push({
            key: `sub:${e.id}:${sp.id}`,
            label: `实习 · ${e.organization || e.id} / ${sp.name || sp.id}`,
            kind: "sub_project",
            parentId: e.id,
            subId: sp.id,
          });
        }
      } else {
        targets.push({
          key: `exp:${e.id}`,
          label: `实习 · ${e.organization || e.id}`,
          kind: "experience",
          parentId: e.id,
        });
      }
    }
    return targets;
  }, [content.projects, content.experience]);

  const handleInsertRecommendedClaim = (
    claim: ClaimRecord,
    targetKey: string,
  ) => {
    const target = insertTargets.find((t) => t.key === targetKey);
    if (!target) return;
    const newBullet: BulletItem = {
      id: generateNodeId("b"),
      label: claim.tags[0] ? `${claim.tags[0]}：` : "",
      text: claim.candidate_wording || claim.source_fact,
      level: 0,
      claim_id: claim.id,
    };
    onUpdateContent((prev) => {
      if (target.kind === "project") {
        return {
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === target.parentId
              ? { ...p, bullets: [...p.bullets, newBullet] }
              : p,
          ),
        };
      }
      if (target.kind === "sub_project" && target.subId) {
        return {
          ...prev,
          experience: prev.experience.map((e) =>
            e.id === target.parentId
              ? {
                  ...e,
                  sub_projects: e.sub_projects.map((sp) =>
                    sp.id === target.subId
                      ? { ...sp, bullets: [...sp.bullets, newBullet] }
                      : sp,
                  ),
                }
              : e,
          ),
        };
      }
      return {
        ...prev,
        experience: prev.experience.map((e) =>
          e.id === target.parentId
            ? { ...e, bullets: [...e.bullets, newBullet] }
            : e,
        ),
      };
    });
  };

  const breakCandidates = [
    ...ALL_SECTIONS.map((s) => ({
      id: s,
      label: `模块：${SECTION_LABELS[s]}`,
    })),
    ...content.education.map((e) => ({
      id: e.id,
      label: `教育：${e.school || e.id}`,
    })),
    ...content.experience.map((e) => ({
      id: e.id,
      label: `经历：${e.organization || e.id}`,
    })),
    ...content.projects.map((p) => ({
      id: p.id,
      label: `项目：${p.name || p.id}`,
    })),
  ];

  const pillTabCls =
    "bow-editor-tab inline-flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-[8px] border-0 px-1.5 py-1.5 text-xs font-medium text-ink-muted transition-[background-color,color,box-shadow] duration-150 hover:text-ink";

  return (
    <aside className="bow-grouped-card flex h-full flex-col overflow-hidden">
      <Tabs defaultValue="basic" className="flex h-full flex-col">
        {/* Apple Segmented Editor Tab Header */}
        <div className="shrink-0 border-b border-border-hairline px-2.5 py-2.5">
          <TabsList className="grid w-full grid-cols-2 gap-0.5 rounded-[10px] border-b-0 bg-surface-muted p-0.5 xl:grid-cols-4">
            <TabsTrigger value="basic" className={pillTabCls}>
              <UserRound className="hidden h-3 w-3 2xl:inline" />
              <span>基础信息</span>
            </TabsTrigger>
            <TabsTrigger value="experience" className={pillTabCls}>
              <Briefcase className="hidden h-3 w-3 2xl:inline" />
              <span>经历与项目</span>
            </TabsTrigger>
            <TabsTrigger value="skills" className={pillTabCls}>
              <Award className="hidden h-3 w-3 2xl:inline" />
              <span>技能与荣誉</span>
            </TabsTrigger>
            <TabsTrigger value="layout" className={pillTabCls}>
              <LayoutGrid className="hidden h-3 w-3 2xl:inline" />
              <span>排版与分页</span>
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {/* Tab 1: Basic Info matching ui/1.jpeg */}
          <TabsContent value="basic" className="mt-0 space-y-5">
            <section className="space-y-3">
              <h3 className="text-[14px] font-semibold text-ink">文档属性</h3>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-ink-muted">
                  简历标题
                </label>
                <Input
                  value={resume.title}
                  onChange={(e) => onUpdateMeta({ title: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-ink-muted">
                  受众版本
                </label>
                <Select
                  value={resume.audience}
                  onValueChange={(value) =>
                    onUpdateMeta({ audience: value as AudienceType })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(AUDIENCE_LABELS) as AudienceType[]).map(
                      (aud) => (
                        <SelectItem key={aud} value={aud}>
                          {AUDIENCE_LABELS[aud]}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2 rounded-[8px] border border-info-border/60 bg-info-soft px-3 py-2 text-xs text-info">
                <Link2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-medium">
                  配对双版：
                  {pairedResumeTitle ||
                    (resume.paired_resume_id
                      ? resume.paired_resume_id
                      : "暂未配对（可在顶栏管理派生）")}
                </span>
              </div>
              {linkedMatch && (
                <div className="flex items-center justify-between gap-2 rounded-[8px] border border-brand-border/60 bg-brand-soft px-3 py-2 text-xs text-accent-text">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Target className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate font-medium">
                      关联 JD：{linkedMatch.company} · {linkedMatch.role}
                    </span>
                  </div>
                  {onNavigateToMatch && (
                    <button
                      type="button"
                      onClick={() => onNavigateToMatch(linkedMatch.id)}
                      className="shrink-0 font-semibold underline hover:opacity-80 cursor-pointer"
                    >
                      查看矩阵
                    </button>
                  )}
                </div>
              )}
            </section>

            <div className="h-px bg-border-hairline" />

            <section className="space-y-3.5">
              <h3 className="text-[14px] font-semibold text-ink">个人档案</h3>

              <div className="grid grid-cols-[1fr_92px] items-start gap-3">
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-ink-muted">
                      姓名
                    </label>
                    <Input
                      value={profile.name}
                      onChange={(e) =>
                        onUpdateContent((prev) => ({
                          ...prev,
                          profile: { ...prev.profile, name: e.target.value },
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-ink-muted">
                      目标岗位
                    </label>
                    <Input
                      value={profile.target_role}
                      onChange={(e) =>
                        onUpdateContent((prev) => ({
                          ...prev,
                          profile: {
                            ...prev.profile,
                            target_role: e.target.value,
                          },
                        }))
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-ink-muted">
                    证件照
                  </span>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handlePhotoUpload(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    title="点击上传或更换证件照"
                    className="group relative flex h-[112px] w-full flex-col items-center justify-center overflow-hidden rounded-[10px] border border-border-control bg-surface-muted text-ink-muted transition-colors hover:border-brand hover:bg-surface-raised cursor-pointer"
                  >
                    {uploadingPhoto ? (
                      <Loader2 className="h-4 w-4 animate-spin text-brand" />
                    ) : photoPreviewSrc ? (
                      <img
                        src={photoPreviewSrc}
                        alt="证件照预览"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <>
                        <UserRound
                          className="h-7 w-7 text-ink-faint"
                          strokeWidth={1.6}
                        />
                        <span className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-ink-secondary group-hover:text-brand">
                          <ImagePlus className="h-3 w-3" />
                          上传照片
                        </span>
                      </>
                    )}
                  </button>
                  {profile.photo && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateContent(
                          (prev) => ({
                            ...prev,
                            profile: { ...prev.profile, photo: "" },
                          }),
                          { immediate: true },
                        )
                      }
                      className="flex w-full items-center justify-center gap-1 rounded-[6px] py-1 text-[11px] font-medium text-negative transition-colors hover:bg-negative-soft cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                      <span>清除照片</span>
                    </button>
                  )}
                </div>
              </div>
              {photoError && (
                <p className="text-xs text-negative">{photoError}</p>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-ink-muted">
                    电话
                  </label>
                  <Input
                    value={profile.phone}
                    onChange={(e) =>
                      onUpdateContent((prev) => ({
                        ...prev,
                        profile: { ...prev.profile, phone: e.target.value },
                      }))
                    }
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-ink-muted">
                    邮箱
                  </label>
                  <Input
                    value={profile.email}
                    onChange={(e) =>
                      onUpdateContent((prev) => ({
                        ...prev,
                        profile: { ...prev.profile, email: e.target.value },
                      }))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-ink-muted">
                  身份标签（用 · 分隔）
                </label>
                <Input
                  value={profile.headline_items.join(" · ")}
                  onChange={(e) =>
                    onUpdateContent((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        headline_items: e.target.value
                          .split(/\s*[·|]\s*/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                      },
                    }))
                  }
                  placeholder="2028 届硕士 · 可实习 4 个月"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-ink-muted">
                    城市
                  </label>
                  <Input
                    value={profile.city}
                    onChange={(e) =>
                      onUpdateContent((prev) => ({
                        ...prev,
                        profile: { ...prev.profile, city: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-ink-muted">
                    语言水平
                  </label>
                  <Input
                    value={profile.language}
                    onChange={(e) =>
                      onUpdateContent((prev) => ({
                        ...prev,
                        profile: { ...prev.profile, language: e.target.value },
                      }))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-ink-muted">
                  GitHub / 主页 / 微信
                </label>
                <Input
                  value={profile.wechat_or_portfolio}
                  onChange={(e) =>
                    onUpdateContent((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        wechat_or_portfolio: e.target.value,
                      },
                    }))
                  }
                  placeholder="https://github.com/..."
                />
              </div>
            </section>
          </TabsContent>

          {/* Tab 2: Experience, Education, Projects */}
          <TabsContent value="experience" className="mt-0 space-y-6">
            {/* JD Recommended Uninserted Claims Pool */}
            {linkedMatch && recommendedClaims.length > 0 && (
              <section
                aria-label="JD 推荐待插入 Claim 池"
                className="space-y-2.5 rounded-[11px] border border-info-border bg-info-soft/50 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-info">
                    <Target className="h-3.5 w-3.5 shrink-0" />
                    <span>JD 推荐待插入 Claim 池</span>
                  </div>
                  <Badge variant="info" className="px-1.5 py-0 text-[11px]">
                    {recommendedClaims.length} 条可补入
                  </Badge>
                </div>
                <p className="text-[11px] leading-relaxed text-ink-secondary">
                  以下已确认证据命中「{linkedMatch.company || linkedMatch.role}」JD，但当前简历尚未收录。选择目标项目或实习条目一键插入：
                </p>
                <div className="space-y-2">
                  {recommendedClaims.map((claim) => (
                    <div
                      key={claim.id}
                      className="rounded-[8px] border border-border-hairline bg-surface p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-brand">
                          {claim.id}
                        </span>
                        <Badge variant="success" className="px-1.5 py-0 text-[11px]">
                          已确认
                        </Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 leading-relaxed text-ink-secondary">
                        {claim.candidate_wording || claim.source_fact}
                      </p>
                      {insertTargets.length > 0 ? (
                        <div className="mt-2">
                          <Select
                            value=""
                            onValueChange={(targetKey) =>
                              handleInsertRecommendedClaim(claim, targetKey)
                            }
                          >
                            <SelectTrigger className="h-7 text-[11px]">
                              <SelectValue placeholder="+ 插入到指定项目或实习..." />
                            </SelectTrigger>
                            <SelectContent>
                              {insertTargets.map((t) => (
                                <SelectItem
                                  key={t.key}
                                  value={t.key}
                                  className="text-xs"
                                >
                                  {t.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] text-ink-muted">
                          请先在下方新增至少一条项目或实习经历后再插入。
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Education */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-ink">教育经历</h3>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    onUpdateContent((prev) => ({
                      ...prev,
                      education: [
                        ...prev.education,
                        {
                          id: generateNodeId("edu"),
                          school: "",
                          major_degree: "",
                          dates: "",
                          logo: "",
                          bullets: [],
                        },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3 w-3" />
                  <span>新增教育</span>
                </Button>
              </div>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={(e) =>
                  handleEntryDragEnd("education", content.education, e)
                }
              >
                <SortableContext
                  items={content.education.map((e) => e.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-3">
                    {content.education.map((edu) => (
                      <SortableItem
                        key={edu.id}
                        id={edu.id}
                        className="rounded-[10px] border border-border-hairline bg-surface-raised/50 p-3"
                      >
                        {(handleProps) => (
                          <div className="space-y-2.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label="拖拽教育经历"
                                className="cursor-grab text-ink-muted hover:text-ink"
                                {...handleProps}
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </button>
                              <Input
                                value={edu.school}
                                onChange={(e) =>
                                  updateEdu(edu.id, { school: e.target.value })
                                }
                                placeholder="学校名称"
                                className="h-8 flex-1 px-2.5 text-[13px] font-medium"
                              />
                              <button
                                type="button"
                                aria-label="删除教育经历"
                                onClick={() =>
                                  onUpdateContent((prev) => ({
                                    ...prev,
                                    education: prev.education.filter(
                                      (x) => x.id !== edu.id,
                                    ),
                                  }))
                                }
                                className="rounded-[6px] p-1 text-ink-muted transition-colors hover:bg-negative-soft hover:text-negative cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <Input
                                value={edu.major_degree}
                                onChange={(e) =>
                                  updateEdu(edu.id, {
                                    major_degree: e.target.value,
                                  })
                                }
                                placeholder="专业 · 学位"
                                className="h-8 px-2.5 text-xs"
                              />
                              <Input
                                value={edu.dates}
                                onChange={(e) =>
                                  updateEdu(edu.id, { dates: e.target.value })
                                }
                                placeholder="2026.09 - 2029.06"
                                className="h-8 px-2.5 text-xs tabular-nums"
                              />
                            </div>
                            <BulletListEditor
                              bullets={edu.bullets}
                              claims={claims}
                              onChange={(nextBullets) =>
                                updateEdu(edu.id, { bullets: nextBullets })
                              }
                            />
                          </div>
                        )}
                      </SortableItem>
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            </section>

            <div className="h-px bg-border-hairline" />

            {/* Experience with nested sub_projects */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-ink">
                  实习与工作经历
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    onUpdateContent((prev) => ({
                      ...prev,
                      experience: [
                        ...prev.experience,
                        {
                          id: generateNodeId("exp"),
                          organization: "",
                          logo: "",
                          role: "",
                          dates: "",
                          bullets: [],
                          sub_projects: [],
                        },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3 w-3" />
                  <span>新增经历</span>
                </Button>
              </div>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={(e) =>
                  handleEntryDragEnd("experience", content.experience, e)
                }
              >
                <SortableContext
                  items={content.experience.map((e) => e.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-3">
                    {content.experience.map((exp) => (
                      <SortableItem
                        key={exp.id}
                        id={exp.id}
                        className="rounded-[10px] border border-border-hairline bg-surface-raised/50 p-3"
                      >
                        {(handleProps) => (
                          <div className="space-y-2.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label="拖拽经历"
                                className="cursor-grab text-ink-muted hover:text-ink"
                                {...handleProps}
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </button>
                              <Input
                                value={exp.organization}
                                onChange={(e) =>
                                  updateExp(exp.id, {
                                    organization: e.target.value,
                                  })
                                }
                                placeholder="公司 / 机构"
                                className="h-8 flex-1 px-2.5 text-[13px] font-medium"
                              />
                              <button
                                type="button"
                                aria-label="删除经历"
                                onClick={() =>
                                  onUpdateContent((prev) => ({
                                    ...prev,
                                    experience: prev.experience.filter(
                                      (x) => x.id !== exp.id,
                                    ),
                                  }))
                                }
                                className="rounded-[6px] p-1 text-ink-muted transition-colors hover:bg-negative-soft hover:text-negative cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <Input
                                value={exp.role}
                                onChange={(e) =>
                                  updateExp(exp.id, { role: e.target.value })
                                }
                                placeholder="岗位 / 角色"
                                className="h-8 px-2.5 text-xs"
                              />
                              <Input
                                value={exp.dates}
                                onChange={(e) =>
                                  updateExp(exp.id, { dates: e.target.value })
                                }
                                placeholder="2025.06 - 2025.09"
                                className="h-8 px-2.5 text-xs tabular-nums"
                              />
                            </div>

                            <div className="space-y-1.5 border-t border-border-rule pt-2.5">
                              <div className="text-xs font-medium text-ink-muted">
                                经历直属要点
                              </div>
                              <BulletListEditor
                                bullets={exp.bullets}
                                claims={claims}
                                onChange={(nextBullets) =>
                                  updateExp(exp.id, { bullets: nextBullets })
                                }
                              />
                            </div>

                            <div className="space-y-2 border-t border-border-rule pt-2.5">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-ink-muted">
                                  嵌套子项目 ({exp.sub_projects.length})
                                </span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  className="text-accent-text hover:bg-brand-soft"
                                  onClick={() =>
                                    updateExp(exp.id, {
                                      sub_projects: [
                                        ...exp.sub_projects,
                                        {
                                          id: generateNodeId("sub"),
                                          name: "",
                                          subtitle: "",
                                          url: "",
                                          bullets: [],
                                        },
                                      ],
                                    })
                                  }
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>添加子项目</span>
                                </Button>
                              </div>

                              {exp.sub_projects.map((sp) => (
                                <div
                                  key={sp.id}
                                  className="space-y-2 rounded-[9px] border border-border-hairline bg-surface-muted/70 p-2.5"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <Input
                                      value={sp.name}
                                      onChange={(e) =>
                                        updateSubProj(exp.id, sp.id, {
                                          name: e.target.value,
                                        })
                                      }
                                      placeholder="子项目名称"
                                      className="h-8 flex-1 px-2.5 text-xs font-medium"
                                    />
                                    <button
                                      type="button"
                                      aria-label="删除子项目"
                                      onClick={() =>
                                        updateExp(exp.id, {
                                          sub_projects: exp.sub_projects.filter(
                                            (x) => x.id !== sp.id,
                                          ),
                                        })
                                      }
                                      className="rounded-[6px] p-1 text-ink-muted transition-colors hover:bg-negative-soft hover:text-negative cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <Input
                                      value={sp.subtitle}
                                      onChange={(e) =>
                                        updateSubProj(exp.id, sp.id, {
                                          subtitle: e.target.value,
                                        })
                                      }
                                      placeholder="技术栈 / 定位"
                                      className="h-8 px-2.5 text-xs"
                                    />
                                    <Input
                                      value={sp.url}
                                      onChange={(e) =>
                                        updateSubProj(exp.id, sp.id, {
                                          url: e.target.value,
                                        })
                                      }
                                      placeholder="仓库链接（可选）"
                                      className="h-8 px-2.5 text-xs"
                                    />
                                  </div>
                                  <BulletListEditor
                                    bullets={sp.bullets}
                                    claims={claims}
                                    onChange={(nextBullets) =>
                                      updateSubProj(exp.id, sp.id, {
                                        bullets: nextBullets,
                                      })
                                    }
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </SortableItem>
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            </section>

            <div className="h-px bg-border-hairline" />

            {/* Projects */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-ink">项目经历</h3>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    onUpdateContent((prev) => ({
                      ...prev,
                      projects: [
                        ...prev.projects,
                        {
                          id: generateNodeId("proj"),
                          organization: "",
                          logo: "",
                          name: "",
                          subtitle: "",
                          dates: "",
                          url: "",
                          bullets: [],
                        },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3 w-3" />
                  <span>新增项目</span>
                </Button>
              </div>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={(e) =>
                  handleEntryDragEnd("projects", content.projects, e)
                }
              >
                <SortableContext
                  items={content.projects.map((p) => p.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-3">
                    {content.projects.map((proj) => (
                      <SortableItem
                        key={proj.id}
                        id={proj.id}
                        className="rounded-[10px] border border-border-hairline bg-surface-raised/50 p-3"
                      >
                        {(handleProps) => (
                          <div className="space-y-2.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label="拖拽项目"
                                className="cursor-grab text-ink-muted hover:text-ink"
                                {...handleProps}
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </button>
                              <Input
                                value={proj.name}
                                onChange={(e) =>
                                  updateProj(proj.id, { name: e.target.value })
                                }
                                placeholder="项目名称"
                                className="h-8 flex-1 px-2.5 text-[13px] font-medium"
                              />
                              <button
                                type="button"
                                aria-label="删除项目"
                                onClick={() =>
                                  onUpdateContent((prev) => ({
                                    ...prev,
                                    projects: prev.projects.filter(
                                      (x) => x.id !== proj.id,
                                    ),
                                  }))
                                }
                                className="rounded-[6px] p-1 text-ink-muted transition-colors hover:bg-negative-soft hover:text-negative cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <Input
                                value={proj.organization}
                                onChange={(e) =>
                                  updateProj(proj.id, {
                                    organization: e.target.value,
                                  })
                                }
                                placeholder="所属机构/实验室"
                                className="h-8 px-2.5 text-xs"
                              />
                              <Input
                                value={proj.dates}
                                onChange={(e) =>
                                  updateProj(proj.id, { dates: e.target.value })
                                }
                                placeholder="2025.01 - 2025.05"
                                className="h-8 px-2.5 text-xs tabular-nums"
                              />
                              <Input
                                value={proj.subtitle}
                                onChange={(e) =>
                                  updateProj(proj.id, {
                                    subtitle: e.target.value,
                                  })
                                }
                                placeholder="技术栈 / 角色"
                                className="h-8 px-2.5 text-xs"
                              />
                              <Input
                                value={proj.url}
                                onChange={(e) =>
                                  updateProj(proj.id, { url: e.target.value })
                                }
                                placeholder="项目链接（可选）"
                                className="h-8 px-2.5 text-xs"
                              />
                            </div>
                            <BulletListEditor
                              bullets={proj.bullets}
                              claims={claims}
                              onChange={(nextBullets) =>
                                updateProj(proj.id, { bullets: nextBullets })
                              }
                            />
                          </div>
                        )}
                      </SortableItem>
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            </section>
          </TabsContent>

          {/* Tab 3: Skills, School, Self Evaluation */}
          <TabsContent value="skills" className="mt-0 space-y-5">
            <SimpleItemsSectionEditor
              title="技能与其他"
              items={content.skills}
              claims={claims}
              prefix="sk"
              onChange={(next) =>
                onUpdateContent((prev) => ({
                  ...prev,
                  skills: next.map((x) => ({
                    id: x.id,
                    label: x.label,
                    text: x.text,
                    claim_id: x.claim_id ?? null,
                  })),
                }))
              }
            />
            <SimpleItemsSectionEditor
              title="校园经历与荣誉"
              items={content.school}
              claims={claims}
              prefix="sc"
              onChange={(next) =>
                onUpdateContent((prev) => ({
                  ...prev,
                  school: next.map((x) => ({
                    id: x.id,
                    label: x.label,
                    text: x.text,
                    claim_id: x.claim_id ?? null,
                  })),
                }))
              }
            />
            <SimpleItemsSectionEditor
              title="自我评价"
              items={content.self_evaluation}
              claims={claims}
              prefix="se"
              onChange={(next) =>
                onUpdateContent((prev) => ({
                  ...prev,
                  self_evaluation: next.map((x) => ({
                    id: x.id,
                    label: x.label,
                    text: x.text,
                    claim_id: x.claim_id ?? null,
                  })),
                }))
              }
            />
          </TabsContent>

          {/* Tab 4: Layout & Pagination */}
          <TabsContent value="layout" className="mt-0 space-y-6">
            <section className="space-y-2.5">
              <div>
                <h3 className="text-[13px] font-semibold text-ink">
                  A4 纸张页数模式
                </h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {templateSettings.layout !== "two-page"
                    ? "严格锁定 1 张标准 A4 纸（210×297mm），内容超出时自动按间距 → 行距 → 字号微缩适配单页。"
                    : "允许内容自然跨页并启用手动分页断点。"}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: "one-page", label: "严格单页 A4" },
                    { value: "two-page", label: "多页自适应" },
                  ] as const
                ).map((opt) => {
                  const isOnePage = templateSettings.layout !== "two-page";
                  const active =
                    opt.value === "one-page" ? isOnePage : !isOnePage;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        onUpdateContent(
                          (prev) => ({
                            ...prev,
                            template: {
                              ...prev.template,
                              layout: opt.value,
                              ...(opt.value === "one-page"
                                ? {
                                    page_mode: "paged",
                                    page_break_before: [],
                                  }
                                : {}),
                            },
                          }),
                          { immediate: true },
                        )
                      }
                      className={cn(
                        "rounded-[8px] border px-3 py-2 text-[13px] font-medium transition-colors cursor-pointer",
                        active
                          ? "border-brand-border bg-brand-soft text-accent-text"
                          : "border-border-control bg-surface-muted text-ink-secondary hover:bg-surface-raised",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="h-px bg-border-hairline" />

            <section className="space-y-3">
              <div>
                <h3 className="text-[13px] font-semibold text-ink">
                  模块顺序与显示
                </h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  拖拽调整章节顺序，开关控制是否在导出与预览中渲染。
                </p>
              </div>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleSectionDragEnd}
              >
                <SortableContext
                  items={fullSectionOrder}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-1.5">
                    {fullSectionOrder.map((sec) => {
                      const visible = !templateSettings.hidden_sections.includes(
                        sec,
                      );
                      return (
                        <SortableItem
                          key={sec}
                          id={sec}
                          className="flex items-center justify-between rounded-[9px] border border-border-hairline bg-surface-raised px-3 py-2"
                        >
                          {(handleProps) => (
                            <>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  aria-label={`拖拽模块 ${SECTION_LABELS[sec]}`}
                                  className="cursor-grab text-ink-muted hover:text-ink"
                                  {...handleProps}
                                >
                                  <GripVertical className="h-3.5 w-3.5" />
                                </button>
                                <span className="text-[13px] font-medium text-ink">
                                  {SECTION_LABELS[sec]}
                                </span>
                              </div>
                              <Switch
                                checked={visible}
                                onCheckedChange={(checked) =>
                                  onUpdateContent(
                                    (prev) => ({
                                      ...prev,
                                      template: {
                                        ...prev.template,
                                        hidden_sections: checked
                                          ? prev.template.hidden_sections.filter(
                                              (s) => s !== sec,
                                            )
                                          : Array.from(
                                              new Set([
                                                ...prev.template.hidden_sections,
                                                sec,
                                              ]),
                                            ),
                                      },
                                    }),
                                    { immediate: true },
                                  )
                                }
                              />
                            </>
                          )}
                        </SortableItem>
                      );
                    })}
                  </div>
                </SortableContext>
              </DndContext>
            </section>

            {resume.template_family === "asu" &&
              templateSettings.layout === "two-page" && (
              <>
                <div className="h-px bg-border-hairline" />
                <section className="space-y-2.5">
                  <h3 className="text-[13px] font-semibold text-ink">
                    ASu 分页模式
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { value: "paged", label: "分页 A4 纸" },
                        { value: "continuous", label: "连续长页" },
                      ] as const
                    ).map((opt) => {
                      const active = templateSettings.page_mode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            onUpdateContent(
                              (prev) => ({
                                ...prev,
                                template: {
                                  ...prev.template,
                                  page_mode: opt.value,
                                },
                              }),
                              { immediate: true },
                            )
                          }
                          className={cn(
                            "rounded-[8px] border px-3 py-2 text-[13px] font-medium transition-colors cursor-pointer",
                            active
                              ? "border-brand-border bg-brand-soft text-accent-text"
                              : "border-border-control bg-surface-muted text-ink-secondary hover:bg-surface-raised",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
              </>
            )}

            <div className="h-px bg-border-hairline" />

            <section className="space-y-3.5">
              <h3 className="text-[13px] font-semibold text-ink">
                紧凑度与微调缩放
              </h3>

              <div className="flex items-center justify-between">
                <span className="text-[13px] text-ink-secondary">模块间距</span>
                <div className="inline-flex rounded-[8px] border border-border-hairline bg-surface-muted p-0.5">
                  {(["normal", "tight"] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        onUpdateContent(
                          (prev) => ({
                            ...prev,
                            template: {
                              ...prev.template,
                              fit: { ...prev.template.fit, spacing: val },
                            },
                          }),
                          { immediate: true },
                        )
                      }
                      className={cn(
                        "rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                        templateSettings.fit.spacing === val
                          ? "bg-surface-active text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                          : "text-ink-muted hover:text-ink",
                      )}
                    >
                      {val === "normal" ? "标准" : "紧凑"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[13px] text-ink-secondary">行高</span>
                <div className="inline-flex rounded-[8px] border border-border-hairline bg-surface-muted p-0.5">
                  {(["normal", "tight"] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        onUpdateContent(
                          (prev) => ({
                            ...prev,
                            template: {
                              ...prev.template,
                              fit: { ...prev.template.fit, line_height: val },
                            },
                          }),
                          { immediate: true },
                        )
                      }
                      className={cn(
                        "rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                        templateSettings.fit.line_height === val
                          ? "bg-surface-active text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
                          : "text-ink-muted hover:text-ink",
                      )}
                    >
                      {val === "normal" ? "标准" : "紧凑"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-ink-secondary">整体缩放比例</span>
                  <span className="font-mono text-xs font-semibold text-brand tabular-nums">
                    {templateSettings.fit.scale.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.0}
                  step={0.01}
                  value={Math.min(1.0, Math.max(0.75, templateSettings.fit.scale))}
                  onChange={(e) => {
                    const nextScale = Number(e.target.value);
                    onUpdateContent((prev) => ({
                      ...prev,
                      template: {
                        ...prev.template,
                        fit: { ...prev.template.fit, scale: nextScale },
                      },
                    }));
                  }}
                  className="w-full accent-brand"
                />
                <div className="flex justify-between font-mono text-[11px] text-ink-muted">
                  <span>0.75×</span>
                  <span>1.00×</span>
                </div>
              </div>
            </section>

            {isSidebarTemplate && (
              <>
                <div className="h-px bg-border-hairline" />
                <section className="space-y-2.5">
                  <h3 className="text-[13px] font-semibold text-ink">
                    左侧栏归属模块（{activeTemplateMeta?.id}）
                  </h3>
                  <div className="space-y-1.5">
                    {ALL_SECTIONS.map((sec) => {
                      const inSidebar =
                        templateSettings.sidebar_sections.includes(sec);
                      return (
                        <label
                          key={sec}
                          className="flex cursor-pointer items-center justify-between rounded-[8px] border border-border-hairline bg-surface-raised px-3 py-2 text-[13px]"
                        >
                          <span className="text-ink-secondary">
                            {SECTION_LABELS[sec]}
                          </span>
                          <input
                            type="checkbox"
                            checked={inSidebar}
                            onChange={() =>
                              onUpdateContent(
                                (prev) => ({
                                  ...prev,
                                  template: {
                                    ...prev.template,
                                    sidebar_sections: toggleInList(
                                      prev.template.sidebar_sections,
                                      sec,
                                    ),
                                  },
                                }),
                                { immediate: true },
                              )
                            }
                            className="accent-brand"
                          />
                        </label>
                      );
                    })}
                  </div>
                </section>
              </>
            )}

            {templateSettings.layout === "two-page" && (
              <>
                <div className="h-px bg-border-hairline" />

                <section className="space-y-2.5">
                  <div>
                    <h3 className="text-[13px] font-semibold text-ink">
                      强制分页断点（page_break_before）
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      勾选需要在其前方强制换页的模块或具体条目。
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {breakCandidates.map((cand) => {
                      const active = templateSettings.page_break_before.includes(
                        cand.id,
                      );
                      return (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() =>
                            onUpdateContent(
                              (prev) => ({
                                ...prev,
                                template: {
                                  ...prev.template,
                                  page_break_before: toggleInList(
                                    prev.template.page_break_before,
                                    cand.id,
                                  ),
                                },
                              }),
                              { immediate: true },
                            )
                          }
                          className={cn(
                            "rounded-[7px] border px-2.5 py-1 text-xs transition-colors cursor-pointer",
                            active
                              ? "border-brand-border bg-brand-soft font-medium text-accent-text"
                              : "border-border-hairline bg-surface-muted text-ink-secondary hover:bg-surface-raised",
                          )}
                        >
                          {cand.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}
