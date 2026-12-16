/**
 * Centralized token-based design system for storefront theming.
 * Single-storefront active ("main"); keyed so multi-brand themes plug in without component/CSS rewrites.
 */

export const FONT_SANS_PRESETS = ["hind", "inter", "dm-sans", "system"] as const;
export type FontSansPreset = (typeof FONT_SANS_PRESETS)[number];

export const FONT_DISPLAY_PRESETS = ["jakarta", "playfair", "lora", "inter", "system"] as const;
export type FontDisplayPreset = (typeof FONT_DISPLAY_PRESETS)[number];

export const RADIUS_PRESETS = ["sharp", "classic", "rounded", "pill"] as const;
export type RadiusPreset = (typeof RADIUS_PRESETS)[number];

export const BUTTON_STYLE_PRESETS = ["solid", "primary", "outline"] as const;
export type ButtonStylePreset = (typeof BUTTON_STYLE_PRESETS)[number];

export const SHADOW_PRESETS = ["flat", "subtle", "elevated"] as const;
export type ShadowPreset = (typeof SHADOW_PRESETS)[number];

export type StoreTheme = {
  // Brand & semantic colors (strict #rrggbb hex)
  cta: string;
  ctaForeground: string;
  primary: string;
  primaryForeground: string;
  accent: string;
  background: string;
  surface: string;
  surfaceMuted: string;
  foreground: string;
  muted: string;
  border: string;
  inputBorder: string;
  darkPanel: string;
  // Typography
  fontDisplay: FontDisplayPreset;
  fontSans: FontSansPreset;
  // Shape, buttons & elevation
  radiusPreset: RadiusPreset;
  buttonStyle: ButtonStylePreset;
  shadowPreset: ShadowPreset;
  // Top announcement strip
  announcementEnabled: boolean;
  announcementText: string;
};

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const DEFAULT_ANNOUNCEMENT = "Sacred rituals, made simple — everything for your puja, in one place";

export const DEFAULT_THEME: StoreTheme = {
  cta: "#ffb21e",
  ctaForeground: "#14161a",
  primary: "#14161a",
  primaryForeground: "#ffffff",
  accent: "#9a5b08",
  background: "#ffffff",
  surface: "#ffffff",
  surfaceMuted: "#f5f6f8",
  foreground: "#14161a",
  muted: "#5b616e",
  border: "#e4e6eb",
  inputBorder: "#868c99",
  darkPanel: "#0d0f12",
  fontDisplay: "jakarta",
  fontSans: "hind",
  radiusPreset: "classic",
  buttonStyle: "solid",
  shadowPreset: "subtle",
  announcementEnabled: true,
  announcementText: DEFAULT_ANNOUNCEMENT,
};

export const FONT_SANS_STACKS: Record<FontSansPreset, { label: string; css: string }> = {
  hind: { label: "Hind (Default)", css: "var(--font-hind), ui-sans-serif, system-ui, sans-serif" },
  inter: { label: "Inter", css: "var(--font-inter), ui-sans-serif, system-ui, sans-serif" },
  "dm-sans": { label: "DM Sans", css: "var(--font-dm-sans), ui-sans-serif, system-ui, sans-serif" },
  system: { label: "System UI", css: "ui-sans-serif, system-ui, -apple-system, sans-serif" },
};

export const FONT_DISPLAY_STACKS: Record<FontDisplayPreset, { label: string; css: string }> = {
  jakarta: { label: "Plus Jakarta Sans (Default)", css: "var(--font-jakarta), ui-sans-serif, system-ui, sans-serif" },
  playfair: { label: "Playfair Display (Serif)", css: "var(--font-playfair), ui-serif, Georgia, serif" },
  lora: { label: "Lora (Editorial Serif)", css: "var(--font-lora), ui-serif, Georgia, serif" },
  inter: { label: "Inter (Clean Sans)", css: "var(--font-inter), ui-sans-serif, system-ui, sans-serif" },
  system: { label: "System UI", css: "ui-sans-serif, system-ui, -apple-system, sans-serif" },
};

export const RADIUS_SCALE: Record<RadiusPreset, { label: string; sm: string; md: string; lg: string; btn: string }> = {
  sharp: { label: "Sharp (2px)", sm: "2px", md: "2px", lg: "3px", btn: "2px" },
  classic: { label: "Classic (4px — Default)", sm: "3px", md: "4px", lg: "5px", btn: "4px" },
  rounded: { label: "Rounded (10px)", sm: "6px", md: "10px", lg: "14px", btn: "10px" },
  pill: { label: "Soft / Pill Buttons", sm: "8px", md: "12px", lg: "18px", btn: "9999px" },
};

export const SHADOW_SCALE: Record<ShadowPreset, { label: string; s1: string; s2: string; s3: string; s4: string }> = {
  flat: {
    label: "Flat (Borders only)",
    s1: "none",
    s2: "0 1px 2px rgb(20 22 26 / 0.05)",
    s3: "0 2px 6px rgb(20 22 26 / 0.07)",
    s4: "0 4px 12px rgb(20 22 26 / 0.10)",
  },
  subtle: {
    label: "Subtle (Default)",
    s1: "0 1px 2px rgb(20 22 26 / 0.06)",
    s2: "0 2px 8px rgb(20 22 26 / 0.08)",
    s3: "0 4px 16px rgb(20 22 26 / 0.10)",
    s4: "0 8px 24px rgb(20 22 26 / 0.14)",
  },
  elevated: {
    label: "Elevated",
    s1: "0 2px 6px rgb(20 22 26 / 0.08)",
    s2: "0 4px 14px rgb(20 22 26 / 0.11)",
    s3: "0 8px 24px rgb(20 22 26 / 0.14)",
    s4: "0 14px 36px rgb(20 22 26 / 0.18)",
  },
};

export const BUTTON_STYLE_LABELS: Record<ButtonStylePreset, string> = {
  solid: "CTA Accent Fill (Default)",
  primary: "Primary Brand Fill",
  outline: "High-Contrast Outline",
};

export type ThemePreset = { id: string; name: string; description: string; theme: StoreTheme };

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "marigold-classic",
    name: "GodPuja Marigold",
    description: "Clean white, deep ink typography, and bright marigold CTA.",
    theme: DEFAULT_THEME,
  },
  {
    id: "temple-crimson",
    name: "Temple Crimson",
    description: "Warm ivory canvas, kumkum crimson accents, and serif display headings.",
    theme: {
      cta: "#9b1c1c",
      ctaForeground: "#ffffff",
      primary: "#7f1d1d",
      primaryForeground: "#ffffff",
      accent: "#9a5b08",
      background: "#fdfbf7",
      surface: "#ffffff",
      surfaceMuted: "#f7f2e8",
      foreground: "#1c1917",
      muted: "#57534e",
      border: "#e7dfd1",
      inputBorder: "#857d72",
      darkPanel: "#1f1210",
      fontDisplay: "playfair",
      fontSans: "hind",
      radiusPreset: "rounded",
      buttonStyle: "solid",
      shadowPreset: "subtle",
      announcementEnabled: true,
      announcementText: DEFAULT_ANNOUNCEMENT,
    },
  },
  {
    id: "tulsi-emerald",
    name: "Tulsi Emerald",
    description: "Sacred tulsi green brand voice paired with warm amber CTA highlights.",
    theme: {
      cta: "#ffb21e",
      ctaForeground: "#14161a",
      primary: "#0f5c3a",
      primaryForeground: "#ffffff",
      accent: "#0f6e44",
      background: "#ffffff",
      surface: "#ffffff",
      surfaceMuted: "#f2f7f4",
      foreground: "#13221a",
      muted: "#4a5d53",
      border: "#dce7e0",
      inputBorder: "#7a8c82",
      darkPanel: "#0c1d15",
      fontDisplay: "lora",
      fontSans: "dm-sans",
      radiusPreset: "classic",
      buttonStyle: "solid",
      shadowPreset: "subtle",
      announcementEnabled: true,
      announcementText: DEFAULT_ANNOUNCEMENT,
    },
  },
  {
    id: "royal-indigo",
    name: "Royal Indigo",
    description: "Crisp modern retail aesthetic with indigo primaries and pill buttons.",
    theme: {
      cta: "#ffb21e",
      ctaForeground: "#14161a",
      primary: "#1e296b",
      primaryForeground: "#ffffff",
      accent: "#3730a3",
      background: "#f9fafc",
      surface: "#ffffff",
      surfaceMuted: "#eff2f8",
      foreground: "#111827",
      muted: "#4b5563",
      border: "#dde2ee",
      inputBorder: "#7c8598",
      darkPanel: "#111633",
      fontDisplay: "jakarta",
      fontSans: "inter",
      radiusPreset: "pill",
      buttonStyle: "solid",
      shadowPreset: "elevated",
      announcementEnabled: true,
      announcementText: DEFAULT_ANNOUNCEMENT,
    },
  },
];

// ---------- WCAG 2.1 contrast math ----------

export function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(clean.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  if (!HEX_COLOR_RE.test(hexA) || !HEX_COLOR_RE.test(hexB)) return 0;
  const [hi, lo] = [relativeLuminance(hexA), relativeLuminance(hexB)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

export type ThemeContrastCheck = {
  id: string;
  label: string;
  fgField: keyof StoreTheme | "darkPanelText";
  bgField: keyof StoreTheme;
  fg: string;
  bg: string;
  min: number;
  ratio: number;
  pass: boolean;
};

const DARK_PANEL_TEXT = "#e4e6eb"; // sandal-200 used on announcement strip and footer

export function auditThemeContrast(t: StoreTheme): ThemeContrastCheck[] {
  const specs: Array<{
    id: string;
    label: string;
    fgField: keyof StoreTheme | "darkPanelText";
    bgField: keyof StoreTheme;
    fg: string;
    bg: string;
    min: number;
  }> = [
    { id: "body-bg", label: "Body text on page background", fgField: "foreground", bgField: "background", fg: t.foreground, bg: t.background, min: 4.5 },
    { id: "body-surface", label: "Body text on cards & inputs", fgField: "foreground", bgField: "surface", fg: t.foreground, bg: t.surface, min: 4.5 },
    { id: "muted-bg", label: "Muted text on page background", fgField: "muted", bgField: "background", fg: t.muted, bg: t.background, min: 4.5 },
    { id: "muted-surface", label: "Muted text on cards", fgField: "muted", bgField: "surface", fg: t.muted, bg: t.surface, min: 4.5 },
    { id: "muted-soft", label: "Muted text on soft panels", fgField: "muted", bgField: "surfaceMuted", fg: t.muted, bg: t.surfaceMuted, min: 4.5 },
    { id: "primary-btn", label: "Primary button / active chip text", fgField: "primaryForeground", bgField: "primary", fg: t.primaryForeground, bg: t.primary, min: 4.5 },
    { id: "primary-bg", label: "Primary links / outline buttons on page", fgField: "primary", bgField: "background", fg: t.primary, bg: t.background, min: 4.5 },
    { id: "primary-surface", label: "Primary links / outline buttons on cards", fgField: "primary", bgField: "surface", fg: t.primary, bg: t.surface, min: 4.5 },
    { id: "cta-btn", label: "CTA button text (Add to cart, Checkout)", fgField: "ctaForeground", bgField: "cta", fg: t.ctaForeground, bg: t.cta, min: 4.5 },
    { id: "dark-panel", label: "Announcement bar & footer text on dark panel", fgField: "darkPanelText", bgField: "darkPanel", fg: DARK_PANEL_TEXT, bg: t.darkPanel, min: 4.5 },
    { id: "input-border", label: "Form input border on cards (UI 3:1)", fgField: "inputBorder", bgField: "surface", fg: t.inputBorder, bg: t.surface, min: 3.0 },
    { id: "focus-ring", label: "Focus ring accent on cards (UI 3:1)", fgField: "accent", bgField: "surface", fg: t.accent, bg: t.surface, min: 3.0 },
  ];

  return specs.map((s) => {
    const r = contrastRatio(s.fg, s.bg);
    return { ...s, ratio: Math.round(r * 100) / 100, pass: r >= s.min };
  });
}

// ---------- Safe CSS variable generation ----------

const pickHex = (v: unknown, fallback: string) => (typeof v === "string" && HEX_COLOR_RE.test(v) ? v.toLowerCase() : fallback);
const pickEnum = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

/** Sanitize arbitrary DB/input data into a guaranteed-safe StoreTheme (blocks any CSS injection). */
export function sanitizeTheme(raw?: Partial<Record<keyof StoreTheme, unknown>> | null): StoreTheme {
  if (!raw) return { ...DEFAULT_THEME };
  return {
    cta: pickHex(raw.cta, DEFAULT_THEME.cta),
    ctaForeground: pickHex(raw.ctaForeground, DEFAULT_THEME.ctaForeground),
    primary: pickHex(raw.primary, DEFAULT_THEME.primary),
    primaryForeground: pickHex(raw.primaryForeground, DEFAULT_THEME.primaryForeground),
    accent: pickHex(raw.accent, DEFAULT_THEME.accent),
    background: pickHex(raw.background, DEFAULT_THEME.background),
    surface: pickHex(raw.surface, DEFAULT_THEME.surface),
    surfaceMuted: pickHex(raw.surfaceMuted, DEFAULT_THEME.surfaceMuted),
    foreground: pickHex(raw.foreground, DEFAULT_THEME.foreground),
    muted: pickHex(raw.muted, DEFAULT_THEME.muted),
    border: pickHex(raw.border, DEFAULT_THEME.border),
    inputBorder: pickHex(raw.inputBorder, DEFAULT_THEME.inputBorder),
    darkPanel: pickHex(raw.darkPanel, DEFAULT_THEME.darkPanel),
    fontDisplay: pickEnum(raw.fontDisplay, FONT_DISPLAY_PRESETS, DEFAULT_THEME.fontDisplay),
    fontSans: pickEnum(raw.fontSans, FONT_SANS_PRESETS, DEFAULT_THEME.fontSans),
    radiusPreset: pickEnum(raw.radiusPreset, RADIUS_PRESETS, DEFAULT_THEME.radiusPreset),
    buttonStyle: pickEnum(raw.buttonStyle, BUTTON_STYLE_PRESETS, DEFAULT_THEME.buttonStyle),
    shadowPreset: pickEnum(raw.shadowPreset, SHADOW_PRESETS, DEFAULT_THEME.shadowPreset),
    announcementEnabled: typeof raw.announcementEnabled === "boolean" ? raw.announcementEnabled : DEFAULT_THEME.announcementEnabled,
    announcementText: typeof raw.announcementText === "string" ? raw.announcementText.trim().slice(0, 160) : DEFAULT_THEME.announcementText,
  };
}

/** Resolve a StoreTheme into safe CSS custom properties (usable both in SSR <style> and React inline style preview). */
export function themeToCssVars(input: StoreTheme): Record<string, string> {
  const t = sanitizeTheme(input);
  const rad = RADIUS_SCALE[t.radiusPreset];
  const sh = SHADOW_SCALE[t.shadowPreset];
  const btn =
    t.buttonStyle === "primary"
      ? { bg: t.primary, fg: t.primaryForeground, border: "transparent" }
      : t.buttonStyle === "outline"
        ? { bg: t.surface, fg: t.primary, border: t.primary }
        : { bg: t.cta, fg: t.ctaForeground, border: "transparent" };

  return {
    "--cta": t.cta,
    "--cta-foreground": t.ctaForeground,
    "--primary": t.primary,
    "--primary-foreground": t.primaryForeground,
    "--accent": t.accent,
    "--background": t.background,
    "--surface": t.surface,
    "--surface-muted": t.surfaceMuted,
    "--foreground": t.foreground,
    "--muted": t.muted,
    "--border": t.border,
    "--input-border": t.inputBorder,
    "--dark-panel": t.darkPanel,
    "--btn-primary-bg": btn.bg,
    "--btn-primary-fg": btn.fg,
    "--btn-primary-border": btn.border,
    "--theme-radius-sm": rad.sm,
    "--theme-radius-md": rad.md,
    "--theme-radius-lg": rad.lg,
    "--theme-btn-radius": rad.btn,
    "--theme-shadow-1": sh.s1,
    "--theme-shadow-2": sh.s2,
    "--theme-shadow-3": sh.s3,
    "--theme-shadow-4": sh.s4,
    "--theme-font-sans": FONT_SANS_STACKS[t.fontSans].css,
    "--theme-font-display": FONT_DISPLAY_STACKS[t.fontDisplay].css,
  };
}

/** True when all visual tokens match DEFAULT_THEME (no <style> override needed on the wire). */
export function isDefaultVisualTheme(input: StoreTheme): boolean {
  const a = themeToCssVars(input);
  const b = themeToCssVars(DEFAULT_THEME);
  return Object.keys(b).every((k) => a[k] === b[k]);
}

/**
 * Emit a compact CSS block for SSR injection. Returns "" when visual tokens equal DEFAULT_THEME so default requests
 * incur zero extra HTML bytes. Every value is drawn strictly from sanitized hex/preset maps (no CSS injection possible).
 */
export function themeToCssRule(input: StoreTheme, selector = ":root"): string {
  const t = sanitizeTheme(input);
  if (isDefaultVisualTheme(t)) return "";
  const vars = themeToCssVars(t);
  const body = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";");
  return `${selector}{${body}}`;
}
