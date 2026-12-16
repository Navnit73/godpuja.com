import { cacheLife, cacheTag } from "next/cache";
import { findPublicMenu } from "../services/menus";
import { safeRevalidateTag } from "./revalidate";

/**
 * Cached storefront read. Revalidates every 60 s because a menu entry can point at a scheduled page that goes live
 * (or a page that expires/unpublishes) without any menu edit.
 */
export async function getPublicMenu(key: string) {
  "use cache";
  cacheTag("nav", `menu:${key}`);
  const menu = await findPublicMenu(key);
  if (menu) cacheLife("chrome");
  else cacheLife("miss");
  return menu;
}

/** Call after a menu write, or any page change that can alter resolved links. */
export function invalidateMenus(...keys: (string | undefined)[]) {
  safeRevalidateTag("nav", { expire: 0 });
  for (const k of new Set(keys.filter(Boolean) as string[])) safeRevalidateTag(`menu:${k}`, { expire: 0 });
}
