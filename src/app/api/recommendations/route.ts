import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { userFromRequest } from "@/server/auth/guard";
import { clientIp, rateLimitShared } from "@/server/rate-limit";
import { recommendedDevotionals } from "@/server/services/playlists";
import { recommendedProducts } from "@/server/services/recommendations";

const body = z.object({ recent: z.array(z.string().max(80)).max(12).default([]) });

// "Recommended for you". Guests send only the product slugs they recently viewed (stored in their own browser);
// signed-in customers also get suggestions from their wishlist, orders, favourites and playlists. Never cached.
export const POST = handle(async (req) => {
  await rateLimitShared(`recs:${clientIp(req)}`, 60, 60_000);
  const { recent } = body.parse(await readJson(req));
  const user = await userFromRequest(req);
  const uid = user ? String(user._id) : null;
  const p = await recommendedProducts({ userId: uid, recentSlugs: recent });
  const devotionals = uid ? await recommendedDevotionals(uid, p.deities, 6) : [];
  return ok({ products: p.products, devotionals }, { headers: { "Cache-Control": "private, no-store" } });
});
