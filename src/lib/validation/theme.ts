import { z } from "zod";
import {
  auditThemeContrast,
  BUTTON_STYLE_PRESETS,
  FONT_DISPLAY_PRESETS,
  FONT_SANS_PRESETS,
  HEX_COLOR_RE,
  RADIUS_PRESETS,
  SHADOW_PRESETS,
} from "../theme";

const hexColor = z
  .string()
  .trim()
  .regex(HEX_COLOR_RE, "Enter a 6-digit hex color like #ffb21e")
  .transform((v) => v.toLowerCase());

export const storeThemeSchema = z
  .object({
    cta: hexColor,
    ctaForeground: hexColor,
    primary: hexColor,
    primaryForeground: hexColor,
    accent: hexColor,
    background: hexColor,
    surface: hexColor,
    surfaceMuted: hexColor,
    foreground: hexColor,
    muted: hexColor,
    border: hexColor,
    inputBorder: hexColor,
    darkPanel: hexColor,
    fontDisplay: z.enum(FONT_DISPLAY_PRESETS),
    fontSans: z.enum(FONT_SANS_PRESETS),
    radiusPreset: z.enum(RADIUS_PRESETS),
    buttonStyle: z.enum(BUTTON_STYLE_PRESETS),
    shadowPreset: z.enum(SHADOW_PRESETS),
    announcementEnabled: z.boolean(),
    announcementText: z.string().trim().max(160, "Keep the announcement under 160 characters"),
  })
  .superRefine((theme, ctx) => {
    for (const check of auditThemeContrast(theme)) {
      if (!check.pass) {
        const field = check.fgField === "darkPanelText" ? check.bgField : check.fgField;
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: `${check.label} contrast is ${check.ratio}:1 (needs at least ${check.min}:1 for WCAG AA)`,
        });
      }
    }
  });

export const updateThemeSchema = storeThemeSchema.extend({
  baseUpdatedAt: z.string().datetime().nullable(),
});

export type UpdateThemeInput = z.infer<typeof updateThemeSchema>;
