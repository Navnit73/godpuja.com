import { handle, ok } from "@/server/api";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { suggestAll } from "@/server/services/search";

const PUBLIC_CACHE = { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=60" };

// Type-ahead for the header search: bounded, rate-limited, and short-TTL CDN cacheable.
export const GET = handle(async (req) => {
  rateLimit(`suggest:${clientIp(req)}`, 90, 60_000);
  return ok(await suggestAll(new URL(req.url).searchParams.get("q") ?? ""), { headers: PUBLIC_CACHE });
});
