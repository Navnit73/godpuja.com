import { cacheLife, cacheTag } from "next/cache";
import { invalidateRedirectCache, invalidateRouteCache } from "../route-check";
import { findPublicDevotional, findPublicDevotionalList, type PublicListQuery } from "../services/devotional";
import { invalidateMenus } from "./menus";
import { safeRevalidateTag } from "./revalidate";
import type { DevotionalType } from "@/lib/validation/devotional";

/** Cached storefront read. 60 s window: a scheduled item goes live, and audio whose rights just expired disappears, within about a minute. */
export async function getPublicDevotional(slug: string, types: readonly DevotionalType[]) {
  "use cache";
  cacheTag(`devotional:${slug}`);
  const v = await findPublicDevotional(slug, types);
  if (v) cacheLife("editorial");
  else cacheLife("miss");
  return v;
}

export async function getPublicDevotionalList(query: PublicListQuery) {
  "use cache";
  cacheTag("devotional-list");
  cacheLife("editorial");
  return findPublicDevotionalList(query);
}

export function invalidateDevotional(...slugs: (string | undefined)[]) {
  const real = [...new Set(slugs.filter(Boolean) as string[])];
  safeRevalidateTag("devotional-list", { expire: 0 });
  safeRevalidateTag("sitemap", { expire: 0 });
  invalidateMenus();
  for (const s of real) safeRevalidateTag(`devotional:${s}`, { expire: 0 });
  invalidateRouteCache(real.length ? real.flatMap((s) => [`d:aarti:${s}`, `d:mantras:${s}`]) : ["d:"]);
  invalidateRedirectCache();
}
