import { cacheLife, cacheTag } from "next/cache";
import { invalidateRedirectCache, invalidateRouteCache } from "../route-check";
import { safeRevalidateTag } from "./revalidate";
import { findCategoryTree, findPublicCategory } from "../services/categories";
import { findFacets, findPublicProduct, findPublicProducts, findRelated } from "../services/products";
import { findPublicReviews } from "../services/reviews";
import type { PublicProductsInput } from "@/lib/validation/catalog";

export async function getCategoryTree() {
  "use cache";
  cacheTag("categories");
  cacheLife("catalog");
  return findCategoryTree();
}

export async function getPublicCategory(path: string) {
  "use cache";
  cacheTag("categories", `category:${path}`);
  const c = await findPublicCategory(path);
  if (c) cacheLife("catalog");
  else cacheLife("miss");
  return c;
}

/**
 * Product detail read. Tagged with its own `product:${slug}` plus `categories` (so hiding a category hides its PDPs),
 * NEVER the coarse product-list tag — editing or purchasing one product never evicts other cached product pages.
 */
export async function getPublicProduct(slug: string) {
  "use cache";
  cacheTag("categories", `product:${slug}`);
  const p = await findPublicProduct(slug);
  if (p) cacheLife("product");
  else cacheLife("miss");
  return p;
}

/** Cached catalog listing for standard browse/category/filter views (free-text `q` stays uncached). */
export async function getPublicProductListing(q: PublicProductsInput) {
  "use cache";
  cacheTag("product-list", "categories", ...(q.category ? [`category:${q.category}`] : []));
  cacheLife("listing");
  return findPublicProducts(q);
}

/** Cached attribute facets for `/shop` and `/shop/[...path]`. */
export async function getPublicFacets(category?: string, minPrice?: number, maxPrice?: number) {
  "use cache";
  cacheTag("product-list", "categories", ...(category ? [`category:${category}`] : []));
  cacheLife("catalog");
  return findFacets({ category, minPrice, maxPrice, sort: "newest", page: 1, limit: 12 });
}

export async function getPublicRelatedProducts(slug: string, limit = 4) {
  "use cache";
  cacheTag(`product:${slug}`, "product-list", "categories");
  cacheLife("product");
  return findRelated(slug, limit);
}

export async function getPublicProductReviews(productId: string, slug: string) {
  "use cache";
  cacheTag(`reviews:${slug}`, `product:${slug}`);
  cacheLife("product");
  return findPublicReviews(productId);
}

/** Category edits can move/hide products too, so they refresh categories, listings, route cache, and sitemap. */
export function invalidateCategories() {
  safeRevalidateTag("categories", { expire: 0 });
  safeRevalidateTag("product-list", { expire: 0 });
  safeRevalidateTag("sitemap", "max");
  invalidateRouteCache(["c:"]);
  invalidateRedirectCache();
}

/** Admin product mutations: immediately expire ONLY the changed product slug(s), listings, route cache, and sitemap (never unrelated PDPs). */
export function invalidateProducts(...slugs: (string | undefined)[]) {
  const real = [...new Set(slugs.filter(Boolean) as string[])];
  safeRevalidateTag("product-list", { expire: 0 });
  safeRevalidateTag("sitemap", { expire: 0 });
  for (const s of real) safeRevalidateTag(`product:${s}`, { expire: 0 });
  invalidateRouteCache(real.length ? real.map((s) => `p:${s}`) : ["p:"]);
  invalidateRedirectCache();
}

/** Checkout stock/soldCount updates: immediately refresh purchased PDP(s) and SWR-refresh listings/rails without stampedes. */
export function invalidateProductsStock(...slugs: (string | undefined)[]) {
  safeRevalidateTag("product-list", "max");
  for (const s of new Set(slugs.filter(Boolean) as string[])) safeRevalidateTag(`product:${s}`, { expire: 0 });
}

/** Review publish/edit/delete: immediately refresh that product's reviews and rating badge, SWR-refresh listings. */
export function invalidateProductReviews(...slugs: (string | undefined)[]) {
  safeRevalidateTag("product-list", "max");
  for (const s of new Set(slugs.filter(Boolean) as string[])) {
    safeRevalidateTag(`reviews:${s}`, { expire: 0 });
    safeRevalidateTag(`product:${s}`, { expire: 0 });
  }
}
