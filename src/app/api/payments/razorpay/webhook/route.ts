import { ApiError, handle, ok, readLimited } from "@/server/api";
import { env } from "@/server/env";
import { webhookSignatureValid } from "@/server/payments/razorpay";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { handleRazorpayEvent, sweepSoon } from "@/server/services/razorpay-payments";

// Razorpay webhook: X-Razorpay-Signature = hex HMAC-SHA256 of the RAW body with RAZORPAY_WEBHOOK_SECRET, checked
// before parsing. Events are idempotent on the payment / refund id, so Razorpay's retries are harmless.
export const POST = handle(async (req) => {
  rateLimit(`rzp-webhook:${clientIp(req)}`, 300, 60_000);
  const secret = env().RAZORPAY_WEBHOOK_SECRET;
  if (!secret) throw new ApiError("NOT_CONFIGURED", "Razorpay webhook is not configured");
  const raw = await readLimited(req, 256_000);
  if (!webhookSignatureValid(raw, req.headers.get("x-razorpay-signature"), secret)) throw new ApiError("UNAUTHENTICATED", "Invalid signature");
  let json: Parameters<typeof handleRazorpayEvent>[0];
  try { json = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new ApiError("VALIDATION_ERROR", "Body must be valid JSON"); }
  const r = await handleRazorpayEvent(json);
  sweepSoon();
  return ok({ received: true, ...r });
});
