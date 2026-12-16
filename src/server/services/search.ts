import { connectDB } from "../db";
import { Category } from "../models/Category";
import { escapeRegex } from "../utils";
import { categorySnapshot } from "./category-snapshot";
import { findPublicDevotionalList, type DevotionalCard } from "./devotional";
import { findPublicPosts, type PostCard } from "./pages";
import { suggestProducts, type PublicProduct } from "./products";
import { findPublicVidhiList, type VidhiCard } from "./vidhi";
import { DEVOTIONAL_TYPE_KEYS } from "@/lib/validation/devotional";
import { Devotional } from "../models/Devotional";
import { Pandit, PUBLIC_PANDIT } from "../models/Pandit";
import { Product } from "../models/Product";
import { PUBLIC_TEMPLE, Temple } from "../models/Temple";
import { TempleService } from "../models/TempleService";
import { Vidhi } from "../models/Vidhi";
import { correctQuery, queryWords, spellingVariants } from "@/lib/fuzzy";
import { panditServiceLabel } from "@/lib/validation/pandits";
import { templeHref } from "@/lib/validation/temples";
import { findPublicTemples, type PublicTempleCard } from "./temples";
import { findPublicPandits, type PublicPandit } from "./pandits";

export type Suggestions = {
  q: string;
  products: Pick<PublicProduct, "id" | "name" | "slug" | "image" | "price" | "salePrice" | "inStock">[];
  categories: { name: string; path: string }[];
  vidhi: Pick<VidhiCard, "slug" | "title" | "categoryLabel">[];
  devotionals: Pick<DevotionalCard, "slug" | "type" | "title" | "typeLabel" | "deity" | "hasAudio">[];
  posts: Pick<PostCard, "slug" | "title" | "kind">[];
  temples: { name: string; city: string; href: string }[];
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
  const empty: Suggestions = { q, products: [], categories: [], vidhi: [], devotionals: [], posts: [], temples: [], total: 0 };
  if (q.length < 2) return empty;
  await connectDB();
  const [products, cats, vidhi, devs, posts, snap, temples] = await Promise.all([
    suggestProducts(q, 5),
    Category.find({ isActive: true, name: new RegExp(`(^|\\s)${escapeRegex(q)}`, "i") }).select("name path").sort({ path: 1 }).limit(6).lean(),
    findPublicVidhiList({ q, limit: 3, skipCount: true, skipFacets: true }),
    findPublicDevotionalList({ types: DEVOTIONAL_TYPE_KEYS, q, limit: 4, skipCount: true, skipFacets: true }),
    findPublicPosts("all", { q, limit: 3, skipCount: true }),
    categorySnapshot(),
    suggestTemples(q),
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
    temples,
    total: 0,
  };
  out.total = out.products.length + out.categories.length + out.vidhi.length + out.devotionals.length + out.posts.length + out.temples.length;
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

// ---------- Phase 3: temples, temple poojas and Pandits; typo tolerance ----------

export type PoojaHit = { id: string; name: string; templeName: string; city: string; href: string; pricingModel: string; price: number; currency: string };
/** Every word (or one of its known spelling variants) must appear somewhere in the given fields. */
function wordsClause(text: string, fields: string[]) {
  return queryWords(text).slice(0, 5).map((w) => {
    const alts = spellingVariants(w).map((v) => new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${escapeRegex(v)}`, "iu"));
    return { $or: fields.flatMap((f) => alts.map((rx) => ({ [f]: rx }))) };
  });
}

/** Public temples, bookable temple poojas and verified Pandits matching the search. */
export async function searchServices(raw: string, opts: { page?: number; limit?: number } = {}) {
  const q = cleanQuery(raw);
  const limit = opts.limit ?? 3, page = opts.page ?? 1;
  const none = { temples: { items: [] as PublicTempleCard[], total: 0 }, poojas: { items: [] as PoojaHit[], total: 0 }, pandits: { items: [] as PublicPandit[], total: 0 } };
  if (q.length < 2) return none;
  await connectDB();
  const clause = wordsClause(q, ["name", "deity", "description"]);
  const [temples, services, pandits] = await Promise.all([
    findPublicTemples({ q, page }, limit),
    clause.length ? TempleService.find({ isActive: true, $and: clause }).select("temple name slug pricingModel price currency").limit(300).lean() : [],
    findPublicPandits(500),
  ]);
  const owners = services.length ? await Temple.find({ _id: { $in: [...new Set(services.map((s) => String(s.temple)))] }, ...PUBLIC_TEMPLE, bookingEnabled: true }).select("name city country citySlug slug").lean() : [];
  const byId = new Map(owners.map((t) => [String(t._id), t]));
  const poojas = services.flatMap((s) => {
    const t = byId.get(String(s.temple));
    return t ? [{ id: String(s._id), name: s.name, templeName: t.name, city: t.city, href: templeHref(t, s.slug), pricingModel: s.pricingModel, price: s.price, currency: s.currency }] : [];
  });
  const words = queryWords(q).slice(0, 5).map((w) => spellingVariants(w));
  const hay = (p: PublicPandit) => [p.name, p.intro, ...p.languages, ...p.traditions, ...p.cities, ...p.services.map(panditServiceLabel)].join(" ").toLowerCase();
  const pMatch = pandits.filter((p) => { const h = hay(p); return words.every((alts) => alts.some((a) => h.includes(a))); });
  const at = (page - 1) * limit;
  return {
    temples: { items: temples.items, total: temples.total },
    poojas: { items: poojas.slice(at, at + limit), total: poojas.length },
    pandits: { items: pMatch.slice(at, at + limit), total: pMatch.length },
  };
}

/** Header type-ahead: up to 3 temples. */
export async function suggestTemples(raw: string) {
  const q = cleanQuery(raw);
  if (q.length < 2) return [];
  return (await findPublicTemples({ q, page: 1 }, 3)).items.map((t) => ({ name: t.name, city: t.city, href: t.href }));
}

// Vocabulary of words the site actually uses, with how often each appears. Rebuilt at most every 10 minutes per instance.
let vocab: { map: Map<string, number>; at: number } | null = null;
let building: Promise<Map<string, number>> | null = null;
async function vocabulary(): Promise<Map<string, number>> {
  if (vocab && Date.now() - vocab.at < 10 * 60_000) return vocab.map;
  building ??= (async () => {
    await connectDB();
    const [p, c, d, v, t, s, pd] = await Promise.all([
      Product.find({ status: { $in: ["active", "upcoming"] } }).select("name brand").limit(20_000).lean(),
      Category.find({ isActive: true }).select("name").lean(),
      Devotional.find({ status: "published" }).select("title deity tags").limit(10_000).lean(),
      Vidhi.find({ status: "published" }).select("title").limit(5000).lean(),
      Temple.find({ ...PUBLIC_TEMPLE }).select("name city deity region").limit(20_000).lean(),
      TempleService.find({ isActive: true }).select("name deity").limit(20_000).lean(),
      Pandit.find(PUBLIC_PANDIT).select("name languages").limit(5000).lean(),
    ]);
    const text = [
      ...p.flatMap((x) => [x.name, x.brand]), ...c.map((x) => x.name), ...d.flatMap((x) => [x.title, x.deity, ...(x.tags ?? [])]), ...v.map((x) => x.title),
      ...t.flatMap((x) => [x.name, x.city, x.deity, x.region]), ...s.flatMap((x) => [x.name, x.deity]), ...pd.flatMap((x) => [x.name, ...x.languages]),
    ];
    const map = new Map<string, number>();
    for (const w of text.flatMap((x) => queryWords(x ?? ""))) if (w.length >= 3) map.set(w, (map.get(w) ?? 0) + 1);
    vocab = { map, at: Date.now() };
    return map;
  })().finally(() => { building = null; });
  return building;
}

/** "Did you mean": a corrected query when some words are not used anywhere on the site but a close one is. */
export async function correctedQuery(raw: string): Promise<string | null> {
  const q = cleanQuery(raw);
  if (q.length < 3) return null;
  try { return correctQuery(q, await vocabulary()); } catch { return null; } // never let suggestions break search
}
export const _resetVocabulary = () => { vocab = null; };
