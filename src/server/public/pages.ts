import { cacheLife, cacheTag } from "next/cache";
import { invalidateRedirectCache, invalidateRouteCache } from "../route-check";
import { findPublicPage, findPublicPosts } from "../services/pages";
import { invalidateFooter } from "./footer";
import { invalidateMenus } from "./menus";
import { safeRevalidateTag } from "./revalidate";

/**
 * Cached storefront read. Tagged ONLY with `page:${slug}` so editing one post or CMS page
 * never evicts thousands of unrelated cached pages. Revalidates every 60 s for scheduled publishing.
 */
export async function getPublicPage(slug: string) {
  "use cache";
  cacheTag(`page:${slug}`);
  const page = await findPublicPage(slug);
  if (page) cacheLife("editorial");
  else cacheLife("miss");
  return page;
}

/** Cached blog / guide listing. Same 60 s window as pages so scheduled posts appear on time. */
export async function getPublicPosts(kind: "blog" | "guide", page: number, limit = 12) {
  "use cache";
  cacheTag("page-list", `page-list:${kind}`);
  cacheLife("editorial");
  return findPublicPosts(kind, { page, limit });
}

/** Call after any admin write that changes what the public sees. */
export function invalidatePages(...slugs: (string | undefined)[]) {
  const real = [...new Set(slugs.filter(Boolean) as string[])];
  safeRevalidateTag("page-list", { expire: 0 });
  safeRevalidateTag("sitemap", { expire: 0 });
  invalidateMenus(); // menus and the footer resolve page links, so a slug change / unpublish must refresh them too
  invalidateFooter();
  for (const s of real) safeRevalidateTag(`page:${s}`, { expire: 0 });
  invalidateRouteCache(real.length ? real.map((s) => `g:${s}`) : ["g:"]);
  invalidateRedirectCache();
}
