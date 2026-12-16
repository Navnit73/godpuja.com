import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidateTheme } from "@/server/public/theme";
import { getAdminTheme, updateThemeSettings } from "@/server/services/theme";
import { updateThemeSchema } from "@/lib/validation/theme";

export const GET = handle(async () => {
  await requireUser("settings:write");
  return ok(await getAdminTheme());
});

export const PUT = handle(async (req) => {
  await requireUser("settings:write");
  const saved = await updateThemeSettings(updateThemeSchema.parse(await readJson(req)));
  invalidateTheme();
  return ok(saved);
});
