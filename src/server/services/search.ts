import { connectDB } from "../db";
import { Category } from "../models/Category";
import { escapeRegex } from "../utils";
import { categorySnapshot } from "./category-snapshot";
import { findPublicDevotionalList, type DevotionalCard } from "./devotional";
import { findPublicPosts, type PostCard } from "./pages";
import { suggestProducts, type PublicProduct } from "./products";
import { findPublicVidhiList, type VidhiCard } from "./vidhi";
import { DEVOTIONAL_TYPE_KEYS } from "@/lib/validation/devotional";

export type Suggestions = {
  q: string;
  products: Pick<PublicProduct, "id" | "name" | "slug" | "image" | "price" | "salePrice" | "inStock">[];
  categories: { name: string; path: string }[];
  vidhi: Pick<VidhiCard, "slug" | "title" | "categoryLabel">[];
  devotionals: Pick<DevotionalCard, "slug" | "type" | "title" | "typeLabel" | "deity" | "hasAudio">[];
  posts: Pick<PostCard, "slug" | "title" | "kind">[];
  total: number;
};

/** Search text as typed: collapsed spaces, capped length. Fewer than 2 characters is "nothing to search". */
export const cleanQuery = (raw: string) => raw.replace(/\s+/g, " ").trim().slice(0, 60);

/**
 * Everything the header's type-ahead shows, in one lean parallel pass.
 * Skips countDocuments, facet aggregations, and distinct() scans (cutting 12+ DB queries down to 5).
 */
export async function suggestAll(raw: string): Promise<Suggestions> {
  const q = cleanQuery(raw);
  const empty: Suggestions = { q, products: [], categories: [], vidhi: [], devotionals: [], posts: [], total: 0 };
  if (q.length < 2) return empty;
  await connectDB();
  const [products, cats, vidhi, devs, posts, snap] = await Promise.all([
    suggestProducts(q, 5),
    Category.find({ isActive: true, name: new RegExp(`(^|\\s)${escapeRegex(q)}`, "i") }).select("name path").sort({ path: 1 }).limit(6).lean(),
    findPublicVidhiList({ q, limit: 3, skipCount: true, skipFacets: true }),
    findPublicDevotionalList({ types: DEVOTIONAL_TYPE_KEYS, q, limit: 4, skipCount: true, skipFacets: true }),
    findPublicPosts("all", { q, limit: 3, skipCount: true }),
    categorySnapshot(),
  ]);
  const hidden = snap.hiddenIds;
  const categories = cats.filter((c) => !hidden.has(String(c._id))).slice(0, 4).map((c) => ({ name: c.name, path: c.path }));
  const out: Suggestions = {
    q,
    products: products.map((p) => ({ id: p.id, name: p.name, slug: p.slug, image: p.image, price: p.price, salePrice: p.salePrice, inStock: p.inStock })),
    categories,
    vidhi: vidhi.items.map((v) => ({ slug: v.slug, title: v.title, categoryLabel: v.categoryLabel })),
    devotionals: devs.items.map((d) => ({ slug: d.slug, type: d.type, title: d.title, typeLabel: d.typeLabel, deity: d.deity, hasAudio: d.hasAudio })),
    posts: posts.items.map((p) => ({ slug: p.slug, title: p.title, kind: p.kind })),
    total: 0,
  };
  out.total = out.products.length + out.categories.length + out.vidhi.length + out.devotionals.length + out.posts.length;
  return out;
}

/** Counts + top preview items for the `/search` results page in a single pass (avoids duplicate count + preview DB round-trips). */
export async function searchContentOverview(raw: string, previewLimit = 3) {
  const q = cleanQuery(raw);
  if (q.length < 2) {
    return {
      counts: { vidhi: 0, devotional: 0, posts: 0 },
      vidhi: [] as VidhiCard[],
      devotional: [] as DevotionalCard[],
      posts: [] as PostCard[],
    };
  }
  const [v, d, p] = await Promise.all([
    findPublicVidhiList({ q, limit: previewLimit, skipFacets: true }),
    findPublicDevotionalList({ types: DEVOTIONAL_TYPE_KEYS, q, limit: previewLimit, skipFacets: true }),
    findPublicPosts("all", { q, limit: previewLimit }),
  ]);
  return {
    counts: { vidhi: v.total, devotional: d.total, posts: p.total },
    vidhi: v.items,
    devotional: d.items,
    posts: p.items,
  };
}

/** Counts per content type for the results-page tabs (products are counted by the product listing itself). */
export async function contentCounts(raw: string) {
  const { counts } = await searchContentOverview(raw, 1);
  return counts;
}
