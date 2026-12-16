import { ApiError, handle, ok } from "@/server/api";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { getPublicRelatedProducts } from "@/server/public/catalog";

type Ctx = RouteContext<"/api/products/[slug]/related">;
const PUBLIC_CACHE = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

export const GET = handle(async (req, ctx: Ctx) => {
  rateLimit(`related:${clientIp(req)}`, 120, 60_000);
  const slug = (await ctx.params).slug;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) throw new ApiError("NOT_FOUND", "Product not found");
  return ok(await getPublicRelatedProducts(slug), { headers: PUBLIC_CACHE });
});
