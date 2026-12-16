import { cacheLife, cacheTag } from "next/cache";
import { findPublicTheme } from "../services/theme";
import { safeRevalidateTag } from "./revalidate";

export async function getPublicTheme(key = "main") {
  "use cache";
  cacheTag("theme", `theme:${key}`);
  cacheLife("settings");
  return findPublicTheme(key);
}

export function invalidateTheme(key = "main") {
  safeRevalidateTag("theme", { expire: 0 });
  safeRevalidateTag(`theme:${key}`, { expire: 0 });
}
