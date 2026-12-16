import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { clientIp, rateLimitShared } from "@/server/rate-limit";
import { checkoutParams } from "@/server/services/razorpay-payments";

const body = z.object({ orderId: z.string(), token: z.string() });

// Options for Razorpay Checkout for an order still waiting for payment, gated by the order's secret token.
export const POST = handle(async (req) => {
  await rateLimitShared(`rzp-checkout:${clientIp(req)}`, 20, 60_000);
  const { orderId, token } = body.parse(await readJson(req));
  return ok(await checkoutParams(orderId, token), { headers: { "Cache-Control": "no-store" } });
});
