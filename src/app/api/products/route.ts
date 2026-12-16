import { handle, ok } from "@/server/api";
import { getPublicProductListing } from "@/server/public/catalog";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { findPublicProducts } from "@/server/services/products";
import { publicProductsSchema } from "@/lib/validation/catalog";

const PUBLIC_CACHE = { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=60" };

// Bounded standard browse queries use the tag-invalidated Data Cache; unbounded search/price filters query indexed MongoDB directly.
export const GET = handle(async (req) => {
  rateLimit(`products:${clientIp(req)}`, 120, 60_000);
  const q = publicProductsSchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const cacheable = !q.q && q.minPrice === undefined && q.maxPrice === undefined && !q.deity && !q.material && !q.occasion && !q.size && q.page <= 20;
  const { items, ...meta } = await (cacheable ? getPublicProductListing(q) : findPublicProducts(q));
  return ok(items, { meta, headers: PUBLIC_CACHE });
});
