import { handle, ok } from "@/server/api";
import { clientIp, rateLimitShared } from "@/server/rate-limit";
import { findAvailability } from "@/server/services/temple-services";
import { availabilityQuerySchema } from "@/lib/validation/temples";

// Open times of a temple pooja on a local day (temple time zone). Live, never cached: places change with every booking.
export const GET = handle(async (req, ctx: RouteContext<"/api/temple-services/[id]/availability">) => {
  await rateLimitShared(`availability:${clientIp(req)}`, 120, 60_000);
  const { day } = availabilityQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await findAvailability((await ctx.params).id, day), { headers: { "Cache-Control": "no-store" } });
});
