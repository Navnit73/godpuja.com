import { handle, ok } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { rateLimitShared } from "@/server/rate-limit";
import { bookingCheckoutParams } from "@/server/services/booking-payments";

// Razorpay Checkout options for the signed-in customer's own unpaid booking.
export const POST = handle(async (_req, ctx: RouteContext<"/api/account/bookings/[id]/pay">) => {
  const user = await requireUser();
  await rateLimitShared(`booking-pay:${String(user._id)}`, 20, 15 * 60_000);
  return ok(await bookingCheckoutParams(String(user._id), (await ctx.params).id), { headers: { "Cache-Control": "no-store" } });
});
