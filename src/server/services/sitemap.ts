import { connectDB } from "../db";
import { Category } from "../models/Category";
import { Page } from "../models/Page";
import { Product } from "../models/Product";
import { findVidhiForSitemap } from "./vidhi";
import { findDevotionalForSitemap } from "./devotional";
import { devotionalHref } from "@/lib/routes";
import { findTemplesForSitemap } from "./temples";
import { findCampaignsForSitemap } from "./donations";

export type SitemapEntry = { path: string; lastModified: Date };
export const SITEMAP_PAGE_SIZE = 10_000;
const MAX_URLS = 50_000; // sitemap protocol limit per file

/**
 * Every indexable public URL: live CMS pages, visible categories (whole ancestor chain active), active products
 * outside hidden categories, Pooja Vidhi guides, and Aarti/Mantras — minus anything marked noindex.
 * Independent collections are queried in parallel so sitemap generation stays fast at 10,000+ pages.
 */
export async function findSitemapEntries(now = new Date()): Promise<SitemapEntry[]> {
  await connectDB();
  const [pages, cats, guides, items, temples, campaigns] = await Promise.all([
    Page.find({ $or: [{ status: "published" }, { status: "scheduled", publishAt: { $lte: now } }], "seo.noindex": { $ne: true } }).select("kind slug updatedAt").lean(),
    Category.find().select("path isActive seo.noindex updatedAt").lean(),
    findVidhiForSitemap(now),
    findDevotionalForSitemap(now),
    findTemplesForSitemap(),
    findCampaignsForSitemap(),
  ]);
  const inactive = cats.filter((c) => c.isActive === false).map((c) => c.path);
  const hidden = (path: string) => inactive.some((p) => path === p || path.startsWith(p + "/"));
  const hiddenIds = cats.filter((c) => hidden(c.path)).map((c) => c._id);
  const products = await Product.find({ status: { $in: ["active", "upcoming"] }, "seo.noindex": { $ne: true }, ...(hiddenIds.length ? { category: { $nin: hiddenIds } } : {}) })
    .select("slug updatedAt").sort({ updatedAt: -1 }).limit(MAX_URLS).lean();

  const out: SitemapEntry[] = [{ path: "/", lastModified: now }, { path: "/shop", lastModified: products[0]?.updatedAt ?? now }];
  for (const p of pages) if (p.slug !== "home") out.push({ path: `/${p.slug}`, lastModified: p.updatedAt });
  // Index pages for blog / guides, listed once there is at least one live item; lastModified = newest item.
  for (const [kind, path] of [["blog", "/blog"], ["guide", "/guides"]] as const) {
    const matching = pages.filter((p) => p.kind === kind);
    if (matching.length) out.push({ path, lastModified: new Date(Math.max(...matching.map((p) => p.updatedAt.getTime()))) });
  }
  for (const c of cats) if (!hidden(c.path) && !c.seo?.noindex) out.push({ path: `/shop/${c.path}`, lastModified: c.updatedAt });
  for (const p of products) out.push({ path: `/product/${p.slug}`, lastModified: p.updatedAt });
  if (guides.length) out.push({ path: "/pooja-vidhi", lastModified: guides[0].updatedAt });
  for (const g of guides) out.push({ path: `/pooja-vidhi/${g.slug}`, lastModified: g.updatedAt });
  if (items.length) {
    const lastOf = (aarti: boolean) => items.find((i) => (i.type === "aarti") === aarti)?.updatedAt;
    if (lastOf(true)) out.push({ path: "/aarti", lastModified: lastOf(true)! });
    if (lastOf(false)) out.push({ path: "/mantras", lastModified: lastOf(false)! });
  }
  for (const i of items) out.push({ path: devotionalHref(i.type, i.slug), lastModified: i.updatedAt });
  if (temples.length) out.push({ path: "/temples", lastModified: now });
  out.push(...temples, { path: "/book-a-pooja", lastModified: now });
  if (campaigns.length) out.push({ path: "/donate", lastModified: now }, ...campaigns);
  return out.slice(0, MAX_URLS);
}
