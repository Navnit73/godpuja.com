import { ApiError } from "../api";
import { connectDB } from "../db";
import { Theme, type ThemeDoc } from "../models/Theme";
import { DEFAULT_THEME, sanitizeTheme, type StoreTheme } from "@/lib/theme";
import type { UpdateThemeInput } from "@/lib/validation/theme";
import { dupKey } from "../utils";

export type AdminThemeSettings = StoreTheme & { updatedAt: string | null };

const toTheme = (d: ThemeDoc): StoreTheme => sanitizeTheme(d as unknown as Partial<Record<keyof StoreTheme, unknown>>);

export async function getAdminTheme(key = "main"): Promise<AdminThemeSettings> {
  await connectDB();
  const d = await Theme.findOne({ key }).lean();
  return d ? { ...toTheme(d), updatedAt: d.updatedAt.toISOString() } : { ...DEFAULT_THEME, updatedAt: null };
}

/** First save is create-only; subsequent saves require matching `baseUpdatedAt` (stale => 409). */
export async function updateThemeSettings({ baseUpdatedAt, ...input }: UpdateThemeInput, key = "main"): Promise<AdminThemeSettings> {
  await connectDB();
  const stale = new ApiError("CONFLICT", "Theme settings were changed by someone else. Reload to see their changes before saving.");
  const safe = sanitizeTheme(input);
  let d: ThemeDoc | null;
  if (baseUpdatedAt === null) {
    try {
      d = (await Theme.create({ key, ...safe })).toObject() as ThemeDoc;
    } catch (err) {
      if (dupKey(err)) throw stale;
      throw err;
    }
  } else {
    d = await Theme.findOneAndUpdate(
      { key, updatedAt: new Date(baseUpdatedAt) },
      { $set: safe },
      { returnDocument: "after" },
    ).lean();
    if (!d) throw stale;
  }
  return { ...toTheme(d), updatedAt: d.updatedAt.toISOString() };
}

/** Effective storefront theme (cached via `src/server/public/theme.ts`). */
export async function findPublicTheme(key = "main"): Promise<StoreTheme> {
  await connectDB();
  const d = await Theme.findOne({ key }).lean();
  return d ? toTheme(d) : { ...DEFAULT_THEME };
}
