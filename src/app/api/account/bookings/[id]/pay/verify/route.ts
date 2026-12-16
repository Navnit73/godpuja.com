import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { rateLimitShared } from "@/server/rate-limit";
import { confirmBookingCheckout } from "@/server/services/booking-payments";

const id = z.string().trim().max(100);
const body = z.object({ razorpay_order_id: id, razorpay_payment_id: id, razorpay_signature: z.string().trim().max(128) });

// Checkout success handler for a booking: signature and Razorpay's own record are checked before anything is recorded.
export const POST = handle(async (req, ctx: RouteContext<"/api/account/bookings/[id]/pay/verify">) => {
  const user = await requireUser();
  await rateLimitShared(`booking-pay:${String(user._id)}`, 20, 15 * 60_000);
  return ok(await confirmBookingCheckout(String(user._id), (await ctx.params).id, body.parse(await readJson(req))));
});
