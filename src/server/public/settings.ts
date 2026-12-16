import { cacheLife, cacheTag } from "next/cache";
import { findSiteSettings } from "../services/settings";
import { safeRevalidateTag } from "./revalidate";

export async function getSiteSettings() {
  "use cache";
  cacheTag("settings");
  cacheLife("settings");
  return findSiteSettings();
}
export const invalidateSettings = () => safeRevalidateTag("settings", { expire: 0 });
