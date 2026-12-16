import mongoose, { type InferSchemaType, type Model } from "mongoose";
import {
  BUTTON_STYLE_PRESETS,
  DEFAULT_THEME,
  FONT_DISPLAY_PRESETS,
  FONT_SANS_PRESETS,
  RADIUS_PRESETS,
  SHADOW_PRESETS,
} from "@/lib/theme";

/**
 * Storefront theme tokens. Keyed by `key` ("main" for the active storefront; ready to store per-brand keys
 * when multi-brand storefront mode is enabled in the future without schema migrations).
 */
const themeSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: "main" },
    cta: { type: String, default: DEFAULT_THEME.cta },
    ctaForeground: { type: String, default: DEFAULT_THEME.ctaForeground },
    primary: { type: String, default: DEFAULT_THEME.primary },
    primaryForeground: { type: String, default: DEFAULT_THEME.primaryForeground },
    accent: { type: String, default: DEFAULT_THEME.accent },
    background: { type: String, default: DEFAULT_THEME.background },
    surface: { type: String, default: DEFAULT_THEME.surface },
    surfaceMuted: { type: String, default: DEFAULT_THEME.surfaceMuted },
    foreground: { type: String, default: DEFAULT_THEME.foreground },
    muted: { type: String, default: DEFAULT_THEME.muted },
    border: { type: String, default: DEFAULT_THEME.border },
    inputBorder: { type: String, default: DEFAULT_THEME.inputBorder },
    darkPanel: { type: String, default: DEFAULT_THEME.darkPanel },
    fontDisplay: { type: String, enum: FONT_DISPLAY_PRESETS, default: DEFAULT_THEME.fontDisplay },
    fontSans: { type: String, enum: FONT_SANS_PRESETS, default: DEFAULT_THEME.fontSans },
    radiusPreset: { type: String, enum: RADIUS_PRESETS, default: DEFAULT_THEME.radiusPreset },
    buttonStyle: { type: String, enum: BUTTON_STYLE_PRESETS, default: DEFAULT_THEME.buttonStyle },
    shadowPreset: { type: String, enum: SHADOW_PRESETS, default: DEFAULT_THEME.shadowPreset },
    announcementEnabled: { type: Boolean, default: DEFAULT_THEME.announcementEnabled },
    announcementText: { type: String, default: DEFAULT_THEME.announcementText },
  },
  { timestamps: true },
);

export type ThemeDoc = InferSchemaType<typeof themeSchema> & {
  _id: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

if (process.env.NODE_ENV !== "production") delete mongoose.models.Theme;
export const Theme: Model<ThemeDoc> =
  (mongoose.models.Theme as Model<ThemeDoc>) || mongoose.model<ThemeDoc>("Theme", themeSchema);
