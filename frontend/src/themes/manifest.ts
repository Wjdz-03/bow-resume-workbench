export type ThemeId = "midnight-ribbon" | "warm-paper" | "ribbon-light";

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  shortName: string;
  description: string;
  colorScheme: "dark" | "light";
  /** 4-color swatch preview: [ground, surface, primary/brand accent, secondary accent] */
  swatches: [string, string, string, string];
  badge?: string;
}

export const THEME_STORAGE_KEY = "bow-workbench-theme";
export const DEFAULT_THEME_ID: ThemeId = "midnight-ribbon";

export const LEGACY_THEME_ALIASES: Record<string, ThemeId> = {
  dark: "midnight-ribbon",
  light: "ribbon-light",
};

export const THEME_REGISTRY: readonly ThemeDefinition[] = [
  {
    id: "midnight-ribbon",
    name: "星夜丝带",
    shortName: "星夜暗夜",
    description: "深邃午夜蓝底、霓虹丝带高光与蓝图画布",
    colorScheme: "dark",
    swatches: ["#111629", "#1b253a", "#a855f7", "#f472b6"],
    badge: "默认",
  },
  {
    id: "warm-paper",
    name: "护眼简约",
    shortName: "护眼简约",
    description: "低蓝光淡黄纸感背景、极细描边与浅暖点阵画布",
    colorScheme: "light",
    swatches: ["#f4efde", "#fbf8ec", "#b82f4b", "#166534"],
    badge: "护眼",
  },
  {
    id: "ribbon-light",
    name: "星夜浅色",
    shortName: "星夜浅色",
    description: "明亮浅紫灰底与丝带渐变高亮",
    colorScheme: "light",
    swatches: ["#f3f1fa", "#ffffff", "#7c3aed", "#db2777"],
  },
] as const;

const THEME_BY_ID: Record<ThemeId, ThemeDefinition> = Object.fromEntries(
  THEME_REGISTRY.map((item) => [item.id, item]),
) as Record<ThemeId, ThemeDefinition>;

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return Boolean(value && Object.prototype.hasOwnProperty.call(THEME_BY_ID, value));
}

export function resolveThemeId(raw: string | null | undefined): ThemeId {
  if (!raw) return DEFAULT_THEME_ID;
  const trimmed = raw.trim();
  if (isThemeId(trimmed)) return trimmed;
  const migrated = LEGACY_THEME_ALIASES[trimmed];
  if (migrated && isThemeId(migrated)) return migrated;
  return DEFAULT_THEME_ID;
}

export function getThemeDefinition(id: ThemeId): ThemeDefinition {
  return THEME_BY_ID[id] ?? THEME_BY_ID[DEFAULT_THEME_ID];
}

export function buildThemeInitScript(): string {
  const schemeMap: Record<string, "dark" | "light"> = {};
  for (const item of THEME_REGISTRY) {
    schemeMap[item.id] = item.colorScheme;
  }
  const keyJson = JSON.stringify(THEME_STORAGE_KEY);
  const defaultJson = JSON.stringify(DEFAULT_THEME_ID);
  const aliasesJson = JSON.stringify(LEGACY_THEME_ALIASES);
  const schemesJson = JSON.stringify(schemeMap);

  return `(function(){try{var k=${keyJson},d=${defaultJson},a=${aliasesJson},s=${schemesJson},r=null;try{r=window.localStorage.getItem(k)}catch(e){}var t=r&&Object.prototype.hasOwnProperty.call(s,r)?r:(r&&a[r]&&Object.prototype.hasOwnProperty.call(s,a[r])?a[r]:d);var c=s[t]||"dark";var el=document.documentElement;el.dataset.theme=t;el.dataset.colorScheme=c;el.style.colorScheme=c}catch(e){}})();`;
}
