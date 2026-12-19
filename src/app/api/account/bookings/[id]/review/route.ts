import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { rateLimitShared } from "@/server/rate-limit";
import { saveBookingReview } from "@/server/services/pandits";
import { panditReviewSchema } from "@/lib/validation/pandits";

// The customer rates the Pandit of their completed booking (PRD v1.1 §10.2). Shown publicly once moderated.
export const POST = handle(async (req, ctx: RouteContext<"/api/account/bookings/[id]/review">) => {
  const user = await requireUser();
  await rateLimitShared(`booking-review:${String(user._id)}`, 10, 15 * 60_000);
  return ok(await saveBookingReview(String(user._id), (await ctx.params).id, panditReviewSchema.parse(await readJson(req))));
});
