import mongoose from "mongoose";
import { FACET_KEYS } from "@/lib/facets";

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const isId = (id: string) => mongoose.isValidObjectId(id);
export const iso = (d?: Date | null) => (d ? d.toISOString() : null);
export const dupKey = (err: unknown) => (err as { code?: number })?.code === 11000;

export type PublishStatus = "draft" | "published" | "scheduled";

/** Live = published, or scheduled with a publish time that has passed. */
export const isLive = (p: { status: PublishStatus; publishAt?: Date | null }, now = new Date()) =>
  p.status === "published" || (p.status === "scheduled" && !!p.publishAt && p.publishAt <= now);

/** Shared MongoDB filter for live content documents (pages, blog, guides, vidhi, devotionals). */
export const liveFilter = (now: Date) => ({
  $or: [{ status: "published" as const }, { status: "scheduled" as const, publishAt: { $lte: now } }],
});

/** Denormalised stock flags kept on Product documents so in-stock and low-stock queries use indexes instead of $expr scans. */
export function computeStockFlags(p: { stock?: number | null; lowStockThreshold?: number | null; variants?: { stock?: number | null }[] | null }) {
  const threshold = p.lowStockThreshold ?? 5;
  const variants = p.variants ?? [];
  if (variants.length > 0) {
    return {
      inStock: variants.some((v) => (v.stock ?? 0) > 0),
      isLowStock: variants.some((v) => (v.stock ?? 0) <= threshold),
    };
  }
  const stock = p.stock ?? 0;
  return {
    inStock: stock > 0,
    isLowStock: stock <= threshold,
  };
}

const FACET_SET = new Set<string>(FACET_KEYS);

/** Normalized `key:value` tokens for indexed storefront facet filtering (case-insensitive without regex scans). */
export function computeFacetTokens(attributes?: { name?: string | null; value?: string | null }[] | null): string[] {
  if (!attributes?.length) return [];
  const out = new Set<string>();
  for (const a of attributes) {
    const k = (a.name ?? "").trim().toLowerCase();
    const v = (a.value ?? "").trim().toLowerCase();
    if (k && v && FACET_SET.has(k)) out.add(`${k}:${v}`);
  }
  return [...out];
}
