export type ThemeId = "apple-clarity" | "warm-paper";

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  shortName: string;
  description: string;
  colorScheme: "light" | "dark";
  /** 4-color swatch preview: [ground, surface, primary/brand accent, secondary semantic] */
  swatches: [string, string, string, string];
  badge?: string;
}

export const THEME_STORAGE_KEY = "bow-workbench-theme";
export const DEFAULT_THEME_ID: ThemeId = "apple-clarity";

export const LEGACY_THEME_ALIASES: Record<string, ThemeId> = {
  "midnight-ribbon": "apple-clarity",
  "ribbon-light": "apple-clarity",
  dark: "apple-clarity",
  light: "apple-clarity",
};

export const THEME_REGISTRY: readonly ThemeDefinition[] = [
  {
    id: "apple-clarity",
    name: "Apple 清透",
    shortName: "Apple 清透",
    description: "macOS 原生浅灰分组底色、纯白内容卡片与 Liquid Glass 功能浮层",
    colorScheme: "light",
    swatches: ["#f2f2f7", "#ffffff", "#0071ec", "#166534"],
    badge: "默认",
  },
  {
    id: "warm-paper",
    name: "护眼简约",
    shortName: "护眼简约",
    description: "低蓝光淡黄纸感底色、象牙白内容卡片与柔和暖纸浮层",
    colorScheme: "light",
    swatches: ["#f4efde", "#fffdf7", "#b82f4b", "#166534"],
    badge: "护眼",
  },
] as const;

const THEME_BY_ID: Record<ThemeId, ThemeDefinition> = Object.fromEntries(
  THEME_REGISTRY.map((item) => [item.id, item]),
) as Record<ThemeId, ThemeDefinition>;

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return Boolean(
    value && Object.prototype.hasOwnProperty.call(THEME_BY_ID, value),
  );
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
  const schemeMap: Record<string, "light" | "dark"> = {};
  for (const item of THEME_REGISTRY) {
    schemeMap[item.id] = item.colorScheme;
  }
  const keyJson = JSON.stringify(THEME_STORAGE_KEY);
  const defaultJson = JSON.stringify(DEFAULT_THEME_ID);
  const aliasesJson = JSON.stringify(LEGACY_THEME_ALIASES);
  const schemesJson = JSON.stringify(schemeMap);

  return `(function(){try{var k=${keyJson},d=${defaultJson},a=${aliasesJson},s=${schemesJson},r=null;try{r=window.localStorage.getItem(k)}catch(e){}var t=r&&Object.prototype.hasOwnProperty.call(s,r)?r:(r&&a[r]&&Object.prototype.hasOwnProperty.call(s,a[r])?a[r]:d);var c=s[t]||"light";var el=document.documentElement;el.dataset.theme=t;el.dataset.colorScheme=c;el.style.colorScheme=c}catch(e){}})();`;
}
