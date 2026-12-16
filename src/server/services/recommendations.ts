import mongoose from "mongoose";
import { connectDB } from "../db";
import { Order } from "../models/Order";
import { Product } from "../models/Product";
import { WishlistItem } from "../models/WishlistItem";
import { findCards, type PublicProduct } from "./products";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * "Recommended for you" (PRD v1.1 §20 Phase 3 personalisation): products sharing a category or deity with what the
 * shopper saved, bought or recently viewed, best sellers first, never ones they already have. Guests contribute only
 * their recently-viewed slugs (kept in their own browser). Returns the deities seen so devotional picks can follow.
 */
export async function recommendedProducts(opts: { userId?: string | null; recentSlugs?: string[] }, limit = 8): Promise<{ products: PublicProduct[]; deities: string[] }> {
  await connectDB();
  const uid = opts.userId && mongoose.isValidObjectId(opts.userId) ? new mongoose.Types.ObjectId(opts.userId) : null;
  const recent = (opts.recentSlugs ?? []).filter((s) => SLUG.test(s) && s.length <= 80).slice(0, 12);
  const [wish, orders, viewed] = await Promise.all([
    uid ? WishlistItem.find({ user: uid }).sort({ createdAt: -1 }).limit(50).select("product").lean() : [],
    uid ? Order.find({ user: uid, status: { $nin: ["cancelled", "payment_failed"] } }).sort({ createdAt: -1 }).limit(20).select("items.product").lean() : [],
    recent.length ? Product.find({ slug: { $in: recent } }).select("_id").lean() : [],
  ]);
  const seedIds = [...new Set([...wish.map((w) => String(w.product)), ...orders.flatMap((o) => o.items.map((i) => String(i.product))), ...viewed.map((v) => String(v._id))])];
  if (!seedIds.length) return { products: [], deities: [] };
  const seeds = await Product.find({ _id: { $in: seedIds } }).select("category facetTokens").lean();
  const categories = [...new Set(seeds.map((s) => s.category).filter(Boolean).map(String))];
  const deityTokens = [...new Set(seeds.flatMap((s) => (s.facetTokens ?? []).filter((t) => t.startsWith("deity:"))))];
  if (!categories.length && !deityTokens.length) return { products: [], deities: [] };
  const rows = await Product.find({
    status: "active", _id: { $nin: seedIds.map((id) => new mongoose.Types.ObjectId(id)) },
    $or: [...(categories.length ? [{ category: { $in: categories.map((c) => new mongoose.Types.ObjectId(c)) } }] : []), ...(deityTokens.length ? [{ facetTokens: { $in: deityTokens } }] : [])],
  }).select("_id").sort({ soldCount: -1, _id: -1 }).limit(limit * 2).lean();
  const products = (await findCards({ ids: rows.map((r) => String(r._id)) })).slice(0, limit);
  const deities = deityTokens.map((t) => t.slice("deity:".length));
  return { products, deities };
}
