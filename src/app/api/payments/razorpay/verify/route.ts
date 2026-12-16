import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { clientIp, rateLimitShared } from "@/server/rate-limit";
import { confirmCheckout } from "@/server/services/razorpay-payments";

const id = z.string().trim().max(100);
const body = z.object({ orderId: z.string(), token: z.string(), razorpay_order_id: id, razorpay_payment_id: id, razorpay_signature: z.string().trim().max(128) });

// Razorpay Checkout success handler. The signature AND Razorpay's own payment record are checked before anything is
// recorded; the webhook reports the same payment under the same event id, so whichever comes second is ignored.
export const POST = handle(async (req) => {
  await rateLimitShared(`rzp-verify:${clientIp(req)}`, 20, 60_000);
  return ok(await confirmCheckout(body.parse(await readJson(req))));
});
