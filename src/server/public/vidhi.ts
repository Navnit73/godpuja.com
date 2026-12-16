import { cacheLife, cacheTag } from "next/cache";
import { invalidateRedirectCache, invalidateRouteCache } from "../route-check";
import { findPublicVidhi, findPublicVidhiList } from "../services/vidhi";
import { invalidateMenus } from "./menus";
import { safeRevalidateTag } from "./revalidate";
import type { VidhiCategory } from "@/lib/validation/vidhi";

/** Cached storefront read. 60 s window so a scheduled guide goes live shortly after its time. */
export async function getPublicVidhi(slug: string) {
  "use cache";
  cacheTag(`vidhi:${slug}`, "vidhi-refs");
  const v = await findPublicVidhi(slug);
  if (v) cacheLife("editorial");
  else cacheLife("miss");
  return v;
}

export async function getPublicVidhiList(category: VidhiCategory | undefined, page: number, limit = 12) {
  "use cache";
  cacheTag("vidhi-list");
  cacheLife("editorial");
  return findPublicVidhiList({ category, page, limit });
}

/**
 * Call after any admin write that changes what the public sees.
 * When called with slug(s), expires only those guide detail pages + list/sitemap;
 * when called with no slugs (e.g. related aarti changed), SWR-refreshes guide detail refs.
 */
export function invalidateVidhi(...slugs: (string | undefined)[]) {
  const real = [...new Set(slugs.filter(Boolean) as string[])];
  safeRevalidateTag("vidhi-list", { expire: 0 });
  safeRevalidateTag("sitemap", { expire: 0 });
  invalidateMenus();
  if (real.length === 0) {
    safeRevalidateTag("vidhi-refs", "max");
  } else {
    for (const s of real) safeRevalidateTag(`vidhi:${s}`, { expire: 0 });
    invalidateRouteCache(real.map((s) => `v:${s}`));
    invalidateRedirectCache();
  }
}
