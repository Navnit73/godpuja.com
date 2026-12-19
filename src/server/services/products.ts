import mongoose from "mongoose";
import { ApiError } from "../api";
import { connectDB } from "../db";
import { renderMarkdown } from "../markdown";
import { Category } from "../models/Category";
import { Product, type ProductDoc } from "../models/Product";
import { clearRedirectsFrom, dropRedirectsTo, recordRedirects } from "./redirects";
import type { InventoryInput, ListProductsInput, ProductInput, PublicProductsInput, UpdateProductInput } from "@/lib/validation/catalog";
import { activeSubtree, categorySnapshot } from "./category-snapshot";
import { FACETS, FACET_KEYS, MAX_FACET_VALUES, type FacetKey } from "@/lib/facets";
import { computeFacetTokens, computeStockFlags, escapeRegex, isId } from "../utils";

type Variant = ProductDoc["variants"][number];
export type AdminProduct = Omit<ProductInput, "variants"> & { id: string; variants: Variant[]; soldCount: number; createdAt: string; updatedAt: string };
export type ProductListItem = {
  id: string; name: string; slug: string; sku: string; status: ProductInput["status"]; price: number; salePrice: number | null;
  stock: number; lowStock: boolean; category: string | null; image: string | null; updatedAt: string;
};

/** Statuses shown on the storefront. "upcoming" products are visible (as "Coming soon") but cannot be bought. */
export const VISIBLE_STATUSES: ProductInput["status"][] = ["active", "upcoming"];
const visible = { $in: VISIBLE_STATUSES };

const plainOptions = (o: unknown) => (o instanceof Map ? Object.fromEntries(o) : ({ ...(o as object) } as Record<string, string>));
const totalStock = (p: { stock: number; variants?: { stock: number }[] }) => (p.variants?.length ? p.variants.reduce((n, v) => n + v.stock, 0) : p.stock);
const isLow = (p: { stock: number; lowStockThreshold: number; variants?: { stock: number }[] }) =>
  p.variants?.length ? p.variants.some((v) => v.stock <= p.lowStockThreshold) : p.stock <= p.lowStockThreshold;

function toAdmin(p: ProductDoc): AdminProduct {
  return {
    id: String(p._id), name: p.name, slug: p.slug, sku: p.sku, shortDescription: p.shortDescription ?? "", description: p.description ?? "",
    images: (p.images ?? []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((i) => ({ url: i.url!, alt: i.alt ?? "" })),
    category: p.category ? String(p.category) : null, brand: p.brand ?? "", price: p.price, salePrice: p.salePrice ?? null, stock: p.stock ?? 0,
    lowStockThreshold: p.lowStockThreshold ?? 5, status: p.status, isFeatured: !!p.isFeatured,
    attributes: (p.attributes ?? []).map((a) => ({ name: a.name!, value: a.value! })),
    variants: (p.variants ?? []).map((v) => ({ sku: v.sku, options: plainOptions(v.options), price: v.price ?? null, salePrice: v.salePrice ?? null, stock: v.stock })),
    shipping: { weightGrams: p.shipping?.weightGrams ?? 0, length: p.shipping?.length ?? 0, width: p.shipping?.width ?? 0, height: p.shipping?.height ?? 0, freeShipping: !!p.shipping?.freeShipping, restrictedCountries: p.shipping?.restrictedCountries ?? [] },
    seo: { title: p.seo?.title ?? "", description: p.seo?.description ?? "", canonical: p.seo?.canonical ?? "", ogImage: p.seo?.ogImage ?? "", noindex: !!p.seo?.noindex },
    soldCount: p.soldCount ?? 0, createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
  };
}

/** Everything the editor may write. Stock is deliberately absent: after creation it changes only via `adjustStock`. */
function writable(i: ProductInput) {
  return {
    name: i.name, slug: i.slug, sku: i.sku, shortDescription: i.shortDescription, description: i.description,
    images: i.images.map((x, n) => ({ ...x, order: n })), category: i.category ? new mongoose.Types.ObjectId(i.category) : null, brand: i.brand,
    price: i.price, salePrice: i.salePrice ?? null, effectivePrice: i.salePrice ?? i.price, lowStockThreshold: i.lowStockThreshold,
    facetTokens: computeFacetTokens(i.attributes),
    status: i.status, isFeatured: i.isFeatured, attributes: i.attributes, shipping: i.shipping, seo: i.seo,
  };
}

function dup(err: unknown): never {
  if ((err as { code?: number }).code === 11000) {
    const key = JSON.stringify((err as { keyPattern?: object }).keyPattern ?? {});
    if (key.includes("slug")) throw new ApiError("CONFLICT", "A product with this URL already exists", { slug: "Already in use" });
    throw new ApiError("CONFLICT", "This SKU is already used by another product", key.includes("variants") ? { variants: "A variant SKU is already in use" } : { sku: "Already in use" });
  }
  throw err;
}

/** SKUs are one namespace: a product SKU may not equal another product's SKU or variant SKU (and vice versa). */
async function assertSkusFree(input: ProductInput, selfId?: string) {
  const skus = [input.sku, ...input.variants.map((v) => v.sku)];
  const clash = await Product.findOne({ ...(selfId ? { _id: { $ne: selfId } } : {}), $or: [{ sku: { $in: skus } }, { "variants.sku": { $in: skus } }] }).select("sku variants.sku").lean();
  if (clash) {
    const taken = skus.find((k) => clash.sku === k || clash.variants?.some((v) => v.sku === k)) ?? input.sku;
    throw new ApiError("CONFLICT", `SKU ${taken} is already used by another product`, taken === input.sku ? { sku: "Already in use" } : { variants: `SKU ${taken} is already in use` });
  }
}

async function assertCategory(id: string | null) {
  if (id && !(await Category.exists({ _id: id }))) throw new ApiError("VALIDATION_ERROR", "Category not found", { category: "Choose an existing category" });
}

function adminFilter({ q, status, category, lowStock }: ListProductsInput) {
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  if (category) filter.category = category;
  const and: Record<string, unknown>[] = [];
  if (q) { const rx = new RegExp(escapeRegex(q), "i"); and.push({ $or: [{ name: rx }, { sku: rx }, { "variants.sku": rx }] }); }
  if (lowStock) {
    // Indexed fast-path via `isLowStock` with fallback for pre-existing docs created before denormalisation.
    and.push({
      $or: [
        { isLowStock: true },
        {
          isLowStock: { $exists: false },
          $expr: { $cond: [{ $gt: [{ $size: "$variants" }, 0] }, { $anyElementTrue: { $map: { input: "$variants", as: "v", in: { $lte: ["$$v.stock", "$lowStockThreshold"] } } } }, { $lte: ["$stock", "$lowStockThreshold"] }] },
        },
      ],
    });
  }
  if (and.length) filter.$and = and;
  return filter;
}

/** Fast total product count for the admin dashboard (no product/category fetch). */
export async function countAllProducts() {
  await connectDB();
  return Product.estimatedDocumentCount();
}

export async function listProducts(input: ListProductsInput) {
  const { page, limit } = input;
  await connectDB();
  const filter = adminFilter(input);
  const [rows, total, snap] = await Promise.all([
    Product.find(filter).select("name slug sku status price salePrice stock lowStockThreshold variants category images updatedAt").sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
    categorySnapshot(),
  ]);
  const catName = snap.catPath;
  const items: ProductListItem[] = rows.map((p) => ({
    id: String(p._id), name: p.name, slug: p.slug, sku: p.sku, status: p.status, price: p.price, salePrice: p.salePrice ?? null,
    stock: totalStock(p), lowStock: isLow(p), category: p.category ? catName.get(String(p.category)) ?? null : null,
    image: [...(p.images ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))[0]?.url ?? null, updatedAt: p.updatedAt.toISOString(),
  }));
  return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

export type InventoryItem = { id: string; name: string; sku: string; status: ProductInput["status"]; stock: number; lowStockThreshold: number; lowStock: boolean; variants: { sku: string; options: Record<string, string>; stock: number }[] };
export async function listInventory(input: ListProductsInput) {
  const { page, limit } = input;
  await connectDB();
  const filter = adminFilter(input);
  const [rows, total] = await Promise.all([
    Product.find(filter).select("name sku status stock lowStockThreshold variants").sort({ name: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  const items: InventoryItem[] = rows.map((p) => ({
    id: String(p._id), name: p.name, sku: p.sku, status: p.status, stock: p.stock ?? 0, lowStockThreshold: p.lowStockThreshold ?? 5, lowStock: isLow(p),
    variants: (p.variants ?? []).map((v) => ({ sku: v.sku, options: plainOptions(v.options), stock: v.stock })),
  }));
  return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

export async function getProduct(id: string): Promise<AdminProduct> {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Product not found");
  await connectDB();
  const p = await Product.findById(id).lean();
  if (!p) throw new ApiError("NOT_FOUND", "Product not found");
  return toAdmin(p);
}

export async function createProduct(input: ProductInput) {
  await connectDB();
  await assertCategory(input.category);
  await assertSkusFree(input);
  try {
    await clearRedirectsFrom([`/product/${input.slug}`]);
    const p = await Product.create({ ...writable(input), stock: input.stock, variants: input.variants });
    const obj = p.toObject() as unknown as ProductDoc;
    return toAdmin(obj);
  } catch (err) {
    return dup(err);
  }
}

/**
 * Content edit. Stock is preserved (variants keep their current stock by SKU; new variants start with the stock
 * given), so editing a product can never overwrite stock changed by an order or inventory adjustment in between.
 * Read + write run in a transaction so a concurrent stock change makes this retry instead of being lost.
 * A slug change records a 301.
 */
export async function updateProduct(id: string, { baseUpdatedAt, ...input }: UpdateProductInput) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Product not found");
  await connectDB();
  await assertCategory(input.category);
  await assertSkusFree(input, id);
  const session = await mongoose.startSession();
  try {
    let out!: { product: AdminProduct; previousSlug: string };
    await session.withTransaction(async () => {
      const cur = await Product.findById(id).session(session).lean();
      if (!cur) throw new ApiError("NOT_FOUND", "Product not found");
      if (cur.updatedAt.getTime() !== new Date(baseUpdatedAt).getTime()) {
        throw new ApiError("CONFLICT", "This product was changed by someone else. Reload to see their changes before saving.");
      }
      const stockBySku = new Map((cur.variants ?? []).map((v) => [v.sku, v.stock]));
      const variants = input.variants.map((v) => ({ ...v, stock: stockBySku.get(v.sku) ?? v.stock }));
      const flags = computeStockFlags({ stock: cur.stock, lowStockThreshold: input.lowStockThreshold, variants });
      const updated = await Product.findByIdAndUpdate(id, { $set: { ...writable(input), ...flags, variants } }, { returnDocument: "after", session }).lean();
      if (cur.slug !== input.slug) await clearRedirectsFrom([`/product/${input.slug}`], session);
      if (cur.slug !== input.slug) await recordRedirects([{ from: `/product/${cur.slug}`, to: `/product/${input.slug}` }], session);
      out = { product: toAdmin(updated!), previousSlug: cur.slug };
    });
    return out;
  } catch (err) {
    return dup(err);
  } finally {
    await session.endSession();
  }
}

export async function deleteProduct(id: string) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Product not found");
  await connectDB();
  const p = await Product.findByIdAndDelete(id).select("slug").lean();
  if (!p) throw new ApiError("NOT_FOUND", "Product not found");
  await dropRedirectsTo([`/product/${p.slug}`]); // do not leave redirects that lead to a deleted page
  return { slug: p.slug };
}

/**
 * Atomic stock change. Relative changes carry a guard (`stock >= -delta`) inside the single update, so concurrent
 * decrements can never drive stock below zero; there is no read-modify-write. `timestamps: false` keeps an
 * inventory change from invalidating an editor's `baseUpdatedAt`.
 */
const MAX_STOCK = 10_000_000;
export async function adjustStock(id: string, input: InventoryInput) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Product not found");
  await connectDB();
  const sku = input.sku;
  const rel = "delta" in input;
  const cur = await Product.findById(id).select("variants sku slug").lean();
  if (!cur) throw new ApiError("NOT_FOUND", "Product not found");
  const hasVariants = (cur.variants ?? []).length > 0;
  if (hasVariants && !sku) throw new ApiError("VALIDATION_ERROR", "This product has variants; choose a variant SKU", { sku: "Required" });
  if (!hasVariants && sku && sku !== cur.sku) throw new ApiError("NOT_FOUND", "SKU not found on this product", { sku: "Unknown SKU" });

  // One transaction: the stock change and its flags commit together, and a checkout touching the same product
  // meanwhile write-conflicts (retried) instead of leaving inStock/isLowStock computed from an older count.
  const session = await mongoose.startSession();
  let p!: Pick<ProductDoc, "stock" | "variants" | "lowStockThreshold">;
  try {
    await session.withTransaction(async () => {
      let res;
      if (hasVariants) {
        const guard = rel ? { $elemMatch: { sku, stock: input.delta < 0 ? { $gte: -input.delta } : { $lte: MAX_STOCK - input.delta } } } : { $elemMatch: { sku } };
        res = await Product.updateOne({ _id: id, variants: guard }, rel ? { $inc: { "variants.$.stock": input.delta } } : { $set: { "variants.$.stock": input.set } }, { session, timestamps: false });
      } else {
        const filter: Record<string, unknown> = { _id: id };
        if (rel) filter.stock = input.delta < 0 ? { $gte: -input.delta } : { $lte: MAX_STOCK - input.delta }; // never below 0 or above the cap
        res = await Product.updateOne(filter, rel ? { $inc: { stock: input.delta } } : { $set: { stock: input.set } }, { session, timestamps: false });
      }
      if (res.matchedCount === 0) {
        const exists = hasVariants ? await Product.exists({ _id: id, "variants.sku": sku }).session(session) : true;
        if (!exists) throw new ApiError("NOT_FOUND", "SKU not found on this product", { sku: "Unknown SKU" });
        throw new ApiError("CONFLICT", "Not enough stock for that change, or it would exceed the maximum");
      }
      p = (await Product.findById(id).session(session).select("stock variants lowStockThreshold").lean())!;
      await Product.updateOne({ _id: id }, { $set: computeStockFlags(p) }, { session, timestamps: false });
    });
  } finally {
    await session.endSession();
  }
  return { slug: cur.slug, stock: totalStock(p), variants: (p.variants ?? []).map((v) => ({ sku: v.sku, stock: v.stock })), lowStock: isLow(p) };
}

// ---------- Public (storefront) ----------

export type PublicProduct = {
  id: string; name: string; slug: string; shortDescription: string; image: { url: string; alt: string } | null;
  price: number; salePrice: number | null; inStock: boolean; upcoming: boolean; isFeatured: boolean; category: string | null;
  /** Published reviews only; null when there are none (no rating is ever shown without reviews behind it). */
  rating: { avg: number; count: number } | null;
};
export type PublicProductDetail = Omit<PublicProduct, "image"> & {
  sku: string; descriptionHtml: string; images: { url: string; alt: string }[]; brand: string;
  attributes: { name: string; value: string }[]; categoryPath: string | null;
  variants: { sku: string; options: Record<string, string>; price: number; salePrice: number | null; inStock: boolean }[];
  seo: ProductInput["seo"]; freeShipping: boolean; breadcrumbs: { name: string; path: string }[];
};

export const sortedImages = (p: ProductDoc) => [...(p.images ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((i) => ({ url: i.url!, alt: i.alt ?? "" }));
export const inStock = (p: ProductDoc) => (p.variants?.length ? p.variants.some((v) => v.stock > 0) : p.stock > 0);

/**
 * Path + visibility index of all categories (one small query). `hidden` = ids of inactive categories and everything
 * beneath them; public product queries exclude these so hiding a category really hides its products everywhere.
 */
/**
 * Category paths and hidden categories for public reads. Served from the short-lived in-process snapshot
 * (see category-snapshot.ts); pass `fresh: true` where a stale answer would matter (cart, checkout).
 */
export async function loadCategoryIndex({ fresh = false } = {}) {
  const { catPath, hidden } = await categorySnapshot({ fresh });
  return { catPath, hidden };
}

/** Category path -> ids of that category and its active descendants (whole chain must be active). null = unknown/inactive. */
export async function activeCategoryIds(path: string): Promise<mongoose.Types.ObjectId[] | null> {
  return activeSubtree(await categorySnapshot(), path);
}

const ratingOf = (p: { ratingAvg?: number; ratingCount?: number }) => ((p.ratingCount ?? 0) > 0 ? { avg: p.ratingAvg ?? 0, count: p.ratingCount ?? 0 } : null);
const CARD_FIELDS = "name slug shortDescription images price salePrice stock variants isFeatured category status ratingAvg ratingCount";
const ci = (v: string) => new RegExp(`^${escapeRegex(v)}$`, "i");

/** Conditions every public listing shares: visible status, category subtree, price range and text search. */
export type SearchOpts = { partial?: boolean };
const tokensOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((t) => t.length >= 2).slice(0, 5);
/** Every word typed must start a word in the name, brand or description, or be a prefix of a SKU or an attribute value ("gane" finds "Ganesha"). */
const partialClauses = (text: string) => tokensOf(text).map((t) => {
  const word = new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${escapeRegex(t)}`, "iu"), start = new RegExp(`^${escapeRegex(t)}`, "i");
  return { $or: [{ name: word }, { brand: word }, { shortDescription: word }, { sku: start }, { "attributes.value": word }] };
});

async function baseFilter(q: PublicProductsInput, opts: SearchOpts = {}) {
  const filter: Record<string, unknown> = { status: visible };
  const cats = await categorySnapshot();
  if (q.category) {
    const ids = activeSubtree(cats, q.category);
    if (!ids) return null;
    filter.category = { $in: ids };
  } else if (cats.hidden.length) filter.category = { $nin: cats.hidden };
  if (q.featured) filter.isFeatured = true;
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.effectivePrice = { ...(q.minPrice !== undefined ? { $gte: q.minPrice } : {}), ...(q.maxPrice !== undefined ? { $lte: q.maxPrice } : {}) };
  }
  if (q.q && !opts.partial) filter.$text = { $search: q.q };
  else if (q.q) { const c = partialClauses(q.q); filter.$and = c.length ? c : [{ _id: { $in: [] } }]; } // text with no usable words matches nothing
  return { filter, cats };
}

/** Filters a shopper can switch on top of the base: availability, minimum rating, and attribute facets. */
function refinements(q: PublicProductsInput): Record<string, unknown>[] {
  const and: Record<string, unknown>[] = [];
  // Indexed fast-path via denormalised `inStock`, falling back cleanly for legacy rows without the field.
  if (q.stock) {
    and.push({
      $or: [
        { inStock: true },
        { inStock: { $exists: false }, $or: [{ variants: { $size: 0 }, stock: { $gt: 0 } }, { variants: { $elemMatch: { stock: { $gt: 0 } } } }] },
      ],
    });
  }
  if (q.rating) and.push({ ratingCount: { $gt: 0 }, ratingAvg: { $gte: q.rating } });
  for (const k of FACET_KEYS) {
    if (q[k]) {
      const token = `${k}:${q[k]!.trim().toLowerCase()}`;
      and.push({
        $or: [
          { facetTokens: token },
          { facetTokens: { $exists: false }, attributes: { $elemMatch: { name: ci(k), value: ci(q[k]!) } } },
        ],
      });
    }
  }
  return and;
}

export async function findPublicProducts(q: PublicProductsInput, opts: SearchOpts = {}) {
  await connectDB();
  const base = await baseFilter(q, opts);
  if (!base) return { items: [] as PublicProduct[], total: 0, page: q.page, limit: q.limit, pages: 1 };
  const { filter, cats } = base;
  const and = refinements(q);
  if (and.length) filter.$and = [...((filter.$and as unknown[]) ?? []), ...and];
  const sort: Record<string, 1 | -1> =
    q.sort === "price-asc" ? { effectivePrice: 1, _id: 1 } : q.sort === "price-desc" ? { effectivePrice: -1, _id: -1 }
    : q.sort === "popular" ? { soldCount: -1, _id: -1 } : q.sort === "rating" ? { ratingAvg: -1, ratingCount: -1, _id: -1 } : { createdAt: -1, _id: -1 };
  const path = cats.catPath;
  const [rows, total] = await Promise.all([
    Product.find(filter).select(CARD_FIELDS).sort(sort).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    Product.countDocuments(filter),
  ]);
  const items: PublicProduct[] = rows.map((p) => ({
    id: String(p._id), name: p.name, slug: p.slug, shortDescription: p.shortDescription ?? "", image: sortedImages(p as ProductDoc)[0] ?? null,
    price: p.price, salePrice: p.salePrice ?? null, inStock: inStock(p as ProductDoc), upcoming: p.status === "upcoming", isFeatured: !!p.isFeatured, category: p.category ? path.get(String(p.category)) ?? null : null,
    rating: ratingOf(p),
  }));
  return { items, total, page: q.page, limit: q.limit, pages: Math.max(1, Math.ceil(total / q.limit)) };
}

/**
 * Public product cards by id or slug, in the order given (wishlist, recently viewed). Hidden, draft and deleted products
 * are simply left out, so a stale list never shows something a visitor could not open.
 */
export async function findCards({ ids, slugs }: { ids?: string[]; slugs?: string[] }): Promise<PublicProduct[]> {
  await connectDB();
  const keys = ids ?? slugs ?? [];
  if (keys.length === 0) return [];
  const byId = !!ids;
  const valid = byId ? keys.filter(isId) : keys.filter((s) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s));
  const { catPath, hidden } = await loadCategoryIndex();
  const rows = await Product.find({ status: visible, ...(byId ? { _id: { $in: valid } } : { slug: { $in: valid } }), ...(hidden.length ? { category: { $nin: hidden } } : {}) }).select(CARD_FIELDS).lean();
  const key = (p: { _id: unknown; slug: string }) => (byId ? String(p._id) : p.slug);
  const order = new Map(valid.map((k, i) => [k, i]));
  return rows.sort((a, b) => (order.get(key(a)) ?? 0) - (order.get(key(b)) ?? 0)).map((p) => toPublicProduct(p as ProductDoc, catPath));
}

export type FacetGroup = { key: FacetKey; name: string; values: { value: string; count: number }[] };

/**
 * Which filter values exist among the products being browsed (same category, price and search, before the facet
 * filters themselves), with how many products carry each. Only values that exist are offered; groups with none are
 * omitted. Values that differ only in letter case are merged.
 */
export async function findFacets(q: PublicProductsInput, opts: SearchOpts = {}): Promise<FacetGroup[]> {
  await connectDB();
  const base = await baseFilter(q, opts);
  if (!base) return [];
  const rows = await Product.aggregate<{ _id: { k: string; v: string }; value: string; n: number }>([
    { $match: base.filter },
    { $unwind: "$attributes" },
    { $project: { k: { $toLower: { $trim: { input: { $ifNull: ["$attributes.name", ""] } } } }, v: { $trim: { input: { $ifNull: ["$attributes.value", ""] } } } } },
    { $match: { k: { $in: FACET_KEYS }, v: { $ne: "" } } },
    // $min keeps one stable spelling when values differ only in case ("Ganesha" sorts before "ganesha").
    { $group: { _id: { k: "$k", v: { $toLower: "$v" } }, value: { $min: "$v" }, n: { $sum: 1 } } },
  ]);
  return FACETS.map((f) => ({
    key: f.key, name: f.name,
    values: rows.filter((r) => r._id.k === f.key).sort((a, b) => b.n - a.n || a.value.localeCompare(b.value)).slice(0, MAX_FACET_VALUES).map((r) => ({ value: r.value, count: r.n })),
  })).filter((g) => g.values.length > 0);
}

export async function findPublicProduct(slug: string): Promise<PublicProductDetail | null> {
  await connectDB();
  // Product and category snapshot in parallel: one DB round trip on a cold read.
  const [p, cats] = await Promise.all([Product.findOne({ slug, status: visible }).lean(), categorySnapshot()]);
  if (!p) return null;
  if (p.category && cats.hiddenIds.has(String(p.category))) return null; // its category (or an ancestor) is hidden
  const cat = p.category ? cats.byId.get(String(p.category)) ?? null : null;
  const parts = cat?.path ? cat.path.split("/") : [];
  const chain = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
  const nameOf = new Map(chain.map((c) => [c, cats.byPath.get(c)?.name]));
  return {
    breadcrumbs: chain.map((c) => ({ name: nameOf.get(c) ?? c.split("/").pop()!, path: c })),
    id: String(p._id), name: p.name, slug: p.slug, sku: p.sku, shortDescription: p.shortDescription ?? "", descriptionHtml: renderMarkdown(p.description ?? ""),
    images: sortedImages(p), brand: p.brand ?? "", price: p.price, salePrice: p.salePrice ?? null, inStock: inStock(p), upcoming: p.status === "upcoming", isFeatured: !!p.isFeatured,
    category: cat?.path ?? null, categoryPath: cat?.path ?? null, attributes: (p.attributes ?? []).map((a) => ({ name: a.name!, value: a.value! })),
    variants: (p.variants ?? []).map((v) => ({ sku: v.sku, options: plainOptions(v.options), price: v.price ?? p.price, salePrice: v.salePrice ?? (v.price == null ? p.salePrice ?? null : null), inStock: v.stock > 0 })),
    seo: { title: p.seo?.title ?? "", description: p.seo?.description ?? "", canonical: p.seo?.canonical ?? "", ogImage: p.seo?.ogImage ?? "", noindex: !!p.seo?.noindex },
    freeShipping: !!p.shipping?.freeShipping, rating: ratingOf(p),
  };
}

// ---------- Homepage rails ----------

export type RailSpec = { kind: "featuredProducts" | "latestProducts" | "bestSellers"; category: string; limit: number };

const toPublicProduct = (p: ProductDoc, catPath: Map<string, string>): PublicProduct => ({
  id: String(p._id), name: p.name, slug: p.slug, shortDescription: p.shortDescription ?? "", image: sortedImages(p)[0] ?? null,
  price: p.price, salePrice: p.salePrice ?? null, inStock: inStock(p), upcoming: p.status === "upcoming", isFeatured: !!p.isFeatured, category: p.category ? catPath.get(String(p.category)) ?? null : null,
  rating: ratingOf(p),
});

/** One indexed, limited query for a homepage product rail. Callers run all rails in parallel (never per product). */
export async function findRail(spec: RailSpec, catPath: Map<string, string>, hidden: mongoose.Types.ObjectId[] = []): Promise<PublicProduct[]> {
  await connectDB();
  const filter: Record<string, unknown> = { status: visible };
  if (spec.kind === "featuredProducts") filter.isFeatured = true;
  if (spec.category) {
    const ids = await activeCategoryIds(spec.category);
    if (!ids) return [];
    filter.category = { $in: ids };
  } else if (hidden.length) filter.category = { $nin: hidden };
  // _id tiebreaker keeps the order stable between cache refreshes when many products tie (e.g. all unsold); the
  // compound indexes end in _id so the sort is still served from the index.
  const sort: Record<string, 1 | -1> = spec.kind === "bestSellers" ? { soldCount: -1, _id: -1 } : { createdAt: -1, _id: -1 };
  const rows = await Product.find(filter).select(CARD_FIELDS).sort(sort).limit(spec.limit).lean();
  return rows.map((p) => toPublicProduct(p as ProductDoc, catPath));
}

/** Up to `limit` other active products from the same category (best sellers first), topped up with featured ones. */
export async function findRelated(slug: string, limit = 4): Promise<PublicProduct[]> {
  await connectDB();
  const base = await Product.findOne({ slug, status: visible }).select("category").lean();
  if (!base) return [];
  const { catPath, hidden } = await loadCategoryIndex();
  const notHidden = hidden.length ? { category: { $nin: hidden } } : {};
  const pick = CARD_FIELDS;
  const out: ProductDoc[] = [];
  if (base.category) {
    out.push(...((await Product.find({ status: visible, category: base.category, slug: { $ne: slug } }).select(pick).sort({ soldCount: -1, _id: -1 }).limit(limit).lean()) as ProductDoc[]));
  }
  if (out.length < limit) {
    const have = [slug, ...out.map((p) => p.slug)];
    out.push(...((await Product.find({ status: visible, isFeatured: true, slug: { $nin: have }, ...notHidden }).select(pick).sort({ createdAt: -1, _id: -1 }).limit(limit - out.length).lean()) as ProductDoc[]));
  }
  return out.map((p) => toPublicProduct(p, catPath));
}

/** Type-ahead: products whose name, brand or SKU starts a word with what was typed (all words must match), best sellers first. */
export async function suggestProducts(text: string, limit = 5): Promise<PublicProduct[]> {
  const clauses = partialClauses(text);
  if (!clauses.length) return [];
  await connectDB();
  const { catPath, hidden } = await loadCategoryIndex();
  const rows = await Product.find({ status: visible, ...(hidden.length ? { category: { $nin: hidden } } : {}), $and: clauses })
    .select(CARD_FIELDS).sort({ soldCount: -1, _id: -1 }).limit(limit * 4).lean();
  // Name matches first (then best sellers): "gane" should list Ganesha idols before a kit that only mentions Ganesh in its description.
  const words = tokensOf(text).map((t) => new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])${escapeRegex(t)}`, "iu"));
  const inName = (n: string) => words.every((w) => w.test(n));
  return rows.map((p, i) => ({ p, i, hit: inName(p.name) ? 0 : 1 })).sort((a, b) => a.hit - b.hit || a.i - b.i).slice(0, limit).map(({ p }) => toPublicProduct(p as ProductDoc, catPath));
}
